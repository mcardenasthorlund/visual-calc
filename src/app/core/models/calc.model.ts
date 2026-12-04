export type OperationKind =
  | 'add'
  | 'sub'
  | 'mul'
  | 'div'
  | 'pow'
  | 'percent'
  | 'expr';

export type NumberFormatStyle = 'number' | 'currency' | 'percent';

export interface CalcFormat {
  style: NumberFormatStyle;
  currency: string;
  decimals: number;
}

export type CalcNodeKind = 'input' | 'calc';

export interface CalcInput {
  sourceId: string;
  /** Local alias used in the expression: x, y, z… */
  alias: string;
}

export interface CalcNode {
  id: string;
  /** Primary/legacy parent; mirrors inputs[0] for compatibility. */
  parentId: string | null;
  /** Input nodes have no dependencies; calculation nodes have at least one. */
  kind?: CalcNodeKind;
  label?: string;
  /** Unique output alias available to downstream expressions. */
  variable?: string;
  inputs?: CalcInput[];
  op?: OperationKind;
  operand?: number;
  expression?: string;
  /** Only used by input nodes. */
  base?: number;
  /** Sibling ordering. */
  order: number;
}

export interface CalcSession {
  id: string;
  title: string;
  /** Legacy primary input (rootIds[0]). */
  rootId: string;
  /** All input nodes: x, y, z… */
  rootIds?: string[];
  nodes: Record<string, CalcNode>;
  selectedId?: string;
  collapsed: string[];
  format: CalcFormat;
  schema: 2;
  createdAt: number;
  updatedAt: number;
  /** Seeded example; never uploaded to the cloud. */
  sample?: boolean;
}

export interface SessionMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  nodeCount: number;
  branchCount: number;
  inputCount: number;
  rootValue: number;
  activeValue: number | null;
  format: CalcFormat;
  sample: boolean;
}

export interface NodeResult {
  nodeId: string;
  /** Value of the first direct input (legacy convenience). */
  input: number | null;
  /** Values of the direct inputs by local alias. */
  inputs: Record<string, number | null>;
  /** Values of referenced upstream variables by alias. */
  references: Record<string, number | null>;
  value: number | null;
  error: string | null;
  depth: number;
}

export interface OperationDefinition {
  kind: Exclude<OperationKind, 'expr'>;
  symbol: string;
  label: string;
  hint: string;
}

export const OPERATIONS: readonly OperationDefinition[] = [
  { kind: 'add', symbol: '+', label: 'Sumar', hint: 'entrada + valor' },
  { kind: 'sub', symbol: '−', label: 'Restar', hint: 'entrada − valor' },
  { kind: 'mul', symbol: '×', label: 'Multiplicar', hint: 'entrada × valor' },
  { kind: 'div', symbol: '÷', label: 'Dividir', hint: 'entrada ÷ valor' },
  { kind: 'pow', symbol: '^', label: 'Potencia', hint: 'entrada ^ valor' },
  { kind: 'percent', symbol: '%', label: 'Porcentaje', hint: '% del valor' },
];

export const DEFAULT_FORMAT: CalcFormat = {
  style: 'number',
  currency: 'EUR',
  decimals: 2,
};

export function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createNode(partial: Partial<CalcNode> & { id: string; order: number }): CalcNode {
  return {
    parentId: null,
    ...partial,
  };
}

export function sessionNodeCount(session: CalcSession): number {
  const nodes = Object.values(session.nodes);
  return nodes.filter((node) => node.kind !== 'input').length;
}

export function sessionInputIds(session: CalcSession): string[] {
  const candidates = session.rootIds?.length ? session.rootIds : [session.rootId];
  return candidates.filter((id) => !!session.nodes[id]);
}
