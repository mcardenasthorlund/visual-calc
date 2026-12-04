import {
  CalcNode,
  CalcSession,
  DEFAULT_FORMAT,
  createId,
} from '../models/calc.model';

export function createInputNode(
  label: string,
  base: number,
  order: number,
): CalcNode {
  return {
    id: createId(),
    parentId: null,
    kind: 'input',
    inputs: [],
    label,
    base,
    order,
  };
}

export function createSession(title = 'Nuevo cálculo', base = 10): CalcSession {
  const root = createInputNode('Entrada x', base, 0);
  const now = Date.now();
  return {
    id: createId(),
    title,
    rootId: root.id,
    rootIds: [root.id],
    nodes: { [root.id]: root },
    selectedId: root.id,
    collapsed: [],
    format: { ...DEFAULT_FORMAT },
    schema: 2,
    createdAt: now,
    updatedAt: now,
  };
}

export function createDemoSession(): CalcSession {
  const session = createSession('Presupuesto de equipo', 1200);
  session.format = { style: 'currency', currency: 'EUR', decimals: 2 };

  const rootId = session.rootId;
  const iva = addDemoNode(session, rootId, { op: 'mul', operand: 1.21, label: 'IVA 21 %' }, 1);
  const descuento = addDemoNode(
    session,
    rootId,
    { op: 'mul', operand: 0.85, label: 'Descuento 15 %' },
    2,
  );
  const envio = addDemoNode(session, descuento, { op: 'add', operand: 49, label: 'Envío' }, 0);
  const unidades = addDemoNode(session, envio, { op: 'mul', operand: 3, label: '3 unidades' }, 0);
  addDemoNode(session, rootId, { op: 'add', operand: 35, label: 'Seguro anual' }, 3);
  addDemoNode(session, iva, { op: 'percent', operand: 50, label: 'Anticipo 50 %' }, 0);

  session.selectedId = unidades;
  session.sample = true;
  session.updatedAt = Date.now();
  return session;
}

function addDemoNode(
  session: CalcSession,
  parentId: string,
  partial: Pick<CalcNode, 'op' | 'operand' | 'label'>,
  order: number,
): string {
  const id = createId();
  const variableIndex = Object.values(session.nodes).filter(
    (node) => node.kind !== 'input',
  ).length + 1;
  session.nodes[id] = {
    id,
    parentId,
    kind: 'calc',
    variable: `n${variableIndex}`,
    inputs: [{ sourceId: parentId, alias: 'x' }],
    order,
    ...partial,
  };
  return id;
}
