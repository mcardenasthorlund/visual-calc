import { describe, expect, it } from 'vitest';
import { createDemoSession, createInputNode, createSession } from '../services/session-factory';
import { migrateSession } from '../models/session-migration';
import {
  descendantIds,
  evaluateExpression,
  evaluateNode,
  pathToNode,
  resolveTree,
  validateExpression,
} from './engine';
import { CalcInput, CalcNode, CalcSession, createId } from '../models/calc.model';

function nodeByLabel(session: ReturnType<typeof createSession>, label: string) {
  const node = Object.values(session.nodes).find((candidate) => candidate.label === label);
  if (!node) throw new Error(`Missing demo node: ${label}`);
  return node;
}

describe('resolveTree', () => {
  it('resolves every branch of the demo session', () => {
    const session = createDemoSession();
    expect(session.sample).toBe(true);
    const results = resolveTree(session);

    expect(results.get(session.rootId)?.value).toBe(1200);
    expect(results.get(nodeByLabel(session, 'IVA 21 %').id)?.value).toBe(1452);
    expect(results.get(nodeByLabel(session, 'Descuento 15 %').id)?.value).toBe(1020);
    expect(results.get(nodeByLabel(session, 'Envío').id)?.value).toBe(1069);
    expect(results.get(nodeByLabel(session, '3 unidades').id)?.value).toBe(3207);
    expect(results.get(nodeByLabel(session, 'Seguro anual').id)?.value).toBe(1235);
    expect(results.get(nodeByLabel(session, 'Anticipo 50 %').id)?.value).toBe(726);
  });

  it('propagates an intermediate edit to all descendants', () => {
    const session = createDemoSession();
    const descuento = nodeByLabel(session, 'Descuento 15 %');
    descuento.operand = 0.5;

    const results = resolveTree(session);
    expect(results.get(descuento.id)?.value).toBe(600);
    expect(results.get(nodeByLabel(session, 'Envío').id)?.value).toBe(649);
    expect(results.get(nodeByLabel(session, '3 unidades').id)?.value).toBe(1947);
    expect(results.get(nodeByLabel(session, 'IVA 21 %').id)?.value).toBe(1452);
  });

  it('keeps sibling branches independent', () => {
    const session = createDemoSession();
    const iva = nodeByLabel(session, 'IVA 21 %');
    iva.operand = 2;

    const results = resolveTree(session);
    expect(results.get(iva.id)?.value).toBe(2400);
    expect(results.get(nodeByLabel(session, 'Descuento 15 %').id)?.value).toBe(1020);
  });

  it('propagates division-by-zero errors down the branch', () => {
    const session = createSession('Errors', 10);
    const rootId = session.rootId;
    const firstId = createId();
    const secondId = createId();
    session.nodes[firstId] = {
      id: firstId,
      parentId: rootId,
      order: 0,
      op: 'div',
      operand: 0,
    };
    session.nodes[secondId] = {
      id: secondId,
      parentId: firstId,
      order: 0,
      op: 'add',
      operand: 5,
    };

    const results = resolveTree(session);
    expect(results.get(firstId)?.error).toContain('División');
    expect(results.get(secondId)?.error).toContain('División');
    expect(results.get(secondId)?.value).toBeNull();
  });

  it('supports advanced expressions with x', () => {
    const session = createSession('Expr', 200);
    const rootId = session.rootId;
    const id = createId();
    session.nodes[id] = {
      id,
      parentId: rootId,
      order: 0,
      op: 'expr',
      expression: 'round(x * 1.21)',
    };

    expect(resolveTree(session).get(id)?.value).toBe(242);
  });

  it('rejects unknown variables and assignments', () => {
    expect(validateExpression('x * 2').ok).toBe(true);
    expect(validateExpression('y * 2').ok).toBe(false);
    expect(validateExpression('x = 2').ok).toBe(false);
    expect(validateExpression('window.alert(1)').ok).toBe(false);
  });
});

describe('evaluateNode', () => {
  it('applies every simple operation', () => {
    expect(evaluateNode(10, { op: 'add', operand: 5 }).value).toBe(15);
    expect(evaluateNode(10, { op: 'sub', operand: 5 }).value).toBe(5);
    expect(evaluateNode(10, { op: 'mul', operand: 5 }).value).toBe(50);
    expect(evaluateNode(10, { op: 'div', operand: 5 }).value).toBe(2);
    expect(evaluateNode(10, { op: 'pow', operand: 2 }).value).toBe(100);
    expect(evaluateNode(200, { op: 'percent', operand: 21 }).value).toBe(42);
  });

  it('avoids floating point noise', () => {
    expect(evaluateNode(0.1, { op: 'add', operand: 0.2 }).value).toBe(0.3);
  });
});

describe('DAG resolution', () => {
  it('evaluates a node with multiple direct inputs', () => {
    const session = createSession('DAG', 10);
    const y = createInputNode('Entrada y', 20, 1);
    session.nodes[y.id] = y;
    session.rootIds = [session.rootId, y.id];

    const calc = addCalc(
      session,
      [
        { sourceId: session.rootId, alias: 'x' },
        { sourceId: y.id, alias: 'y' },
      ],
      { op: 'expr', expression: 'x + y', variable: 'total' },
    );

    const result = resolveTree(session).get(calc.id);
    expect(result?.value).toBe(30);
    expect(result?.inputs).toEqual({ x: 10, y: 20 });
    expect(result?.error).toBeNull();
  });

  it('resolves references to previous node variables', () => {
    const session = createSession('Refs', 10);
    const doble = addCalc(
      session,
      [{ sourceId: session.rootId, alias: 'x' }],
      { op: 'expr', expression: 'x * 2', variable: 'doble' },
    );
    const mas = addCalc(
      session,
      [{ sourceId: session.rootId, alias: 'x' }],
      { op: 'expr', expression: 'x + 5', variable: 'mas' },
    );
    const total = addCalc(
      session,
      [{ sourceId: mas.id, alias: 'x' }],
      { op: 'expr', expression: 'x + doble', variable: 'total' },
    );

    const results = resolveTree(session);
    expect(results.get(doble.id)?.value).toBe(20);
    expect(results.get(mas.id)?.value).toBe(15);
    expect(results.get(total.id)?.value).toBe(35);
    expect(results.get(total.id)?.references).toEqual({ doble: 20 });
  });

  it('marks cycles and requires expressions for multi-input nodes', () => {
    const session = createSession('Cycle', 10);
    const a = addCalc(
      session,
      [{ sourceId: session.rootId, alias: 'x' }],
      { op: 'expr', expression: 'b', variable: 'a' },
    );
    const b = addCalc(
      session,
      [{ sourceId: session.rootId, alias: 'x' }],
      { op: 'expr', expression: 'a', variable: 'b' },
    );
    const valid = addCalc(
      session,
      [{ sourceId: session.rootId, alias: 'x' }],
      { op: 'add', operand: 1, variable: 'valid' },
    );
    const multi = addCalc(
      session,
      [
        { sourceId: session.rootId, alias: 'x' },
        { sourceId: valid.id, alias: 'y' },
      ],
      { op: 'add', operand: 1, variable: 'multi' },
    );

    const results = resolveTree(session);
    expect(results.get(a.id)?.error).toContain('ciclo');
    expect(results.get(b.id)?.error).toContain('ciclo');
    expect(results.get(multi.id)?.error).toContain('varias entradas');
  });

  it('migrates legacy single-parent sessions to the DAG model', () => {
    const legacy = {
      id: 'legacy',
      title: 'Legacy',
      rootId: 'root',
      nodes: {
        root: { id: 'root', parentId: null, base: 10, order: 0 },
        child: { id: 'child', parentId: 'root', op: 'add', operand: 5, order: 1 },
      },
      collapsed: [],
      format: { style: 'number', currency: 'EUR', decimals: 2 },
      schema: 1,
      createdAt: 1,
      updatedAt: 1,
    } as unknown as CalcSession;

    const migrated = migrateSession(legacy);
    expect(migrated.schema).toBe(2);
    expect(migrated.rootIds).toEqual(['root']);
    expect(migrated.nodes['root'].kind).toBe('input');
    expect(migrated.nodes['child'].kind).toBe('calc');
    expect(migrated.nodes['child'].inputs).toEqual([{ sourceId: 'root', alias: 'x' }]);
    expect(migrated.nodes['child'].variable).toBe('n1');
    expect(resolveTree(migrated).get('child')?.value).toBe(15);
  });

  it('accepts extra expression variables only when declared', () => {
    expect(validateExpression('x + y', ['x', 'y']).ok).toBe(true);
    expect(validateExpression('x + y').ok).toBe(false);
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

describe('tree helpers', () => {
  it('builds the path from root to node', () => {
    const session = createDemoSession();
    const unidades = nodeByLabel(session, '3 unidades');
    expect(pathToNode(session, unidades.id).map((node) => node.label)).toEqual([
      'Entrada x',
      'Descuento 15 %',
      'Envío',
      '3 unidades',
    ]);
  });

  it('counts descendants', () => {
    const session = createDemoSession();
    const descuento = nodeByLabel(session, 'Descuento 15 %');
    expect(descendantIds(session, descuento.id)).toHaveLength(2);
  });

  it('evaluates expressions directly', () => {
    expect(evaluateExpression('x * 2 + 1', 10)).toBe(21);
  });
});
