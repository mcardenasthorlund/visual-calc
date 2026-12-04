import { computed, effect, inject, Injectable, signal } from '@angular/core';
import {
  CalcFormat,
  CalcInput,
  CalcNode,
  CalcSession,
  NodeResult,
  createId,
  sessionInputIds,
  sessionNodeCount,
} from '../models/calc.model';
import {
  descendantDependents,
  directDependents,
  findCycleNodes,
  isInputNode,
  migrateSession,
  nextInputAlias,
  nextVariable,
  nodeReferenceIds,
  validVariable,
} from '../models/session-migration';
import { pathToNode, resolveGraph } from '../math/engine';
import { clampDecimals } from '../math/format';
import { SessionRepository } from './session-repository';
import { PreferencesService } from './preferences.service';

export type NodePatch = Partial<
  Pick<
    CalcNode,
    'label' | 'op' | 'operand' | 'expression' | 'base' | 'inputs' | 'variable'
  >
>;

@Injectable({ providedIn: 'root' })
export class CalcStore {
  private readonly repository = inject(SessionRepository);
  private readonly preferences = inject(PreferencesService);

  private readonly state = signal<CalcSession | null>(null);
  readonly session = this.state.asReadonly();

  readonly results = computed<Map<string, NodeResult>>(() => {
    const session = this.state();
    return session ? resolveGraph(session) : new Map<string, NodeResult>();
  });

  readonly nodeCount = computed(() => {
    const session = this.state();
    return session ? sessionNodeCount(session) : 0;
  });

  readonly inputNodes = computed(() => {
    const session = this.state();
    if (!session) return [];
    return sessionInputIds(session)
      .map((id) => session.nodes[id])
      .filter((node): node is CalcNode => !!node && isInputNode(node));
  });

  readonly inputCount = computed(() => this.inputNodes().length);

  readonly branchCount = computed(() => {
    const session = this.state();
    if (!session) return 0;
    const inputIds = new Set(sessionInputIds(session));
    return Object.values(session.nodes).filter(
      (node) =>
        !isInputNode(node) &&
        (node.inputs ?? []).some((input) => inputIds.has(input.sourceId)),
    ).length;
  });

  readonly selectedNode = computed(() => {
    const session = this.state();
    if (!session) return null;
    return session.nodes[session.selectedId ?? session.rootId] ?? null;
  });

  readonly path = computed(() => {
    const session = this.state();
    if (!session) return [];
    return pathToNode(session, session.selectedId ?? session.rootId);
  });

  readonly activeValue = computed(() => {
    const session = this.state();
    if (!session) return null;
    const result = this.results().get(session.selectedId ?? session.rootId);
    return result?.value ?? null;
  });

  readonly saving = signal(false);
  readonly savedAt = signal<number | null>(null);
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);

  private readonly undoStack: CalcSession[] = [];
  private readonly redoStack: CalcSession[] = [];
  private lastSavedKey = '';

  constructor() {
    effect((onCleanup) => {
      const session = this.state();
      if (!session) return;
      const key = contentKey(session);
      if (key === this.lastSavedKey) return;
      const handle = window.setTimeout(() => {
        void this.persist(session, key);
      }, 450);
      onCleanup(() => window.clearTimeout(handle));
    });
  }

  load(session: CalcSession): void {
    const snapshot = migrateSession(structuredClone(session));
    this.lastSavedKey = contentKey(snapshot);
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.syncHistory();
    this.state.set(snapshot);
    this.savedAt.set(session.updatedAt);
    this.preferences.setLastSessionId(session.id);
  }

  clear(): void {
    this.state.set(null);
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.syncHistory();
    this.savedAt.set(null);
  }

  /** Updates the primary input value (legacy helper). */
  setRootValue(value: number): void {
    const session = this.state();
    if (!session) return;
    this.updateNode(session.rootId, { base: value });
  }

  addInput(base = 0, label = 'Nueva entrada'): string {
    const id = createId();
    this.commit((session) => {
      const inputs = sessionInputIds(session);
      const order = inputs.length;
      session.nodes[id] = {
        id,
        parentId: null,
        kind: 'input',
        inputs: [],
        base,
        label: label.trim() || `Entrada ${order + 1}`,
        order,
      };
      session.rootIds = [...inputs, id];
      session.selectedId = id;
    });
    return id;
  }

  updateNode(id: string, patch: NodePatch): void {
    this.commit((session) => {
      const node = session.nodes[id];
      if (!node) return;

      if (patch.label !== undefined) {
        const trimmed = patch.label.trim();
        if (trimmed) {
          node.label = trimmed.slice(0, 80);
        } else {
          delete node.label;
        }
      }

      if (patch.base !== undefined && isInputNode(node)) {
        node.base = patch.base;
      }

      if (patch.variable !== undefined && !isInputNode(node)) {
        const trimmed = patch.variable.trim();
        if (trimmed && validVariable(trimmed, session, id)) {
          const previous = node.variable;
          node.variable = trimmed;
          if (previous && previous !== trimmed) {
            for (const other of Object.values(session.nodes)) {
              if (other.id !== id && other.expression) {
                other.expression = replaceIdentifier(other.expression, previous, trimmed);
              }
            }
          }
        }
      }

      if (patch.inputs !== undefined && !isInputNode(node)) {
        const previousInputs = node.inputs ?? [];
        const inputs: CalcInput[] = [];
        const usedSources = new Set<string>();
        const usedAliases = new Set<string>();
        for (const input of patch.inputs) {
          if (
            !input ||
            input.sourceId === id ||
            !session.nodes[input.sourceId] ||
            usedSources.has(input.sourceId)
          ) {
            continue;
          }
          let alias = input.alias.trim();
          if (!alias || usedAliases.has(alias)) {
            alias = nextInputAlias([...usedAliases]);
          }
          usedSources.add(input.sourceId);
          usedAliases.add(alias);
          inputs.push({ sourceId: input.sourceId, alias });
        }
        if (inputs.length > 0) {
          // Preserve expression references when aliases are renamed. Apply all
          // renames in a single pass so swapping two aliases cannot collide.
          if (node.expression) {
            const renames = new Map<string, string>();
            previousInputs.forEach((previous, index) => {
              const next = inputs[index]?.alias;
              if (previous && next && previous.alias !== next) {
                renames.set(previous.alias, next);
              }
            });
            if (renames.size > 0) {
              node.expression = replaceIdentifiers(node.expression, renames);
            }
          }
          node.inputs = inputs;
          node.parentId = inputs[0].sourceId;
          node.kind = 'calc';
          if (inputs.length > 1 && node.op !== 'expr') {
            node.op = 'expr';
          }
        }
      }

      if (patch.op !== undefined) {
        node.op = patch.op;
        if (patch.op !== 'expr' && node.expression) {
          delete node.expression;
        }
        if (patch.op === 'expr' && node.operand !== undefined) {
          delete node.operand;
        }
      }
      if (patch.operand !== undefined) node.operand = patch.operand;
      if (patch.expression !== undefined) {
        if (patch.expression.trim()) {
          node.expression = patch.expression.trim();
          if ((node.inputs?.length ?? 0) > 1 || nodeReferenceIds(session, node).length > 0) {
            node.op = 'expr';
          }
        } else {
          delete node.expression;
        }
      }
    });
  }

  addChild(parentId: string, patch: NodePatch): string {
    return this.addCalcNode([{ sourceId: parentId, alias: 'x' }], patch);
  }

  addCalcNode(rawInputs: CalcInput[], patch: NodePatch): string {
    const id = createId();
    this.commit((session) => {
      const inputs: CalcInput[] = [];
      const usedSources = new Set<string>();
      const usedAliases = new Set<string>();
      for (const input of rawInputs) {
        if (
          !input ||
          !session.nodes[input.sourceId] ||
          usedSources.has(input.sourceId)
        ) {
          continue;
        }
        let alias = input.alias.trim();
        if (!alias || usedAliases.has(alias)) {
          alias = nextInputAlias([...usedAliases]);
        }
        usedSources.add(input.sourceId);
        usedAliases.add(alias);
        inputs.push({ sourceId: input.sourceId, alias });
      }
      if (inputs.length === 0) return;

      const order =
        Object.values(session.nodes).reduce((max, node) => Math.max(max, node.order), 0) + 1;
      const variable =
        patch.variable && validVariable(patch.variable.trim(), session)
          ? patch.variable.trim()
          : nextVariable(session);
      session.nodes[id] = {
        id,
        parentId: inputs[0].sourceId,
        kind: 'calc',
        inputs,
        variable,
        order,
        op: patch.op ?? (inputs.length > 1 ? 'expr' : 'add'),
        operand: patch.operand,
        expression: patch.expression,
        label: patch.label?.trim() || undefined,
      };
      if (inputs.length > 1) session.nodes[id].op = 'expr';
      session.selectedId = id;
      session.collapsed = session.collapsed.filter(
        (value) => !inputs.some((input) => input.sourceId === value),
      );
    });
    return id;
  }

  variableAvailable(value: string, nodeId?: string): boolean {
    const session = this.state();
    return !!session && validVariable(value.trim(), session, nodeId);
  }

  /**
   * Deletes a node only when it has no dependents. Input nodes also require
   * at least one input node to remain in the session.
   */
  deleteSubtree(id: string): boolean {
    const session = this.state();
    if (!session || !session.nodes[id]) return false;
    const node = session.nodes[id];
    const dependents = directDependents(session, id);
    if (dependents.length > 0) return false;
    if (isInputNode(node) && sessionInputIds(session).length <= 1) return false;

    const fallback = isInputNode(node)
      ? sessionInputIds(session).find((inputId) => inputId !== id) ?? session.rootId
      : node.parentId ?? session.rootId;

    this.commit((next) => {
      delete next.nodes[id];
      next.rootIds = sessionInputIds(next).filter((inputId) => inputId !== id);
      if (next.rootIds.length === 0) next.rootIds = [];
      next.rootId = next.rootIds[0] ?? next.rootId;
      next.collapsed = next.collapsed.filter((value) => value !== id);
      if (next.selectedId === id || !next.nodes[next.selectedId ?? '']) {
        next.selectedId = fallback;
      }
    });
    return true;
  }

  dependentsOf(id: string): CalcNode[] {
    const session = this.state();
    return session ? directDependents(session, id) : [];
  }

  dependentCount(id: string): number {
    return this.dependentsOf(id).length;
  }

  /** True when applying this patch would leave the session in a cycle. */
  wouldCreateCycle(id: string, patch: NodePatch): boolean {
    const session = this.state();
    if (!session) return false;
    const candidate = structuredClone(session);
    const node = candidate.nodes[id];
    if (!node) return false;
    if (patch.inputs !== undefined) {
      node.inputs = patch.inputs;
      node.parentId = patch.inputs[0]?.sourceId ?? null;
    }
    if (patch.variable !== undefined) node.variable = patch.variable.trim();
    if (patch.expression !== undefined) node.expression = patch.expression.trim();
    if (patch.op !== undefined) node.op = patch.op;
    return findCycleNodes(migrateSession(candidate)).has(id);
  }

  select(id: string): void {
    if (!this.state()?.nodes[id]) return;
    this.commit((session) => {
      session.selectedId = id;
    }, false);
  }

  toggleCollapse(id: string): void {
    this.commit((session) => {
      const collapsed = new Set(session.collapsed);
      if (collapsed.has(id)) {
        collapsed.delete(id);
      } else {
        collapsed.add(id);
      }
      session.collapsed = [...collapsed];
    }, false);
  }

  rename(title: string): void {
    const trimmed = title.trim().slice(0, 120);
    if (!trimmed) return;
    this.commit((session) => {
      session.title = trimmed;
    });
  }

  setFormat(format: Partial<CalcFormat>): void {
    this.commit((session) => {
      session.format = {
        ...session.format,
        ...format,
        decimals: clampDecimals(format.decimals ?? session.format.decimals),
      };
    });
  }

  undo(): void {
    const previous = this.undoStack.pop();
    const current = this.state();
    if (!previous || !current) return;
    this.redoStack.push(structuredClone(current));
    const restored = structuredClone(previous);
    restored.updatedAt = Date.now();
    this.ensureSelection(restored);
    this.state.set(restored);
    this.syncHistory();
  }

  redo(): void {
    const next = this.redoStack.pop();
    const current = this.state();
    if (!next || !current) return;
    this.undoStack.push(structuredClone(current));
    const restored = structuredClone(next);
    restored.updatedAt = Date.now();
    this.ensureSelection(restored);
    this.state.set(restored);
    this.syncHistory();
  }

  resultOf(id: string): NodeResult | undefined {
    return this.results().get(id);
  }

  nodeOf(id: string): CalcNode | undefined {
    return this.state()?.nodes[id];
  }

  childrenOf(parentId: string): CalcNode[] {
    const session = this.state();
    if (!session) return [];
    return Object.values(session.nodes)
      .filter((node) =>
        (node.inputs ?? []).some((input) => input.sourceId === parentId),
      )
      .sort((a, b) => a.order - b.order);
  }

  descendantCount(id: string): number {
    const session = this.state();
    return session ? directDependents(session, id).length : 0;
  }

  pathTo(id: string): CalcNode[] {
    const session = this.state();
    return session ? pathToNode(session, id) : [];
  }

  /** Nodes that can be used as a new input for the given node, excluding cycles. */
  availableSources(nodeId: string): CalcNode[] {
    const session = this.state();
    if (!session) return [];
    const blocked = descendantDependents(session, nodeId);
    blocked.add(nodeId);
    return Object.values(session.nodes)
      .filter((node) => !blocked.has(node.id))
      .sort((a, b) => a.order - b.order);
  }

  variablesFor(nodeId: string): { variable: string; node: CalcNode }[] {
    const session = this.state();
    if (!session) return [];
    const blocked = descendantDependents(session, nodeId);
    blocked.add(nodeId);
    return Object.values(session.nodes)
      .filter(
        (node) =>
          !blocked.has(node.id) && !isInputNode(node) && !!node.variable,
      )
      .map((node) => ({ variable: node.variable!, node }))
      .sort((a, b) => a.node.order - b.node.order);
  }

  async flush(): Promise<void> {
    const session = this.state();
    if (!session) return;
    await this.persist(session, contentKey(session));
  }

  private commit(recipe: (session: CalcSession) => void, recordHistory = true): void {
    const current = this.state();
    if (!current) return;
    if (recordHistory) {
      this.undoStack.push(structuredClone(current));
      if (this.undoStack.length > 50) this.undoStack.shift();
      this.redoStack.length = 0;
      this.syncHistory();
    }
    const next = structuredClone(current);
    recipe(next);
    next.updatedAt = Date.now();
    this.state.set(migrateSession(next));
  }

  private ensureSelection(session: CalcSession): void {
    if (!session.selectedId || !session.nodes[session.selectedId]) {
      session.selectedId = session.rootId;
    }
  }

  private async persist(session: CalcSession, key: string): Promise<void> {
    const snapshot = structuredClone(session);
    try {
      this.saving.set(true);
      await this.repository.save(snapshot);
      this.lastSavedKey = key;
      this.savedAt.set(Date.now());
    } catch (error) {
      console.error('[VisualCalc] No se pudo guardar la operación.', error);
    } finally {
      this.saving.set(false);
    }
  }

  private syncHistory(): void {
    this.canUndo.set(this.undoStack.length > 0);
    this.canRedo.set(this.redoStack.length > 0);
  }
}

function replaceIdentifier(expression: string, previous: string, next: string): string {
  if (!previous || previous === next) return expression;
  return replaceIdentifiers(expression, new Map([[previous, next]]));
}

function replaceIdentifiers(
  expression: string,
  renames: ReadonlyMap<string, string>,
): string {
  return expression.replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, (identifier) => {
    return renames.get(identifier) ?? identifier;
  });
}

function contentKey(session: CalcSession): string {
  return JSON.stringify({ ...session, updatedAt: 0 });
}
