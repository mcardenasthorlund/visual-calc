import { Injectable, inject, signal } from '@angular/core';
import Dexie, { type EntityTable } from 'dexie';
import {
  CalcFormat,
  CalcNode,
  CalcSession,
  OperationKind,
  SessionMeta,
  createId,
  sessionInputIds,
  sessionNodeCount,
} from '../models/calc.model';
import { migrateSession } from '../models/session-migration';
import { resolveTree } from '../math/engine';
import { clampDecimals } from '../math/format';
import { SyncService } from '../sync/sync.service';
import type { SyncChange, SyncEnvelope } from '../sync/models/sync.model';

const COLLECTION = 'operations';

interface SessionTombstone {
  id: string;
  deletedAt: number;
}

class VisualCalcDB extends Dexie {
  sessions!: EntityTable<CalcSession, 'id'>;
  tombstones!: EntityTable<SessionTombstone, 'id'>;

  constructor() {
    super('VisualCalcDB');
    this.version(1).stores({
      sessions: 'id, updatedAt, createdAt, title',
    });
    this.version(2)
      .stores({
        sessions: 'id, updatedAt, createdAt, title',
        tombstones: 'id, deletedAt',
      })
      .upgrade(async (transaction) => {
        // Mark the pre-existing sample operation so it is not uploaded.
        await transaction
          .table('sessions')
          .toCollection()
          .modify((session: CalcSession) => {
            if (session.sample === undefined) {
              session.sample = session.title === 'Presupuesto de equipo';
            }
          });
      });
  }
}

export interface ExportPayload {
  app: 'VisualCalc';
  schema: 1;
  exportedAt: string;
  sessions: CalcSession[];
}

interface SaveOptions {
  sync?: boolean;
}

@Injectable({ providedIn: 'root' })
export class SessionRepository {
  private readonly db = new VisualCalcDB();
  private readonly memory = new Map<string, CalcSession>();
  private readonly memoryTombstones = new Map<string, SessionTombstone>();
  private readonly sync = inject(SyncService);
  readonly persistent = signal(true);

  constructor() {
    this.sync.registerHandler({
      collection: COLLECTION,
      snapshot: () => this.snapshotChanges(),
      applyRemote: (envelope) => this.applyRemote(envelope),
    });
  }

  async list(): Promise<SessionMeta[]> {
    return this.guard(
      async () => {
        const sessions = await this.db.sessions.orderBy('updatedAt').reverse().toArray();
        return sessions.map((session) => this.toMeta(migrateSession(session)));
      },
      () =>
        [...this.memory.values()]
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((session) => this.toMeta(migrateSession(session))),
    );
  }

  async get(id: string): Promise<CalcSession | undefined> {
    return this.guard(
      async () => {
        const session = await this.db.sessions.get(id);
        return session ? migrateSession(session) : undefined;
      },
      () => {
        const session = this.memory.get(id);
        return session ? migrateSession(session) : undefined;
      },
    );
  }

  async save(session: CalcSession, options: SaveOptions = {}): Promise<void> {
    const snapshot = migrateSession(structuredClone(session));
    snapshot.sample = snapshot.sample === true;

    this.memory.set(snapshot.id, snapshot);
    this.memoryTombstones.delete(snapshot.id);

    await this.guard(
      async () => {
        await this.db.transaction('rw', [this.db.sessions, this.db.tombstones], async () => {
          await this.db.sessions.put(snapshot);
          await this.db.tombstones.delete(snapshot.id);
        });
      },
      () => undefined,
    );

    if (options.sync !== false && !snapshot.sample) {
      this.sync.enqueue(this.toChange(snapshot));
    }
  }

  async remove(id: string, options: SaveOptions = {}): Promise<void> {
    const existing = await this.get(id);
    if (!existing) return;

    this.memory.delete(id);
    this.memoryTombstones.delete(id);

    if (existing.sample) {
      // Samples are local-only; never create a synced tombstone for them.
      await this.guard(
        async () => {
          await this.db.transaction('rw', [this.db.sessions, this.db.tombstones], async () => {
            await this.db.sessions.delete(id);
            await this.db.tombstones.delete(id);
          });
        },
        () => undefined,
      );
      return;
    }

    const tombstone: SessionTombstone = { id, deletedAt: Date.now() };
    this.memoryTombstones.set(id, tombstone);

    await this.guard(
      async () => {
        await this.db.transaction('rw', [this.db.sessions, this.db.tombstones], async () => {
          await this.db.sessions.delete(id);
          await this.db.tombstones.put(tombstone);
        });
      },
      () => undefined,
    );

    if (options.sync !== false) {
      this.sync.enqueue(this.toTombstoneChange(tombstone));
    }
  }

  async rename(id: string, title: string): Promise<void> {
    const session = await this.get(id);
    if (!session) return;
    session.title = title.trim().slice(0, 120) || session.title;
    session.updatedAt = Date.now();
    await this.save(session);
  }

  async duplicate(id: string): Promise<CalcSession | null> {
    const original = await this.get(id);
    if (!original) return null;
    const now = Date.now();
    const copy: CalcSession = {
      ...structuredClone(original),
      id: createId(),
      title: `${original.title} (copia)`,
      createdAt: now,
      updatedAt: now,
      sample: false,
    };
    await this.save(copy);
    return copy;
  }

  async exportOne(id: string): Promise<CalcSession | null> {
    return (await this.get(id)) ?? null;
  }

  async exportAll(): Promise<ExportPayload> {
    return this.guard(
      async () => {
        const sessions = (await this.db.sessions.toArray()).map((session) =>
          migrateSession(session),
        );
        return {
          app: 'VisualCalc' as const,
          schema: 1 as const,
          exportedAt: new Date().toISOString(),
          sessions,
        };
      },
      () => ({
        app: 'VisualCalc' as const,
        schema: 1 as const,
        exportedAt: new Date().toISOString(),
        sessions: [...this.memory.values()].map((session) => migrateSession(session)),
      }),
    );
  }

  async importPayload(text: string): Promise<CalcSession[]> {
    const parsed: unknown = JSON.parse(text);
    const candidates = extractSessions(parsed);
    if (candidates.length === 0) {
      throw new Error('El archivo no contiene operaciones válidas de VisualCalc.');
    }

    const imported: CalcSession[] = [];
    for (const candidate of candidates) {
      const normalized = normalizeSession(candidate);
      if (!normalized) continue;
      normalized.id = createId();
      normalized.createdAt = Date.now();
      normalized.updatedAt = Date.now();
      normalized.sample = false;
      await this.save(normalized);
      imported.push(normalized);
    }
    if (imported.length === 0) {
      throw new Error('Las operaciones del archivo no tienen un formato compatible.');
    }
    return imported;
  }

  /** Used by the account page before linking the device to another account. */
  async hasLocalOperations(): Promise<boolean> {
    const sessions = await this.guard(
      () => this.db.sessions.toArray(),
      () => [...this.memory.values()],
    );
    return sessions.some((session) => !session.sample);
  }

  private async snapshotChanges(): Promise<SyncChange[]> {
    const sessions = await this.guard(
      () => this.db.sessions.toArray(),
      () => [...this.memory.values()],
    );
    const tombstones = await this.guard(
      () => this.db.tombstones.toArray(),
      () => [...this.memoryTombstones.values()],
    );

    return [
      ...sessions.filter((session) => !session.sample).map((session) => this.toChange(session)),
      ...tombstones.map((tombstone) => this.toTombstoneChange(tombstone)),
    ];
  }

  private async applyRemote(envelope: SyncEnvelope): Promise<void> {
    if (envelope.collection !== COLLECTION) return;
    const deletedAt = Date.parse(envelope.updatedAt) || Date.now();

    this.memory.delete(envelope.docId);
    this.memoryTombstones.delete(envelope.docId);

    if (envelope.deleted) {
      const tombstone: SessionTombstone = { id: envelope.docId, deletedAt };
      this.memoryTombstones.set(envelope.docId, tombstone);
      await this.guard(
        async () => {
          await this.db.transaction('rw', [this.db.sessions, this.db.tombstones], async () => {
            await this.db.sessions.delete(envelope.docId);
            await this.db.tombstones.put(tombstone);
          });
        },
        () => undefined,
      );
      return;
    }

    const normalized = normalizeSession(envelope.payload);
    if (!normalized) return;
    const payload = envelope.payload as Partial<CalcSession>;
    normalized.id = envelope.docId;
    normalized.createdAt =
      typeof payload.createdAt === 'number' ? payload.createdAt : deletedAt;
    normalized.updatedAt = deletedAt;
    normalized.sample = false;
    const migrated = migrateSession(normalized);
    this.memory.set(migrated.id, migrated);

    await this.guard(
      async () => {
        await this.db.transaction('rw', [this.db.sessions, this.db.tombstones], async () => {
          await this.db.sessions.put(migrated);
          await this.db.tombstones.delete(migrated.id);
        });
      },
      () => undefined,
    );
  }

  private toChange(session: CalcSession): SyncChange {
    const normalized = migrateSession(structuredClone(session));
    const payload = structuredClone(normalized);
    delete payload.sample;
    return {
      docId: normalized.id,
      collection: COLLECTION,
      clientUpdatedAt: new Date(normalized.updatedAt).toISOString(),
      deleted: false,
      schemaVersion: 2,
      payload,
    };
  }

  private toTombstoneChange(tombstone: SessionTombstone): SyncChange {
    return {
      docId: tombstone.id,
      collection: COLLECTION,
      clientUpdatedAt: new Date(tombstone.deletedAt).toISOString(),
      deleted: true,
      schemaVersion: 2,
      payload: null,
    };
  }

  private toMeta(session: CalcSession): SessionMeta {
    const results = resolveTree(session);
    const activeId = session.selectedId ?? session.rootId;
    const inputIds = sessionInputIds(session);
    const inputSet = new Set(inputIds);
    const calcNodes = Object.values(session.nodes).filter(
      (node) => node.kind !== 'input',
    );
    return {
      id: session.id,
      title: session.title,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      nodeCount: sessionNodeCount(session),
      branchCount: calcNodes.filter((node) =>
        (node.inputs ?? []).some((input) => inputSet.has(input.sourceId)),
      ).length,
      inputCount: inputIds.length,
      rootValue: session.nodes[session.rootId]?.base ?? 0,
      activeValue: results.get(activeId)?.value ?? null,
      format: session.format,
      sample: session.sample === true,
    };
  }

  private async guard<T>(
    databaseOperation: () => Promise<T>,
    fallback: () => T | Promise<T>,
  ): Promise<T> {
    try {
      return await databaseOperation();
    } catch (error) {
      if (this.persistent()) {
        this.persistent.set(false);
        console.warn('[VisualCalc] IndexedDB no disponible, usando memoria temporal.', error);
      }
      return fallback();
    }
  }
}

function extractSessions(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }
  if (isRecord(value) && Array.isArray(value['sessions'])) {
    return value['sessions'];
  }
  if (isRecord(value) && typeof value['rootId'] === 'string' && isRecord(value['nodes'])) {
    return [value];
  }
  return [];
}

function normalizeSession(raw: unknown): CalcSession | null {
  if (!isRecord(raw) || !isRecord(raw['nodes'])) {
    return null;
  }

  const nodes: Record<string, CalcNode> = {};
  for (const [key, value] of Object.entries(raw['nodes'])) {
    if (!isRecord(value)) continue;
    const id = typeof value['id'] === 'string' && value['id'] ? value['id'] : key;
    const parentId = typeof value['parentId'] === 'string' ? value['parentId'] : null;
    const op = normalizeOperation(value['op']);
    const operand =
      typeof value['operand'] === 'number' && Number.isFinite(value['operand'])
        ? value['operand']
        : undefined;
    const expression = typeof value['expression'] === 'string' ? value['expression'] : undefined;
    const base =
      typeof value['base'] === 'number' && Number.isFinite(value['base'])
        ? value['base']
        : undefined;
    const label = typeof value['label'] === 'string' ? value['label'] : undefined;
    const variable = typeof value['variable'] === 'string' ? value['variable'] : undefined;
    const order = typeof value['order'] === 'number' ? value['order'] : 0;
    const kind = value['kind'] === 'input' || value['kind'] === 'calc' ? value['kind'] : undefined;
    const inputs = Array.isArray(value['inputs'])
      ? value['inputs']
          .filter(isRecord)
          .map((input) => ({
            sourceId: typeof input['sourceId'] === 'string' ? input['sourceId'] : '',
            alias: typeof input['alias'] === 'string' ? input['alias'] : '',
          }))
          .filter((input) => !!input.sourceId)
      : undefined;
    nodes[id] = {
      id,
      parentId,
      kind,
      variable,
      inputs,
      order,
      op,
      operand,
      expression,
      base,
      label,
    };
  }

  if (Object.keys(nodes).length === 0) {
    return null;
  }

  const rawRootIds = Array.isArray(raw['rootIds'])
    ? raw['rootIds'].filter((value): value is string => typeof value === 'string')
    : [];
  const legacyRootId =
    typeof raw['rootId'] === 'string' && nodes[raw['rootId']] ? raw['rootId'] : undefined;
  const inferredRoot =
    legacyRootId ??
    rawRootIds.find((id) => nodes[id]) ??
    Object.values(nodes).find((node) => node.parentId === null)?.id ??
    Object.keys(nodes)[0];

  if (!inferredRoot) {
    return null;
  }

  const rawFormat = isRecord(raw['format']) ? raw['format'] : {};
  const style = rawFormat['style'];
  const format: CalcFormat = {
    style: style === 'currency' || style === 'percent' ? style : 'number',
    currency: typeof rawFormat['currency'] === 'string' ? rawFormat['currency'] : 'EUR',
    decimals: clampDecimals(
      typeof rawFormat['decimals'] === 'number' ? rawFormat['decimals'] : 2,
    ),
  };

  const now = Date.now();
  const selectedId =
    typeof raw['selectedId'] === 'string' && nodes[raw['selectedId']]
      ? raw['selectedId']
      : inferredRoot;

  return migrateSession({
    id: typeof raw['id'] === 'string' && raw['id'] ? raw['id'] : createId(),
    title:
      typeof raw['title'] === 'string' && raw['title'].trim()
        ? raw['title'].trim().slice(0, 120)
        : 'Operación importada',
    rootId: inferredRoot,
    rootIds: rawRootIds.length > 0 ? rawRootIds : [inferredRoot],
    nodes,
    selectedId,
    collapsed: Array.isArray(raw['collapsed'])
      ? raw['collapsed'].filter((value): value is string => typeof value === 'string')
      : [],
    format,
    schema: 2,
    createdAt: now,
    updatedAt: now,
    sample: false,
  });
}

function normalizeOperation(value: unknown): OperationKind | undefined {
  const allowed: OperationKind[] = ['add', 'sub', 'mul', 'div', 'pow', 'percent', 'expr'];
  return allowed.find((kind) => kind === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
