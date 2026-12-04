import { CalcNode, CalcSession, sessionInputIds } from '../models/calc.model';
import {
  directDependents,
  hasGraphFeatures,
  isInputNode,
  migrateSession,
  nodeDependencies,
  nodeInputs,
  nodeReferenceIds,
} from '../models/session-migration';

export const BRANCH_COLORS = [
  '#1D4ED8',
  '#6D28D9',
  '#047857',
  '#B45309',
  '#BE185D',
  '#0E7490',
] as const;

export type TreeOrientation = 'horizontal' | 'vertical';

export interface LayoutOptions {
  orientation?: TreeOrientation;
  collapsed?: readonly string[];
  nodeWidth?: number;
  nodeHeight?: number;
  gapX?: number;
  gapY?: number;
  padding?: number;
}

export interface PositionedNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  parentId: string | null;
  colorIndex: number;
}

export interface LayoutEdge {
  id: string;
  fromId: string;
  toId: string;
  path: string;
  colorIndex: number;
  kind?: 'input' | 'reference';
  alias?: string;
}

export interface TreeLayout {
  nodes: PositionedNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

export interface TreeRow {
  node: CalcNode;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  colorIndex: number;
}

export function branchColor(index: number): string {
  if (index < 0) return '#475569';
  return BRANCH_COLORS[index % BRANCH_COLORS.length];
}

export function layoutTree(session: CalcSession, options: LayoutOptions = {}): TreeLayout {
  const orientation = options.orientation ?? 'horizontal';
  const nodeWidth = options.nodeWidth ?? 236;
  const nodeHeight = options.nodeHeight ?? 136;
  const gapX = options.gapX ?? 72;
  const gapY = options.gapY ?? 28;
  const padding = options.padding ?? 40;
  const collapsed = new Set(options.collapsed ?? []);

  const root = session.nodes[session.rootId];
  if (!root) {
    return { nodes: [], edges: [], width: 0, height: 0 };
  }

  const childrenByParent = new Map<string, CalcNode[]>();
  for (const node of Object.values(session.nodes)) {
    if (!node.parentId || !session.nodes[node.parentId]) continue;
    const siblings = childrenByParent.get(node.parentId) ?? [];
    siblings.push(node);
    childrenByParent.set(node.parentId, siblings);
  }
  for (const siblings of childrenByParent.values()) {
    siblings.sort((a, b) => a.order - b.order);
  }

  const visibleChildren = (id: string): CalcNode[] =>
    collapsed.has(id) ? [] : (childrenByParent.get(id) ?? []);

  const spans = new Map<string, number>();
  const spanOf = (id: string, visiting: Set<string>): number => {
    if (visiting.has(id)) return orientation === 'horizontal' ? nodeHeight : nodeWidth;
    visiting.add(id);
    const kids = visibleChildren(id);
    const base = orientation === 'horizontal' ? nodeHeight : nodeWidth;
    const gap = orientation === 'horizontal' ? gapY : gapX;
    let total = 0;
    kids.forEach((child, index) => {
      total += spanOf(child.id, visiting) + (index > 0 ? gap : 0);
    });
    visiting.delete(id);
    const span = Math.max(base, total);
    spans.set(id, span);
    return span;
  };
  spanOf(root.id, new Set());

  const colorIndexes = new Map<string, number>();
  const assigned = new Set<string>();
  const assignColor = (id: string, colorIndex: number): void => {
    if (assigned.has(id)) return;
    assigned.add(id);
    colorIndexes.set(id, colorIndex);
    visibleChildren(id).forEach((child) => assignColor(child.id, colorIndex));
  };
  colorIndexes.set(root.id, -1);
  assigned.add(root.id);
  visibleChildren(root.id).forEach((child, index) => assignColor(child.id, index));

  const nodes: PositionedNode[] = [];
  let maxDepth = 0;

  const horizontalPlace = (id: string, depth: number, top: number): void => {
    const span = spans.get(id) ?? nodeHeight;
    const node = session.nodes[id];
    const x = padding + depth * (nodeWidth + gapX);
    const y = top + span / 2 - nodeHeight / 2;
    maxDepth = Math.max(maxDepth, depth);
    nodes.push({
      id,
      x,
      y,
      w: nodeWidth,
      h: nodeHeight,
      depth,
      parentId: node.parentId,
      colorIndex: colorIndexes.get(id) ?? -1,
    });
    let cursor = top;
    for (const child of visibleChildren(id)) {
      const childSpan = spans.get(child.id) ?? nodeHeight;
      horizontalPlace(child.id, depth + 1, cursor);
      cursor += childSpan + gapY;
    }
  };

  const verticalPlace = (id: string, depth: number, left: number): void => {
    const span = spans.get(id) ?? nodeWidth;
    const node = session.nodes[id];
    const x = left + span / 2 - nodeWidth / 2;
    const y = padding + depth * (nodeHeight + gapY);
    maxDepth = Math.max(maxDepth, depth);
    nodes.push({
      id,
      x,
      y,
      w: nodeWidth,
      h: nodeHeight,
      depth,
      parentId: node.parentId,
      colorIndex: colorIndexes.get(id) ?? -1,
    });
    let cursor = left;
    for (const child of visibleChildren(id)) {
      const childSpan = spans.get(child.id) ?? nodeWidth;
      verticalPlace(child.id, depth + 1, cursor);
      cursor += childSpan + gapX;
    }
  };

  if (orientation === 'horizontal') {
    horizontalPlace(root.id, 0, padding);
  } else {
    verticalPlace(root.id, 0, padding);
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges: LayoutEdge[] = [];
  for (const node of nodes) {
    if (!node.parentId) continue;
    const parent = byId.get(node.parentId);
    if (!parent) continue;
    edges.push({
      id: `${parent.id}->${node.id}`,
      fromId: parent.id,
      toId: node.id,
      colorIndex: node.colorIndex,
      kind: 'input',
      alias: 'x',
      path: edgePath(parent, node, orientation),
    });
  }

  const width =
    padding * 2 +
    (orientation === 'horizontal'
      ? (maxDepth + 1) * nodeWidth + maxDepth * gapX
      : (spans.get(root.id) ?? nodeWidth));
  const height =
    padding * 2 +
    (orientation === 'horizontal'
      ? (spans.get(root.id) ?? nodeHeight)
      : (maxDepth + 1) * nodeHeight + maxDepth * gapY);

  return { nodes, edges, width, height };
}

function edgePath(parent: PositionedNode, child: PositionedNode, orientation: TreeOrientation): string {
  if (orientation === 'horizontal') {
    const x1 = parent.x + parent.w;
    const y1 = parent.y + parent.h / 2;
    const x2 = child.x;
    const y2 = child.y + child.h / 2;
    const control = Math.max(28, (x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + control} ${y1}, ${x2 - control} ${y2}, ${x2} ${y2}`;
  }
  const x1 = parent.x + parent.w / 2;
  const y1 = parent.y + parent.h;
  const x2 = child.x + child.w / 2;
  const y2 = child.y;
  const control = Math.max(28, (y2 - y1) / 2);
  return `M ${x1} ${y1} C ${x1} ${y1 + control}, ${x2} ${y2 - control}, ${x2} ${y2}`;
}

export function flattenTree(session: CalcSession, collapsedIds: readonly string[] = []): TreeRow[] {
  const collapsed = new Set(collapsedIds);
  const childrenByParent = new Map<string, CalcNode[]>();
  for (const node of Object.values(session.nodes)) {
    if (!node.parentId || !session.nodes[node.parentId]) continue;
    const siblings = childrenByParent.get(node.parentId) ?? [];
    siblings.push(node);
    childrenByParent.set(node.parentId, siblings);
  }
  for (const siblings of childrenByParent.values()) {
    siblings.sort((a, b) => a.order - b.order);
  }

  const rows: TreeRow[] = [];
  const walk = (node: CalcNode, depth: number, colorIndex: number): void => {
    const kids = childrenByParent.get(node.id) ?? [];
    const isCollapsed = collapsed.has(node.id);
    rows.push({
      node,
      depth,
      hasChildren: kids.length > 0,
      collapsed: isCollapsed,
      colorIndex,
    });
    if (isCollapsed) return;
    kids.forEach((child, index) => {
      const childColor = depth === 0 ? index : colorIndex;
      walk(child, depth + 1, childColor);
    });
  };
  const root = session.nodes[session.rootId];
  if (root) {
    walk(root, 0, -1);
  }
  return rows;
}

/**
 * Layered DAG layout: input nodes at level 0, calculation nodes after all their
 * direct inputs and expression references.
 */
export function layoutGraph(
  rawSession: CalcSession,
  options: LayoutOptions = {},
): TreeLayout {
  const session = migrateSession(rawSession);
  const nodeWidth = options.nodeWidth ?? 236;
  const nodeHeight = options.nodeHeight ?? 136;
  const gapX = options.gapX ?? 92;
  const gapY = options.gapY ?? 28;
  const padding = options.padding ?? 40;
  const collapsed = new Set(options.collapsed ?? []);
  const inputIds = sessionInputIds(session).filter(
    (id) => session.nodes[id] && isInputNode(session.nodes[id]),
  );

  const visible = new Set<string>(inputIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of Object.values(session.nodes)) {
      if (visible.has(node.id) || isInputNode(node)) continue;
      const hasVisibleInput = nodeInputs(node).some(
        (input) => visible.has(input.sourceId) && !collapsed.has(input.sourceId),
      );
      if (hasVisibleInput) {
        visible.add(node.id);
        changed = true;
      }
    }
  }

  const dependencies = nodeDependencies(session);
  const levelMemo = new Map<string, number>();
  const visiting = new Set<string>();
  const levelOf = (id: string): number => {
    if (levelMemo.has(id)) return levelMemo.get(id)!;
    const node = session.nodes[id];
    if (!node || isInputNode(node)) {
      levelMemo.set(id, 0);
      return 0;
    }
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let level = 0;
    for (const dependency of dependencies.get(id) ?? []) {
      if (visible.has(dependency)) {
        level = Math.max(level, levelOf(dependency) + 1);
      }
    }
    visiting.delete(id);
    const result = Math.max(1, level);
    levelMemo.set(id, result);
    return result;
  };

  const levels = new Map<number, CalcNode[]>();
  for (const node of Object.values(session.nodes)) {
    if (!visible.has(node.id)) continue;
    const level = levelOf(node.id);
    const list = levels.get(level) ?? [];
    list.push(node);
    levels.set(level, list);
  }

  for (const list of levels.values()) {
    list.sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      return (a.label ?? '').localeCompare(b.label ?? '', 'es');
    });
  }

  const maxLevel = Math.max(0, ...levels.keys());
  const maxRows = Math.max(1, ...[...levels.values()].map((list) => list.length));
  const colorMap = new Map<string, number>();
  inputIds.forEach((id, index) => colorMap.set(id, index));

  const nodes: PositionedNode[] = [];
  const byId = new Map<string, PositionedNode>();
  const usableHeight = maxRows * nodeHeight + (maxRows - 1) * gapY;

  for (let level = 0; level <= maxLevel; level++) {
    const list = levels.get(level) ?? [];
    const startY = padding + (usableHeight - (list.length * nodeHeight + (list.length - 1) * gapY)) / 2;
    list.forEach((node, index) => {
      const colorIndex =
        colorMap.get(node.id) ??
        (node.inputs?.length
          ? colorMap.get(node.inputs[0].sourceId) ?? level % BRANCH_COLORS.length
          : level % BRANCH_COLORS.length);
      colorMap.set(node.id, colorIndex);
      const positioned: PositionedNode = {
        id: node.id,
        x: padding + level * (nodeWidth + gapX),
        y: startY + index * (nodeHeight + gapY),
        w: nodeWidth,
        h: nodeHeight,
        depth: level,
        parentId: node.parentId,
        colorIndex,
      };
      nodes.push(positioned);
      byId.set(node.id, positioned);
    });
  }

  const edges: LayoutEdge[] = [];
  for (const node of Object.values(session.nodes)) {
    const target = byId.get(node.id);
    if (!target) continue;
    const directSources = new Set<string>();
    for (const input of nodeInputs(node)) {
      if (!visible.has(input.sourceId) || collapsed.has(input.sourceId)) continue;
      const source = byId.get(input.sourceId);
      if (!source) continue;
      directSources.add(input.sourceId);
      edges.push({
        id: `${source.id}->${node.id}:input:${input.alias}`,
        fromId: source.id,
        toId: node.id,
        colorIndex: target.colorIndex,
        kind: 'input',
        alias: input.alias,
        path: edgePath(source, target, 'horizontal'),
      });
    }
    for (const referenceId of nodeReferenceIds(session, node)) {
      if (
        directSources.has(referenceId) ||
        !visible.has(referenceId) ||
        collapsed.has(referenceId)
      ) {
        continue;
      }
      const source = byId.get(referenceId);
      if (!source) continue;
      edges.push({
        id: `${source.id}->${node.id}:ref`,
        fromId: source.id,
        toId: node.id,
        colorIndex: target.colorIndex,
        kind: 'reference',
        alias: session.nodes[referenceId]?.variable,
        path: edgePath(source, target, 'horizontal'),
      });
    }
  }

  const width =
    nodes.length === 0
      ? 0
      : padding * 2 + (maxLevel + 1) * nodeWidth + maxLevel * gapX;
  const height = nodes.length === 0 ? 0 : padding * 2 + usableHeight;

  return { nodes, edges, width, height };
}

export function flattenGraph(
  rawSession: CalcSession,
  collapsedIds: readonly string[] = [],
): TreeRow[] {
  const session = migrateSession(rawSession);
  const collapsed = new Set(collapsedIds);
  const layout = layoutGraph(session, { collapsed: collapsedIds });
  const rows = layout.nodes
    .map((positioned) => {
      const node = session.nodes[positioned.id];
      return {
        node,
        depth: positioned.depth,
        hasChildren: directDependents(session, positioned.id).length > 0,
        collapsed: collapsed.has(positioned.id),
        colorIndex: positioned.colorIndex,
      };
    })
    .filter((row): row is TreeRow => !!row.node);
  return rows.sort((a, b) => {
    if (a.depth !== b.depth) return a.depth - b.depth;
    return (a.node.order ?? 0) - (b.node.order ?? 0);
  });
}

export function layoutSession(
  session: CalcSession,
  options: LayoutOptions = {},
): TreeLayout {
  return hasGraphFeatures(session) ? layoutGraph(session, options) : layoutTree(session, options);
}

export function flattenSession(
  session: CalcSession,
  collapsedIds: readonly string[] = [],
): TreeRow[] {
  return hasGraphFeatures(session)
    ? flattenGraph(session, collapsedIds)
    : flattenTree(session, collapsedIds);
}
