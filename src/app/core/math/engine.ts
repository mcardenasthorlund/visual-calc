import { Parser, type Expression } from 'expr-eval';
import {
  CalcNode,
  CalcSession,
  NodeResult,
  OperationKind,
  OPERATIONS,
} from '../models/calc.model';
import {
  expressionIdentifiers,
  isInputNode,
  migrateSession,
  nodeInputs,
  sessionVariables,
} from '../models/session-migration';
import { MATH_FUNCTIONS } from './function-catalog';
import { roundTo } from './format';

const parser = new Parser({ allowMemberAccess: false });

const ALLOWED_FUNCTIONS = new Set(MATH_FUNCTIONS.map((fn) => fn.name));

interface ParserInternals {
  functions: Record<string, unknown>;
}

const parserInternals = parser as unknown as ParserInternals;
for (const name of Object.keys(parserInternals.functions)) {
  if (!ALLOWED_FUNCTIONS.has(name)) {
    delete parserInternals.functions[name];
  }
}

const BASE_IDENTIFIERS = new Set(['PI', 'E', ...ALLOWED_FUNCTIONS]);

export type ExpressionValidation =
  | { ok: true; expression: Expression }
  | { ok: false; error: string };

export function validateExpression(
  source: string,
  extraIdentifiers: Iterable<string> = ['x'],
): ExpressionValidation {
  const trimmed = source.trim();
  if (!trimmed) {
    return { ok: false, error: 'Escribe una expresión. Usa x como valor de entrada.' };
  }
  if (trimmed.length > 240) {
    return { ok: false, error: 'La expresión es demasiado larga (máximo 240 caracteres).' };
  }
  if (/[=;{}[\]`$]/.test(trimmed)) {
    return { ok: false, error: 'La expresión contiene caracteres no permitidos.' };
  }

  const allowed = new Set([...BASE_IDENTIFIERS, ...extraIdentifiers]);
  const identifiers = expressionIdentifiers(trimmed);
  const unknown = identifiers.find((name) => !allowed.has(name));
  if (unknown) {
    return {
      ok: false,
      error: `Variable o función desconocida: "${unknown}". Consulta las variables y funciones disponibles.`,
    };
  }

  try {
    const expression = parser.parse(trimmed);
    const variables = expression.variables();
    const invalidVariable = variables.find((name) => !allowed.has(name));
    if (invalidVariable) {
      return { ok: false, error: `Variable desconocida: "${invalidVariable}".` };
    }
    return { ok: true, expression };
  } catch {
    return { ok: false, error: 'La expresión no es válida. Revisa paréntesis y operadores.' };
  }
}

export function evaluateExpressionWithValues(
  source: string,
  values: Record<string, number>,
): number {
  const validation = validateExpression(source, Object.keys(values));
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const value = validation.expression.evaluate(values);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('La expresión no devuelve un número válido.');
  }
  return value;
}

export function evaluateExpression(source: string, input: number): number {
  return evaluateExpressionWithValues(source, { x: input });
}

export function operationSymbol(kind: OperationKind): string {
  if (kind === 'expr') return 'ƒx';
  return OPERATIONS.find((operation) => operation.kind === kind)?.symbol ?? '?';
}

export function operationLabel(kind: OperationKind): string {
  if (kind === 'expr') return 'Expresión';
  return OPERATIONS.find((operation) => operation.kind === kind)?.label ?? 'Operación';
}

export function applyOperation(
  input: number,
  kind: OperationKind,
  operand: number | undefined,
  expression: string | undefined,
): number {
  if (kind === 'expr') {
    return evaluateExpression(expression ?? '', input);
  }

  const value = operand ?? 0;
  switch (kind) {
    case 'add':
      return input + value;
    case 'sub':
      return input - value;
    case 'mul':
      return input * value;
    case 'div':
      if (value === 0) {
        throw new Error('División entre cero.');
      }
      return input / value;
    case 'pow':
      return Math.pow(input, value);
    case 'percent':
      return (input * value) / 100;
    default:
      return input;
  }
}

export function evaluateNode(
  input: number,
  node: Pick<CalcNode, 'op' | 'operand' | 'expression'>,
): { value: number | null; error: string | null } {
  const kind = node.op ?? 'add';
  try {
    const value = roundTo(applyOperation(input, kind, node.operand, node.expression));
    if (!Number.isFinite(value)) {
      return { value: null, error: 'El resultado no es un número válido.' };
    }
    return { value, error: null };
  } catch (error) {
    return {
      value: null,
      error: error instanceof Error ? error.message : 'No se pudo calcular la operación.',
    };
  }
}

/**
 * Resolves the whole DAG in topological order. Input nodes contribute their
 * base value; calculation nodes use their direct inputs and expression
 * references to other node variables.
 */
export function resolveGraph(rawSession: CalcSession): Map<string, NodeResult> {
  const session = migrateSession(rawSession);
  const results = new Map<string, NodeResult>();
  const variables = sessionVariables(session);

  const dependencies = new Map<string, Set<string>>();
  const dependents = new Map<string, string[]>();
  for (const node of Object.values(session.nodes)) {
    const deps = new Set<string>();
    for (const input of nodeInputs(node)) {
      if (session.nodes[input.sourceId] && input.sourceId !== node.id) {
        deps.add(input.sourceId);
      }
    }
    for (const identifier of expressionIdentifiers(node.expression)) {
      const sourceId = variables.get(identifier);
      if (sourceId && sourceId !== node.id) {
        deps.add(sourceId);
      }
    }
    dependencies.set(node.id, deps);
    for (const dep of deps) {
      const list = dependents.get(dep) ?? [];
      list.push(node.id);
      dependents.set(dep, list);
    }
  }

  const indegree = new Map<string, number>();
  for (const [id, deps] of dependencies) {
    indegree.set(id, deps.size);
  }

  const queue = [...indegree.entries()]
    .filter(([, count]) => count === 0)
    .map(([id]) => id)
    .sort((a, b) => (session.nodes[a]?.order ?? 0) - (session.nodes[b]?.order ?? 0));

  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = session.nodes[id];
    if (!node || results.has(id)) continue;

    const depth =
      [...dependencies.get(id) ?? []].reduce(
        (max, dep) => Math.max(max, (results.get(dep)?.depth ?? 0) + 1),
        0,
      );

    if (isInputNode(node)) {
      const base = Number.isFinite(node.base) ? (node.base as number) : 0;
      results.set(id, {
        nodeId: id,
        input: base,
        inputs: {},
        references: {},
        value: base,
        error: null,
        depth: 0,
      });
    } else {
      results.set(id, evaluateCalcNode(session, node, results, variables, depth));
    }

    for (const dependent of dependents.get(id) ?? []) {
      const next = (indegree.get(dependent) ?? 0) - 1;
      indegree.set(dependent, next);
      if (next === 0) queue.push(dependent);
    }
  }

  for (const id of Object.keys(session.nodes)) {
    if (results.has(id)) continue;
    const node = session.nodes[id];
    const inputs: Record<string, number | null> = {};
    for (const input of nodeInputs(node)) {
      inputs[input.alias] = results.get(input.sourceId)?.value ?? null;
    }
    results.set(id, {
      nodeId: id,
      input: Object.values(inputs)[0] ?? null,
      inputs,
      references: {},
      value: null,
      error: 'La expresión forma un ciclo de dependencias. Revisa las conexiones.',
      depth: 0,
    });
  }

  return results;
}

function evaluateCalcNode(
  session: CalcSession,
  node: CalcNode,
  results: Map<string, NodeResult>,
  variables: Map<string, string>,
  depth: number,
): NodeResult {
  const inputs = nodeInputs(node);
  const directAliases = inputs.map((input) => input.alias);
  const inputValues: Record<string, number | null> = {};
  const referenceValues: Record<string, number | null> = {};
  let inheritedError: string | null = null;

  for (const input of inputs) {
    const source = results.get(input.sourceId);
    inputValues[input.alias] = source?.value ?? null;
    if (!source) {
      inheritedError ??= `Falta la entrada "${input.alias}".`;
    } else if (source.error) {
      inheritedError ??= `Depende de un nodo con error: ${source.error}`;
    } else if (source.value == null) {
      inheritedError ??= `La entrada "${input.alias}" no tiene un valor válido.`;
    }
  }

  const expression = node.expression?.trim() ?? '';
  const referenceAliases: string[] = [];
  for (const identifier of expressionIdentifiers(expression)) {
    const sourceId = variables.get(identifier);
    if (!sourceId || directAliases.includes(identifier)) continue;
    if (sourceId === node.id) {
      inheritedError ??= 'Una expresión no puede referenciarse a sí misma.';
      continue;
    }
    if (!referenceAliases.includes(identifier)) {
      referenceAliases.push(identifier);
      const source = results.get(sourceId);
      referenceValues[identifier] = source?.value ?? null;
      if (!source) {
        inheritedError ??= `La referencia "${identifier}" todavía no está calculada.`;
      } else if (source.error) {
        inheritedError ??= `La referencia "${identifier}" tiene un error.`;
      } else if (source.value == null) {
        inheritedError ??= `La referencia "${identifier}" no tiene un valor válido.`;
      }
    }
  }

  const input = inputs.length > 0 ? inputValues[directAliases[0]] ?? null : null;

  if (inheritedError) {
    return {
      nodeId: node.id,
      input,
      inputs: inputValues,
      references: referenceValues,
      value: null,
      error: inheritedError,
      depth,
    };
  }

  try {
    let value: number;
    if (expression && (node.op === 'expr' || inputs.length > 1 || referenceAliases.length > 0)) {
      const values: Record<string, number> = {};
      for (const [alias, val] of Object.entries(inputValues)) {
        if (val == null) throw new Error(`La entrada "${alias}" no tiene un valor válido.`);
        values[alias] = val;
      }
      for (const [alias, val] of Object.entries(referenceValues)) {
        if (val == null) throw new Error(`La referencia "${alias}" no tiene un valor válido.`);
        values[alias] = val;
      }
      value = evaluateExpressionWithValues(expression, values);
    } else if (inputs.length === 1) {
      const val = inputValues[directAliases[0]];
      if (val == null) throw new Error('La entrada no tiene un valor válido.');
      value = applyOperation(val, node.op ?? 'add', node.operand, node.expression);
    } else {
      throw new Error('Un nodo con varias entradas necesita una expresión.');
    }

    value = roundTo(value);
    if (!Number.isFinite(value)) {
      throw new Error('El resultado no es un número válido.');
    }
    return {
      nodeId: node.id,
      input,
      inputs: inputValues,
      references: referenceValues,
      value,
      error: null,
      depth,
    };
  } catch (error) {
    return {
      nodeId: node.id,
      input,
      inputs: inputValues,
      references: referenceValues,
      value: null,
      error: error instanceof Error ? error.message : 'No se pudo calcular la operación.',
      depth,
    };
  }
}

// Kept as a stable alias for existing callers/tests.
export const resolveTree = resolveGraph;

export function pathToNode(session: CalcSession, nodeId: string): CalcNode[] {
  const path: CalcNode[] = [];
  const seen = new Set<string>();
  let current: CalcNode | undefined = session.nodes[nodeId];
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? session.nodes[current.parentId] : undefined;
  }
  return path;
}

export function descendantIds(session: CalcSession, nodeId: string): string[] {
  const ids: string[] = [];
  const stack = [nodeId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const node of Object.values(session.nodes)) {
      if (node.parentId === current) {
        ids.push(node.id);
        stack.push(node.id);
      }
    }
  }
  return ids;
}

export function expressionPreview(expression: string, input: number): string | null {
  try {
    const value = roundTo(evaluateExpression(expression, input));
    return Number.isFinite(value) ? String(value) : null;
  } catch {
    return null;
  }
}
