import { describe, expect, it } from 'vitest';
import { createDemoSession, createInputNode, createSession } from '../services/session-factory';
import { CalcInput, CalcNode, CalcSession, createId } from '../models/calc.model';
import { hasGraphFeatures } from '../models/session-migration';
import {
  flattenGraph,
  flattenTree,
  layoutGraph,
  layoutSession,
  layoutTree,
} from './layout-engine';

describe('layoutTree', () => {
  it('places one node per visible tree node and one edge per parent link', () => {
    const session = createDemoSession();
    const layout = layoutTree(session);
    expect(layout.nodes).toHaveLength(Object.keys(session.nodes).length);
    expect(layout.edges).toHaveLength(Object.keys(session.nodes).length - 1);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it('keeps siblings in separate vertical slots in horizontal orientation', () => {
    const session = createSession('Siblings', 10);
    const root = session.nodes[session.rootId];
    for (let index = 0; index < 4; index++) {
      session.nodes[`child-${index}`] = {
        id: `child-${index}`,
        parentId: root.id,
        order: index,
        op: 'add',
        operand: index,
      };
    }

    const layout = layoutTree(session, { orientation: 'horizontal' });
    const children = layout.nodes.filter((node) => node.depth === 1);
    expect(children).toHaveLength(4);
    const ys = children.map((node) => node.y);
    expect(new Set(ys).size).toBe(4);
    const sorted = [...children].sort((a, b) => a.y - b.y);
    for (let index = 1; index < sorted.length; index++) {
      expect(sorted[index].y).toBeGreaterThanOrEqual(sorted[index - 1].y + sorted[index - 1].h);
    }
  });

  it('hides collapsed subtrees', () => {
    const session = createDemoSession();
    const descuento = Object.values(session.nodes).find(
      (node) => node.label === 'Descuento 15 %',
    )!;
    session.collapsed = [descuento.id];
    const layout = layoutTree(session, { collapsed: session.collapsed });
    expect(layout.nodes.some((node) => node.id === descuento.id)).toBe(true);
    expect(layout.nodes).toHaveLength(Object.keys(session.nodes).length - 2);
  });

  it('supports vertical orientation with unique horizontal slots', () => {
    const session = createDemoSession();
    const layout = layoutTree(session, { orientation: 'vertical' });
    const root = layout.nodes.find((node) => node.depth === 0)!;
    const children = layout.nodes.filter((node) => node.depth === 1);
    expect(root).toBeDefined();
    expect(children.length).toBeGreaterThan(1);
    for (const child of children) {
      expect(child.y).toBeGreaterThan(root.y + root.h);
    }
    expect(new Set(children.map((node) => node.x)).size).toBe(children.length);
  });

  it('assigns one branch colour per root child and inherits it', () => {
    const session = createSession('Colors', 10);
    const root = session.nodes[session.rootId];
    const branchA = createId();
    const branchB = createId();
    const nested = createId();
    session.nodes[branchA] = { id: branchA, parentId: root.id, order: 0, op: 'add', operand: 1 };
    session.nodes[branchB] = { id: branchB, parentId: root.id, order: 1, op: 'mul', operand: 2 };
    session.nodes[nested] = { id: nested, parentId: branchA, order: 0, op: 'add', operand: 3 };

    const layout = layoutTree(session);
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));
    expect(byId.get(branchA)?.colorIndex).toBe(0);
    expect(byId.get(branchB)?.colorIndex).toBe(1);
    expect(byId.get(nested)?.colorIndex).toBe(0);
  });
});

describe('flattenTree', () => {
  it('walks the tree depth-first and respects collapsed branches', () => {
    const session = createDemoSession();
    const rows = flattenTree(session);
    expect(rows[0].depth).toBe(0);
    expect(rows.some((row) => row.depth === 3)).toBe(true);
    expect(rows.filter((row) => row.depth === 1)).toHaveLength(3);

    const descuento = Object.values(session.nodes).find(
      (node) => node.label === 'Descuento 15 %',
    )!;
    const collapsedRows = flattenTree(session, [descuento.id]);
    expect(collapsedRows.some((row) => row.node.id === descuento.id)).toBe(true);
    expect(collapsedRows.some((row) => row.node.parentId === descuento.id)).toBe(false);
  });
});

function addCalc(
  session: CalcSession,
  inputs: CalcInput[],
  patch: Partial<CalcNode> & { variable: string },
): CalcNode {
  const id = createId();
  const node: CalcNode = {
    id,
    parentId: inputs[0]?.sourceId ?? null,
    kind: 'calc',
    inputs,
    variable: patch.variable,
    order: Object.keys(session.nodes).length,
    op: patch.op,
    operand: patch.operand,
    expression: patch.expression,
    label: patch.label,
  };
  session.nodes[id] = node;
  return node;
}

describe('layoutGraph', () => {
  it('places inputs at level 0 and resolves cross-reference edges', () => {
    const session = createSession('DAG layout', 10);
    const y = createInputNode('Entrada y', 20, 1);
    session.nodes[y.id] = y;
    session.rootIds = [session.rootId, y.id];

    const sum = addCalc(
      session,
      [
        { sourceId: session.rootId, alias: 'x' },
        { sourceId: y.id, alias: 'y' },
      ],
      { op: 'expr', expression: 'x + y', variable: 'suma' },
    );
    const double = addCalc(
      session,
      [{ sourceId: session.rootId, alias: 'x' }],
      { op: 'expr', expression: 'x * 2', variable: 'doble' },
    );
    const total = addCalc(
      session,
      [{ sourceId: session.rootId, alias: 'x' }],
      { op: 'expr', expression: 'x + doble', variable: 'total' },
    );

    expect(hasGraphFeatures(session)).toBe(true);
    const layout = layoutGraph(session);
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));

    expect(byId.get(session.rootId)?.depth).toBe(0);
    expect(byId.get(y.id)?.depth).toBe(0);
    expect(byId.get(sum.id)?.depth).toBe(1);
    expect(byId.get(double.id)?.depth).toBe(1);
    expect(byId.get(total.id)?.depth).toBe(2);

    expect(layout.edges.filter((edge) => edge.kind === 'input')).toHaveLength(4);
    expect(layout.edges.filter((edge) => edge.kind === 'reference')).toHaveLength(1);
    expect(layout.edges.find((edge) => edge.kind === 'reference')?.fromId).toBe(double.id);

    const rows = flattenGraph(session);
    expect(rows).toHaveLength(5);
    expect(rows.filter((row) => row.depth === 0)).toHaveLength(2);
    expect(layoutSession(session).nodes).toHaveLength(5);
  });

  it('keeps the existing tree layout for simple sessions', () => {
    const session = createDemoSession();
    expect(hasGraphFeatures(session)).toBe(false);
    expect(layoutSession(session).nodes).toHaveLength(
      layoutTree(session).nodes.length,
    );
  });
});
