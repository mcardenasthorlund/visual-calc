import {
  CalcInput,
  CalcNode,
  CalcSession,
  sessionInputIds,
} from './calc.model';
import { MATH_FUNCTIONS } from '../math/function-catalog';

const RESERVED_VARIABLES = new Set([
  'x',
  'y',
  'z',
  'PI',
  'E',
  ...MATH_FUNCTIONS.map((fn) => fn.name),
]);

const IDENTIFIER_RE = /[A-Za-z_][A-Za-z0-9_]*/g;

export function expressionIdentifiers(expression: string | undefined): string[] {
  if (!expression) return [];
  return expression.match(IDENTIFIER_RE) ?? [];
}

export function isInputNode(node: CalcNode): boolean {
  return node.kind === 'input' || (!node.parentId && (node.inputs?.length ?? 0) === 0);
}

export function nodeInputs(node: CalcNode): CalcInput[] {
  if (node.inputs?.length) return node.inputs;
  return node.parentId ? [{ sourceId: node.parentId, alias: 'x' }] : [];
}

export function inputNodes(session: CalcSession): CalcNode[] {
  return sessionInputIds(session)
    .map((id) => session.nodes[id])
    .filter((node): node is CalcNode => !!node && isInputNode(node));
}

export function sessionVariables(session: CalcSession): Map<string, string> {
  const map = new Map<string, string>();
  for (const node of Object.values(session.nodes)) {
    if (!isInputNode(node) && node.variable) {
      map.set(node.variable, node.id);
    }
  }
  return map;
}

export function nodeReferenceIds(session: CalcSession, node: CalcNode): string[] {
  const variables = sessionVariables(session);
  const directAliases = new Set(nodeInputs(node).map((input) => input.alias));
  const references = new Set<string>();
  for (const identifier of expressionIdentifiers(node.expression)) {
    const sourceId = variables.get(identifier);
    if (sourceId && sourceId !== node.id && !directAliases.has(identifier)) {
      references.add(sourceId);
    }
  }
  return [...references];
}

export function nodeDependencies(session: CalcSession): Map<string, Set<string>> {
  const dependencies = new Map<string, Set<string>>();
  for (const node of Object.values(session.nodes)) {
    const deps = new Set<string>();
    for (const input of nodeInputs(node)) {
      if (input.sourceId !== node.id && session.nodes[input.sourceId]) {
        deps.add(input.sourceId);
      }
    }
    for (const referenceId of nodeReferenceIds(session, node)) {
      deps.add(referenceId);
    }
    dependencies.set(node.id, deps);
  }
  return dependencies;
}

/** Nodes whose direct input or expression references target this node. */
export function directDependents(session: CalcSession, nodeId: string): CalcNode[] {
  const target = session.nodes[nodeId];
  if (!target) return [];
  return Object.values(session.nodes).filter((node) => {
    if (node.id === nodeId) return false;
    if (nodeInputs(node).some((input) => input.sourceId === nodeId)) return true;
    return nodeReferenceIds(session, node).includes(nodeId);
  });
}

/** Transitive dependents, used to avoid creating cycles and offer safe deletion. */
export function descendantDependents(session: CalcSession, nodeId: string): Set<string> {
  const result = new Set<string>();
  const stack = [nodeId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const dependent of directDependents(session, current)) {
      if (!result.has(dependent.id)) {
        result.add(dependent.id);
        stack.push(dependent.id);
      }
    }
  }
  return result;
}

/** Returns nodes involved in a cycle (including nodes that depend on the cycle). */
export function findCycleNodes(session: CalcSession): Set<string> {
  const dependencies = nodeDependencies(session);
  const indegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const [id, deps] of dependencies) {
    indegree.set(id, deps.size);
    for (const dep of deps) {
      const list = dependents.get(dep) ?? [];
      list.push(id);
      dependents.set(dep, list);
    }
  }

  const queue = [...indegree.entries()]
    .filter(([, count]) => count === 0)
    .map(([id]) => id);
  const visited = new Set<string>();

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    for (const dependent of dependents.get(id) ?? []) {
      const next = (indegree.get(dependent) ?? 0) - 1;
      indegree.set(dependent, next);
      if (next === 0) queue.push(dependent);
    }
  }

  return new Set(
    Object.keys(session.nodes).filter((id) => !visited.has(id)),
  );
}

export function nextInputAlias(existing: readonly string[]): string {
  const used = new Set(existing);
  const preferred = ['x', 'y', 'z'];
  for (const alias of preferred) {
    if (!used.has(alias)) return alias;
  }
  let index = 4;
  while (used.has(`i${index}`)) index++;
  return `i${index}`;
}

export function nextVariable(session: CalcSession): string {
  const used = new Set(
    Object.values(session.nodes)
      .map((node) => node.variable)
      .filter((value): value is string => !!value),
  );
  let index = 1;
  while (used.has(`n${index}`) || RESERVED_VARIABLES.has(`n${index}`)) {
    index++;
  }
  return `n${index}`;
}

export function validVariable(value: string, session: CalcSession, nodeId?: string): boolean {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) return false;
  if (RESERVED_VARIABLES.has(value)) return false;
  return !Object.values(session.nodes).some(
    (node) => node.id !== nodeId && node.variable === value,
  );
}

export function hasGraphFeatures(session: CalcSession): boolean {
  if (sessionInputIds(session).length > 1) return true;
  return Object.values(session.nodes).some(
    (node) =>
      !isInputNode(node) &&
      (nodeInputs(node).length > 1 || nodeReferenceIds(session, node).length > 0),
  );
}

/**
 * Upgrades legacy sessions (single parent, schema 1) to the DAG model and
 * fills any missing aliases/variables. Pure: returns a cloned session.
 */
export function migrateSession(session: CalcSession): CalcSession {
  const nodes: Record<string, CalcNode> = structuredClone(session.nodes);
  const rootCandidates = sessionInputIds(session);

  const rootIds: string[] = [];
  for (const id of rootCandidates) {
    if (nodes[id] && !rootIds.includes(id)) rootIds.push(id);
  }
  for (const node of Object.values(nodes)) {
    if (node.parentId === null && !rootIds.includes(node.id)) {
      rootIds.push(node.id);
    }
  }

  for (const node of Object.values(nodes)) {
    const rawInputs = Array.isArray(node.inputs) ? node.inputs : [];
    const inputs: CalcInput[] = [];
    const usedAliases = new Set<string>();
    const usedSources = new Set<string>();

    const addInput = (sourceId: string, alias?: string): void => {
      if (sourceId === node.id || !nodes[sourceId] || usedSources.has(sourceId)) return;
      let nextAlias = (alias ?? '').trim() || nextInputAlias([...usedAliases]);
      if (usedAliases.has(nextAlias)) nextAlias = nextInputAlias([...usedAliases]);
      usedAliases.add(nextAlias);
      usedSources.add(sourceId);
      inputs.push({ sourceId, alias: nextAlias });
    };

    for (const input of rawInputs) {
      if (input && typeof input.sourceId === 'string') {
        addInput(input.sourceId, input.alias);
      }
    }
    if (inputs.length === 0 && node.parentId) {
      addInput(node.parentId, 'x');
    }

    const isRoot = rootIds.includes(node.id);
    const inputNode = isRoot || inputs.length === 0;

    if (inputNode) {
      node.kind = 'input';
      node.inputs = [];
      node.parentId = null;
      node.base = typeof node.base === 'number' && Number.isFinite(node.base) ? node.base : 0;
      delete node.variable;
      delete node.op;
      delete node.operand;
      delete node.expression;
      if (!rootIds.includes(node.id)) rootIds.push(node.id);
    } else {
      node.kind = 'calc';
      node.inputs = inputs;
      node.parentId = inputs[0]?.sourceId ?? null;
      delete node.base;
    }
  }

  const orderedRoots = [
    ...new Set(
      rootIds
        .filter((id) => nodes[id])
        .sort((a, b) => (nodes[a]?.order ?? 0) - (nodes[b]?.order ?? 0)),
    ),
  ];
  if (orderedRoots.length === 0) {
    const first = Object.values(nodes)[0];
    if (first) {
      first.kind = 'input';
      first.inputs = [];
      first.parentId = null;
      first.base ??= 0;
      orderedRoots.push(first.id);
    }
  }

  orderedRoots.forEach((id, index) => {
    const node = nodes[id];
    if (!node) return;
    node.kind = 'input';
    node.inputs = [];
    node.parentId = null;
    if (!node.label) {
      const suffix = ['x', 'y', 'z'][index] ?? String(index + 1);
      node.label = `Entrada ${suffix}`;
    }
  });

  const usedVariables = new Set<string>();
  for (const node of Object.values(nodes)) {
    if (isInputNode(node)) continue;
    const variable = (node.variable ?? '').trim();
    if (
      variable &&
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(variable) &&
      !RESERVED_VARIABLES.has(variable) &&
      !usedVariables.has(variable)
    ) {
      node.variable = variable;
      usedVariables.add(variable);
    } else {
      let index = 1;
      while (usedVariables.has(`n${index}`) || RESERVED_VARIABLES.has(`n${index}`)) {
        index++;
      }
      node.variable = `n${index}`;
      usedVariables.add(node.variable);
    }
  }

  return {
    ...session,
    rootId: orderedRoots[0] ?? session.rootId,
    rootIds: orderedRoots,
    nodes,
    schema: 2,
  };
}
