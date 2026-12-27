import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TimelineEntry, TimelineLink } from '../src/dsh/selectorTypes.js';
import { branchGraph, cardHeight, cardWidth, graphTitle } from '../src/client/branchGraph.js';
import { childrenAt, edgePath, families, layout, linkLabel } from '../src/client/timelineLayout.js';
import { SourceNavigation } from '../src/client/navigation.js';
import { selectorApi, UiError } from '../src/client/api.js';

const row = (id: string, createdAt: number, ...links: TimelineLink[]): TimelineEntry => ({ id, title: '标题 ' + id, createdAt, links });
const fork = (sourceId: string, index = 3): TimelineLink => ({ sourceId, kind: 'fork', indices: [index] });
const compose = (sourceId: string): TimelineLink => ({ sourceId, kind: 'composition', indices: [4, 0, 4] });
const fixture = [
  row('C', 40, compose('B'), compose('X')), row('A', 10), row('X', 5), row('unrelated', 32),
  row('B', 20, fork('A', 0)), row('sibling', 30, fork('A', 0)), row('child', 33, fork('sibling')),
];
test('family graph connects interleaved multi-source history with independent siblings at the same turn', () => {
  const groups = families(fixture);
  assert.deepEqual(groups.map(f => f.entries.map(e => e.id)), [['X', 'A', 'B', 'sibling', 'child', 'C'], ['unrelated']]);
  assert.equal(groups[0].cycle, false);
  const atZero = childrenAt(fixture, 'A').get(0);
  assert.deepEqual(atZero?.map(s => s.id), ['B', 'sibling']);
  assert.deepEqual(childrenAt(fixture, 'B').size, 0);
  assert.equal(linkLabel(fork('A', 0)), '从 Q0 分支');
  const map = layout(groups[0].entries);
  assert.equal(map.edges.length, 5);
  assert.equal(map.rows.length, 6);
  for (const edge of map.edges) {
    assert(edge.from < edge.to && edge.lane < map.lanes);
    assert(!/NaN|Infinity/.test(edgePath(edge, map)));
    for (const other of map.edges) if (other !== edge && edge.from < other.to && other.from < edge.to) {
      assert.notEqual(edge.lane, other.lane, 'overlapping connections need separate lanes');
    }
  }
  const graph = branchGraph(groups[0]);
  assert.equal(graph.lines.length, 5);
  assert(!graph.missing);
  const slots = new Set<string>();
  for (const node of graph.nodes) {
    const key = node.x + '/' + node.y;
    assert(!slots.has(key)); slots.add(key);
    assert(node.x >= 0 && node.y >= 0 && node.x + cardWidth <= graph.width && node.y + cardHeight <= graph.height);
  }
  for (const line of graph.lines) {
    assert(line.from.x + cardWidth < line.to.x);
    assert(!/NaN|Infinity/.test(line.path));
    if (line.link.kind === 'composition') assert.deepEqual(line.link.indices, [4, 0, 4]);
  }
});
test('skewed clocks, missing parents and cycles cannot invent a link or break traversal', () => {
  const [skew] = families([row('A', 5), row('B', 2, fork('A')), row('C', 1, fork('B'))]);
  assert.deepEqual(skew.entries.map(e => e.id), ['A', 'B', 'C']);
  assert(!skew.cycle);
  const [unknown] = families([row('f', 1, fork('hidden'))]);
  assert.equal(branchGraph(unknown).missing, 1);
  assert.equal(layout(unknown.entries).edges.length, 0);
  const [broken] = families([row('a', 0, fork('b')), row('b', 0, fork('a'))]);
  assert(broken.cycle);
  assert.equal(broken.entries.length, 2);
  assert.equal(branchGraph(broken).missing, 1);
  const chain = Array.from({ length: 12000 }, (_, i) => row(String(i), 12000 - i, ...(i ? [fork(String(i - 1))] : [])));
  assert.equal(families(chain)[0].entries.at(-1)?.id, '11999');
  assert.deepEqual(families([]), []);
});

test('export labels hide automatic ID fallbacks and preserve whole Unicode code points', () => {
  const id = 'hsf_123456789abcefg';
  assert.equal(graphTitle({ ...row(id, 1), title: 'Session ' + id.slice(0, 16) }), '未命名会话');
  assert.equal(graphTitle({ ...row(id, 1), title: '标题\u202e🎧' }), '标题 🎧');
  assert.match(graphTitle({ ...row(id, 1), title: '🎧'.repeat(32) }), /^🎧+…$/u);
});

test('sidebar requests keep their mode, Q0 and latest-wins semantics before either panel mounts', () => {
  const navigation = new SourceNavigation();
  let seen = 0;
  const unsubscribe = navigation.subscribe(() => { seen++; });
  navigation.select('source', 'timeline');
  const old = navigation.snapshot()!;
  navigation.select('other', 'compose', 0);
  assert.equal(navigation.consume(old), false);
  assert.deepEqual(navigation.snapshot(), { mode: 'compose', chronology: 0, id: 'other' });
  assert.equal(navigation.consume(navigation.snapshot()!), true);
  assert.equal(navigation.snapshot(), undefined);
  unsubscribe(); navigation.select('after');
  assert.equal(seen, 3);
});

test('browser validates timeline relationships and fork receipts before allowing navigation', async () => {
  let reply: unknown = fixture;
  const api = selectorApi(async () => ({ ok: true, value: { ok: true, value: reply } }), async () => {});
  assert.equal((await api.timeline()).length, fixture.length);
  const protocol = (e: unknown) => e instanceof UiError && e.code === 'protocol';
  for (const invalid of [[row('a', 0, fork('a'))], [row('a', 1, fork('b', -1))], [row('a', 0), row('a', 1)],
    [row('a', Number.MAX_SAFE_INTEGER)], [row('a', 0, fork('b'), fork('b'))], [null], {}]) {
    reply = invalid; await assert.rejects(api.timeline(), protocol);
  }
  const receipt = { targetId: 'hsf_branch', sourceId: 'A', selectedChronology: [0, 1] };
  const request = { previewId: 'P', blockId: 'B', title: '测试分支', requestId: 'R' };
  reply = receipt; assert.deepEqual(await api.fork(request), receipt);
  reply = { ...receipt, selectedChronology: [1] }; await assert.rejects(api.fork(request), protocol);
  reply = { ...receipt, targetId: 'hsd_test' }; await assert.rejects(api.fork(request), protocol);
});
