import type { TimelineEntry, TimelineLink } from '../dsh/selectorTypes.js';
import type { TimelineFamily } from './timelineLayout.js';

export const cardWidth = 226, cardHeight = 100, gutter = 85, rowGap = 44, inset = 32;
export interface Point { x: number; y: number }
export interface MapNode extends Point {
  entry: TimelineEntry;
  index: number;
  level: number;
  lane: number;
  color: number;
}
export interface MapLine { from: MapNode; to: MapNode; link: TimelineLink; path: string }
export interface BranchGraph { nodes: MapNode[]; lines: MapLine[]; width: number; height: number; missing: number }

/** Parent-before-child layout. Empty routing slots keep long edges out of
 * intervening cards. A disconnected or cyclic reference is never invented. */
export function branchGraph(family: TimelineFamily): BranchGraph {
  const nodes: MapNode[] = [];
  const byId = new Map<string, MapNode>();
  const lines: MapLine[] = [];
  let missing = 0;
  const levels: MapNode[][] = [];
  for (const entry of family.entries) {
    const parents: { from: MapNode; link: TimelineLink }[] = [];
    for (const link of entry.links) {
      const from = byId.get(link.sourceId);
      if (from) parents.push({ from, link });
      else missing++;
    }
    const level = parents.reduce((n, p) => Math.max(n, p.from.level + 1), 0);
    const column = levels[level] ??= [];
    const node: MapNode = { entry, index: nodes.length, level, lane: column.length,
      color: !entry.links.length ? 0 : entry.links.length > 1 ? 2 : entry.links[0].kind === 'fork' ? 1 : 3,
      x: inset + level * (cardWidth + gutter), y: 0 };
    column.push(node); nodes.push(node); byId.set(entry.id, node);
    for (const { from, link } of parents) lines.push({ from, to: node, link, path: '' });
  }

  // Order sinks sharing the same source together. Sorting a whole column by
  // parent rank prevents independent roots crossing the primary fork tree.
  const outgoing = new Map<MapNode, MapNode[]>();
  for (const { from, to } of lines) {
    if (!outgoing.has(from)) outgoing.set(from, []);
    outgoing.get(from)!.push(to);
  }
  for (let i = levels.length - 2; i >= 0; i--) {
    const score = (n: MapNode) => outgoing.get(n)?.reduce((min, c) => Math.min(min, c.lane), Infinity) ?? -1;
    levels[i].sort((a, b) => score(a) - score(b) || a.index - b.index);
    levels[i].forEach((n, j) => { n.lane = j; });
  }
  const rows = levels.reduce((n, level) => Math.max(n, level.length), 1);
  const vertical = cardHeight + rowGap;
  for (const column of levels) for (const n of column) {
    n.y = inset + (n.lane + (rows - column.length) / 2) * vertical;
  }
  const width = Math.max(1, levels.length) * (cardWidth + gutter) - gutter + 2 * inset;
  const height = rows * vertical - rowGap + 2 * inset;
  // A long edge travels along the outside of the grid. It turns only in
  // gutters and never obscures the text or action area of an intermediate node.
  for (const line of lines) {
    const { from, to } = line;
    const x0 = from.x + cardWidth, y0 = from.y + cardHeight / 2;
    const x1 = to.x, y1 = to.y + cardHeight / 2;
    if (to.level === from.level + 1) {
      line.path = 'M' + x0 + ' ' + y0 + ' C' + (x0 + gutter * .56) + ' ' + y0 + ' ' + (x1 - gutter * .56) + ' ' + y1 + ' ' + x1 + ' ' + y1;
    } else {
      const low = (y0 + y1) >= height;
      const dir = low ? 1 : -1;
      const rail = low ? height - 12 - (from.index % 4) * 4 : 12 + (from.index % 4) * 4;
      const a = x0 + 20 + (from.index % 4) * 6, b = x1 - 20 - (from.index % 4) * 6;
      line.path = 'M' + x0 + ' ' + y0 + ' Q' + a + ' ' + y0 + ' ' + a + ' ' + (y0 + dir * 20)
        + ' V' + (rail - dir * 16) + ' Q' + a + ' ' + rail + ' ' + (a + 16) + ' ' + rail
        + ' H' + (b - 16) + ' Q' + b + ' ' + rail + ' ' + b + ' ' + (rail - dir * 16)
        + ' V' + (y1 + dir * 20) + ' Q' + b + ' ' + y1 + ' ' + x1 + ' ' + y1;
    }
  }
  return { nodes, lines, width, height, missing };
}

export function graphTitle(row: TimelineEntry) {
  // Selector uses a short ID as the fallback title. Do not export that ID.
  if (row.title === 'Session ' + row.id.slice(0, 16)) return '未命名会话';
  let size = 0, title = '';
  for (const ch of row.title.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ')) {
    size += /[MW@%#]/.test(ch) ? 1.1 : /[\x20-\x7e]/.test(ch) ? .63 : 1;
    if (size > 11.5) return title + '…';
    title += ch;
  }
  return title;
}

/** Freeze the rendered vector geometry, excluding interactive attributes and
 * host resources. The graph has no foreignObject, HTML markup or raw IDs. */
export function portableGraph(svg: SVGSVGElement): Blob {
  const out = svg.cloneNode(true) as SVGSVGElement;
  out.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  out.setAttribute('width', String(svg.viewBox.baseVal.width));
  out.setAttribute('height', String(svg.viewBox.baseVal.height));
  for (const node of [out, ...out.querySelectorAll('*')]) {
    for (const attr of Array.from(node.attributes)) {
      if (/^(class|style|tabindex|role|id|aria-|data-|on|href|xlink)/i.test(attr.name)) node.removeAttribute(attr.name);
    }
  }
  return new Blob([new XMLSerializer().serializeToString(out)], { type: 'image/svg+xml;charset=utf-8' });
}
