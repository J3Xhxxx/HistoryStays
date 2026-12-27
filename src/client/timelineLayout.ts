import type { SelectorBlock, TimelineEntry, TimelineLink } from '../dsh/selectorTypes.js';

export interface TimelineFamily { entries: TimelineEntry[]; updated: number; cycle: boolean }
export interface TimelineRow { entry: TimelineEntry; lane: number }
export interface Edge { from: number; to: number; link: TimelineLink; lane: number }
export interface RailMap { rows: TimelineRow[]; edges: Edge[]; lanes: number }
export const linkNames = { fork: '分支', selection: '选段', composition: '编排', side: '旁支', rewind: '回溯', subagent: '子代理' };
export function linkLabel(link: TimelineLink) {
  if (link.kind === 'fork' && link.indices.length) return '从 Q' + link.indices[0] + ' 分支';
  return linkNames[link.kind] + (link.indices.length ? ' · ' + link.indices.length + ' 轮' : '');
}
const byTime = (a: TimelineEntry, b: TimelineEntry) =>
  a.createdAt - b.createdAt || (a.id === b.id ? 0 : a.id < b.id ? -1 : 1);

/** Preserve chronological order while placing a parent before its children
 * even on equal timestamps. A corrupt cycle remains visible, never recursive. */
function chronological(entries: TimelineEntry[]): TimelineFamily {
  entries.sort(byTime);
  const updated = entries[entries.length - 1].createdAt;
  const index = new Map(entries.map((row, i) => [row.id, i]));
  if (entries.every((row, i) => row.links.every(l => (index.get(l.sourceId) ?? -1) < i))) {
    return { entries, updated, cycle: false };
  }
  const emitted = new Set<string>();
  const visiting = new Set<string>();
  const ordered: TimelineEntry[] = [];
  let cycle = false;
  // Iterative traversal keeps long chains off the browser call stack.
  for (const start of entries) {
    const stack = [{ row: start, done: false }];
    while (stack.length) {
      const { row, done } = stack.pop()!;
      if (emitted.has(row.id)) continue;
      if (done) { visiting.delete(row.id); emitted.add(row.id); ordered.push(row); continue; }
      if (visiting.has(row.id)) { cycle = true; continue; }
      visiting.add(row.id);
      stack.push({ row, done: true });
      for (let n = row.links.length - 1; n >= 0; n--) {
        const parent = index.get(row.links[n].sourceId);
        if (parent !== undefined) stack.push({ row: entries[parent], done: false });
      }
    }
  }
  return { entries: ordered, updated, cycle };
}

/** A multi-source composition joins the source families. Missing or filtered
 * parents never create synthetic sessions and never connect through text. */
export function families(entries: readonly TimelineEntry[]): TimelineFamily[] {
  const all = new Map(entries.map(entry => [entry.id, entry]));
  const children = new Map<string, string[]>();
  for (const child of entries) for (const { sourceId } of child.links) {
    if (!children.has(sourceId)) children.set(sourceId, []);
    children.get(sourceId)!.push(child.id);
  }
  const result: TimelineFamily[] = [];
  for (const { id } of entries) {
    if (!all.has(id)) continue;
    const group: TimelineEntry[] = [];
    const stack = [id];
    while (stack.length) {
      const current = stack.pop()!;
      const entry = all.get(current);
      if (!entry) continue;
      all.delete(current);
      group.push(entry);
      for (const link of entry.links) stack.push(link.sourceId);
      for (const child of children.get(current) ?? []) stack.push(child);
    }
    result.push(chronological(group));
  }
  return result.sort((a, b) => b.updated - a.updated || byTime(a.entries[0], b.entries[0]));
}

/** Route a private vertical rail for each pending child, recycling the lane
 * after it joins. The last child can continue down the existing rail. */
export function layout(entries: readonly TimelineEntry[]): RailMap {
  const index = new Map(entries.map((row, i) => [row.id, i]));
  const outgoing = new Map<number, Edge[]>(), incoming = new Map<number, Edge[]>();
  const edges: Edge[] = [];
  entries.forEach((target, to) => {
    for (const link of target.links) {
      const from = index.get(link.sourceId);
      if (from === undefined || from >= to) continue;
      const edge = { from, to, link, lane: 0 };
      edges.push(edge);
      if (!outgoing.has(from)) outgoing.set(from, []);
      if (!incoming.has(to)) incoming.set(to, []);
      outgoing.get(from)!.push(edge);
      incoming.get(to)!.push(edge);
    }
  });
  const used = new Set<number>();
  let lanes = 1;
  const reserve = () => {
    let n = 0;
    while (used.has(n)) n++;
    used.add(n);
    lanes = Math.max(lanes, n + 1);
    return n;
  };
  const rows = entries.map((entry, i) => {
    const heads = incoming.get(i) ?? [];
    const lane = heads.length ? Math.min(...heads.map(h => h.lane)) : reserve();
    for (const head of heads) if (head.lane !== lane) used.delete(head.lane);
    const tails = outgoing.get(i) ?? [];
    if (!tails.length) used.delete(lane);
    for (const [j, tail] of tails.entries()) tail.lane = j === tails.length - 1 ? lane : reserve();
    return { entry, lane };
  });
  return { rows, edges, lanes };
}

export const rowHeight = 80;
export const center = (row: number) => row * rowHeight + rowHeight / 2;
export const laneX = (lane: number, lanes: number) => 15 + Math.min(23, 87 / Math.max(1, lanes - 1)) * lane;
export function edgePath(edge: Edge, map: RailMap) {
  const x0 = laneX(map.rows[edge.from].lane, map.lanes), y0 = center(edge.from);
  const x1 = laneX(map.rows[edge.to].lane, map.lanes), y1 = center(edge.to);
  const rail = laneX(edge.lane, map.lanes);
  return 'M' + x0 + ' ' + y0 + ' C' + x0 + ' ' + (y0 + 22) + ' ' + rail + ' ' + (y0 + 14) + ' ' + rail + ' ' + (y0 + 36)
    + ' V' + (y1 - 36) + ' C' + rail + ' ' + (y1 - 14) + ' ' + x1 + ' ' + (y1 - 22) + ' ' + x1 + ' ' + y1;
}

/** Keep children attached to their exact cut, not to an equal-looking turn. */
export function childrenAt(entries: readonly TimelineEntry[], sourceId: string) {
  const result = new Map<number, TimelineEntry[]>();
  for (const entry of entries) for (const link of entry.links) {
    if (link.sourceId !== sourceId || link.kind !== 'fork' || link.indices.length !== 1) continue;
    const at = link.indices[0];
    if (!result.has(at)) result.set(at, []);
    result.get(at)!.push(entry);
  }
  return result;
}

export function matchesTurn(block: SelectorBlock, search: string) {
  const query = search.trim().toLocaleLowerCase();
  return !query || query === 'q' + block.chronology || block.userText.toLocaleLowerCase().includes(query)
    || block.assistantText.toLocaleLowerCase().includes(query);
}
