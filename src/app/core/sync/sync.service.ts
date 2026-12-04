import { Injectable, inject, signal } from '@angular/core';
import { SYNC_CONFIG } from './models/sync-config';
import {
  SyncAccountInfo,
  SyncChange,
  SyncCollectionHandler,
  SyncEnvelope,
  SyncHttpError,
  SyncSession,
  SyncStatus,
} from './models/sync.model';
import { SYNC_PROVIDER } from './providers/sync-provider';
import { SyncOutboxService } from './sync-outbox.service';
import { SyncSessionStore } from './sync-session.store';

const CURSOR_PREFIX = 'visualcalc_sync_cursor_';
const LAST_ACCOUNT_KEY = 'visualcalc_sync_last_account';
const PUSH_DEBOUNCE_MS = 1500;
const PERIODIC_SYNC_MS = 5 * 60 * 1000;
const MAX_PUSH_BYTES = 500_000;

@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly config = inject(SYNC_CONFIG);
  private readonly provider = inject(SYNC_PROVIDER);
  private readonly outbox = inject(SyncOutboxService);
  private readonly sessions = inject(SyncSessionStore);
  private readonly handlers = new Map<string, SyncCollectionHandler>();

  private readonly _status = signal<SyncStatus>('signedOut');
  private readonly _lastSyncAt = signal<string | null>(null);
  private readonly _error = signal<string | null>(null);
  private readonly _pending = signal<number>(this.outbox.size);
  private readonly _busy = signal(false);
  private readonly _accountInfo = signal<SyncAccountInfo | null>(null);
  private readonly _lastAccount = signal<string | null>(readLastAccount());

  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private activeSync: Promise<void> | null = null;
  private pendingDuringSync = false;

  readonly session = this.sessions.session;
  readonly status = this._status.asReadonly();
  readonly lastSyncAt = this._lastSyncAt.asReadonly();
  readonly error = this._error.asReadonly();
  readonly pending = this._pending.asReadonly();
  readonly busy = this._busy.asReadonly();
  readonly accountInfo = this._accountInfo.asReadonly();
  readonly lastAccount = this._lastAccount.asReadonly();
  readonly appId = this.config.appId;

  constructor() {
    this.restoreSession();

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', () => void this.syncNow());
      window.addEventListener('online', () => void this.syncNow());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.syncNow();
        }
      });
      window.setInterval(() => void this.syncNow(), PERIODIC_SYNC_MS);
    }
  }

  registerHandler(handler: SyncCollectionHandler): void {
    this.handlers.set(handler.collection, handler);
  }

  enqueue(change: SyncChange): void {
    // Queue even when signed out: local edits are uploaded when an account is
    // linked for the first time or when the user signs back in on this device.
    this.outbox.enqueue(change);
    this._pending.set(this.outbox.size);
    if (this.sessions.get()) {
      if (this.activeSync) {
        this.pendingDuringSync = true;
      } else {
        this.schedulePush();
      }
    }
  }

  async signUp(username: string, password: string): Promise<void> {
    await this.authenticate(() => this.provider.register(this.config.appId, username, password));
  }

  async signIn(username: string, password: string): Promise<void> {
    await this.authenticate(() => this.provider.login(this.config.appId, username, password));
  }

  async signOut(): Promise<void> {
    const token = this.sessions.token();
    this._busy.set(true);
    try {
      if (token) {
        await this.provider.logout(token);
      }
    } finally {
      this.sessions.set(null);
      this._accountInfo.set(null);
      this._status.set('signedOut');
      this._error.set(null);
      this._busy.set(false);
    }
  }

  async deleteAccount(): Promise<void> {
    const token = this.sessions.token();
    if (!token) return;
    this._busy.set(true);
    this._error.set(null);
    try {
      await this.provider.deleteAccount(token);
      this.outbox.clear();
      this._pending.set(0);
      this.sessions.set(null);
      this._accountInfo.set(null);
      this._status.set('signedOut');
    } catch (error) {
      this.handleSyncError(error, 'No se pudo eliminar la cuenta');
      throw error;
    } finally {
      this._busy.set(false);
    }
  }

  syncNow(): Promise<void> {
    if (!this.sessions.get()) {
      return Promise.resolve();
    }
    if (this.activeSync) {
      return this.activeSync;
    }
    this.activeSync = this.doSync().finally(() => {
      this.activeSync = null;
      if (
        this.sessions.get() &&
        this.outbox.size > 0 &&
        this._status() !== 'error' &&
        this.pendingDuringSync
      ) {
        // Retry once for edits that arrived while the previous sync was in
        // flight. Conflicts are removed in pushInBatches, so a stale queue
        // cannot trigger an endless 1.5 s loop.
        this.pendingDuringSync = false;
        this.schedulePush();
      }
    });
    return this.activeSync;
  }

  discardPendingChanges(): void {
    this.outbox.clear();
    this._pending.set(0);
    this._error.set(null);
    this._status.set(this.sessions.get() ? 'idle' : 'signedOut');
  }

  async refreshAccountInfo(): Promise<void> {
    const session = this.sessions.get();
    if (!session) {
      this._accountInfo.set(null);
      return;
    }
    try {
      this._accountInfo.set(await this.provider.getAccount(session.token));
    } catch {
      // Usage information is optional; do not turn a sync into an error.
    }
  }

  rememberAccount(username: string): void {
    this._lastAccount.set(username);
    try {
      localStorage.setItem(LAST_ACCOUNT_KEY, username);
    } catch {
      // Private mode may block storage; the in-memory value still works.
    }
  }

  private async authenticate(
    action: () => Promise<SyncSession>,
  ): Promise<void> {
    this._busy.set(true);
    this._error.set(null);
    try {
      const session = await action();
      this.sessions.set(session);
      this.rememberAccount(session.username);
      this._status.set('idle');
      this._busy.set(false);
      await this.prepareInitialUpload();
      await this.syncNow();
      await this.refreshAccountInfo();
    } catch (error) {
      this._error.set(
        error instanceof Error ? error.message : 'No se pudo completar la autenticación.',
      );
      this._status.set('signedOut');
      this._busy.set(false);
    }
  }

  private async doSync(): Promise<void> {
    const session = this.sessions.get();
    if (!session) return;

    this.pendingDuringSync = false;
    this._busy.set(true);
    this._status.set('syncing');
    this._error.set(null);
    try {
      const pending = this.outbox.all();
      if (pending.length > 0) {
        await this.pushInBatches(pending);
      }

      const since = this.readCursor();
      const pulled = await this.provider.pull(since, this.config.collections);
      for (const envelope of pulled.changes) {
        await this.applyRemote(envelope);
      }
      this.writeCursor(pulled.rev);

      this._lastSyncAt.set(new Date().toISOString());
      this._pending.set(this.outbox.size);
      this._status.set('idle');
      void this.refreshAccountInfo();
    } catch (error) {
      this.handleSyncError(error, 'Error de sincronización');
    } finally {
      this._busy.set(false);
    }
  }

  private async pushInBatches(changes: SyncChange[]): Promise<void> {
    let batch: SyncChange[] = [];
    let batchBytes = 0;

    const flush = async (): Promise<void> => {
      if (batch.length === 0) return;
      const pushed = await this.provider.push(batch);

      const applied = new Set(pushed.applied);
      const appliedChanges = batch.filter((change) => applied.has(change.docId));
      const conflictKeys = new Set(
        pushed.conflicts.map((envelope) => `${envelope.collection}:${envelope.docId}`),
      );
      const conflictChanges = batch.filter((change) =>
        conflictKeys.has(this.outbox.key(change)),
      );

      // Apply the server-winning versions before dropping the losing local
      // changes, then remove only the versions that were actually sent.
      for (const envelope of pushed.conflicts) {
        await this.applyRemote(envelope);
      }
      this.outbox.removeIfCurrent([...appliedChanges, ...conflictChanges]);
      this._pending.set(this.outbox.size);

      if (pushed.conflicts.length > 0) {
        console.info(
          '[VisualCalc] Conflictos resueltos con la versión del servidor:',
          pushed.conflicts.map((envelope) => envelope.docId),
        );
      }

      batch = [];
      batchBytes = 0;
    };

    for (const change of changes) {
      const size = JSON.stringify(change).length;
      if (batch.length > 0 && batchBytes + size > MAX_PUSH_BYTES) {
        await flush();
      }
      batch.push(change);
      batchBytes += size;
    }
    await flush();
  }

  private async prepareInitialUpload(): Promise<void> {
    if (this.readCursor() !== 0) return;
    for (const handler of this.handlers.values()) {
      const snapshot = await handler.snapshot();
      for (const change of snapshot) {
        this.outbox.enqueue(change);
      }
    }
    this._pending.set(this.outbox.size);
  }

  private async applyRemote(envelope: SyncEnvelope): Promise<void> {
    const handler = this.handlers.get(envelope.collection);
    if (handler) {
      await handler.applyRemote(envelope);
    }
  }

  private handleSyncError(error: unknown, fallback: string): void {
    if (error instanceof SyncHttpError && error.status === 401) {
      this.sessions.set(null);
      this._accountInfo.set(null);
      this._status.set('signedOut');
      this._error.set('Tu sesión ha caducado. Vuelve a iniciar sesión.');
      return;
    }
    this._error.set(error instanceof Error ? error.message : fallback);
    this._status.set('error');
  }

  private schedulePush(): void {
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      void this.syncNow();
    }, PUSH_DEBOUNCE_MS);
  }

  private restoreSession(): void {
    const session = this.sessions.get();
    if (!session) {
      this._status.set('signedOut');
      return;
    }
    if (Date.parse(session.expiresAt) <= Date.now()) {
      this.sessions.set(null);
      this._status.set('signedOut');
      this._error.set('Tu sesión ha caducado. Vuelve a iniciar sesión.');
      return;
    }
    this._status.set('idle');
  }

  private cursorKey(): string {
    const username = this.sessions.get()?.username ?? 'anon';
    return `${CURSOR_PREFIX}${this.config.appId}_${username}`;
  }

  private readCursor(): number {
    try {
      return Number(localStorage.getItem(this.cursorKey()) ?? '0') || 0;
    } catch {
      return 0;
    }
  }

  private writeCursor(rev: number): void {
    try {
      localStorage.setItem(this.cursorKey(), String(rev));
    } catch {
      // Ignore storage failures; the next pull will simply return more changes.
    }
  }
}

function readLastAccount(): string | null {
  try {
    return localStorage.getItem(LAST_ACCOUNT_KEY);
  } catch {
    return null;
  }
}
