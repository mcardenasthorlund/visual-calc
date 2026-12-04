import { describe, expect, it } from 'vitest';
import { createInputNode, createSession } from '../services/session-factory';
import { CalcInput, CalcNode, CalcSession, createId } from './calc.model';
import {
  descendantDependents,
  directDependents,
  findCycleNodes,
  hasGraphFeatures,
  nextInputAlias,
  nodeReferenceIds,
  validVariable,
} from './session-migration';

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
    op: patch.op ?? 'expr',
    operand: patch.operand,
    expression: patch.expression,
  };
  session.nodes[id] = node;
  return node;
}

describe('session migration helpers', () => {
  it('assigns consecutive direct-input aliases', () => {
    expect(nextInputAlias([])).toBe('x');
    expect(nextInputAlias(['x'])).toBe('y');
    expect(nextInputAlias(['x', 'y'])).toBe('z');
    expect(nextInputAlias(['x', 'y', 'z'])).toBe('i4');
    expect(nextInputAlias(['x', 'i4'])).toBe('y');
  });

  it('rejects reserved, duplicated and invalid output variables', () => {
    const session = createSession('Variables', 10);
    addCalc(session, [{ sourceId: session.rootId, alias: 'x' }], {
      variable: 'total',
      expression: 'x',
    });

    expect(validVariable('total', session)).toBe(false);
    expect(validVariable('x', session)).toBe(false);
    expect(validVariable('round', session)).toBe(false);
    expect(validVariable('1total', session)).toBe(false);
    expect(validVariable('nuevo', session)).toBe(true);
    expect(
      validVariable(
        'total',
        session,
        Object.values(session.nodes).find((node) => node.variable === 'total')?.id,
      ),
    ).toBe(true);
  });

  it('finds direct and transitive dependents through inputs and references', () => {
    const session = createSession('Dependents', 10);
    const y = createInputNode('Entrada y', 20, 1);
    session.nodes[y.id] = y;
    session.rootIds = [session.rootId, y.id];

    const sum = addCalc(
      session,
      [
        { sourceId: session.rootId, alias: 'x' },
        { sourceId: y.id, alias: 'y' },
      ],
      { variable: 'suma', expression: 'x + y' },
    );
    const doubled = addCalc(
      session,
      [{ sourceId: sum.id, alias: 'x' }],
      { variable: 'doble', expression: 'x * 2' },
    );
    const byReference = addCalc(
      session,
      [{ sourceId: session.rootId, alias: 'x' }],
      { variable: 'ref', expression: 'x + doble' },
    );

    expect(directDependents(session, session.rootId).map((node) => node.id).sort()).toEqual(
      [sum.id, byReference.id].sort(),
    );
    expect(directDependents(session, sum.id).map((node) => node.id)).toEqual([doubled.id]);
    expect([...descendantDependents(session, session.rootId)].sort()).toEqual(
      [sum.id, doubled.id, byReference.id].sort(),
    );
    expect(nodeReferenceIds(session, byReference)).toEqual([doubled.id]);
    expect(hasGraphFeatures(session)).toBe(true);
  });

  it('detects cycles without flagging independent nodes', () => {
    const session = createSession('Cycles', 10);
    const a = addCalc(session, [{ sourceId: session.rootId, alias: 'x' }], {
      variable: 'a',
      expression: 'b',
    });
    const b = addCalc(session, [{ sourceId: session.rootId, alias: 'x' }], {
      variable: 'b',
      expression: 'a',
    });
    const independent = addCalc(session, [{ sourceId: session.rootId, alias: 'x' }], {
      variable: 'libre',
      expression: 'x + 1',
    });

    const cycle = findCycleNodes(session);
    expect(cycle.has(a.id)).toBe(true);
    expect(cycle.has(b.id)).toBe(true);
    expect(cycle.has(independent.id)).toBe(false);
    expect(cycle.has(session.rootId)).toBe(false);
  });
});
