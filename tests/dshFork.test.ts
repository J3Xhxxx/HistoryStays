import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Context } from '@deepseek-ai/cordis';
import { SessionId, type SessionHeader } from '@deepseek-ai/dsh-session';
import { Session } from '@deepseek-ai/dsh-session-store';
import type { SessionDataCreateOptions } from '@deepseek-ai/dsh-session-data';
import { appendDshTurn, dshFixture, fixtureData, fixtureSession } from './dshFixture.js';
import { HistoryStaysDsh } from '../src/dsh/service.js';
import { HistoryStaysSelector, SelectorError } from '../src/dsh/selector.js';
import { FORK_EVENT } from '../src/dsh/fork.js';
import { inspectHistory, LINEAGE_EVENT, LEGACY_LINEAGE_EVENT } from '../src/dsh/history.js';
import { compileComposition } from '../src/dsh/compiler.js';
import { ancestry, timeline } from '../src/dsh/timeline.js';

const code = (name: string) => (e: unknown) => e instanceof SelectorError && e.code === name;
const snapshot = (s: Session) => ({ session: s.header, inheritedEventCount: s.inheritedEventCount, events: s.snapshotEvents() });
function setup(source = dshFixture('source')) {
  const records = new Map<string, Session>([[source.id, source]]);
  const stats = { observed: 0, released: 0, writes: 0, fail: false, closed: 0 };
  const ctx = {
    sessionQuery: {
      async readSession(id: string) { return snapshot(records.get(id)!); },
      async observeSession(id: string) {
        const session = records.get(id);
        if (!session) throw new Error('Source missing');
        stats.observed++;
        return { header: session.header, data: session.readonlyView(), cursor: session.seq - 1,
          inheritedEventCount: session.inheritedEventCount, [Symbol.dispose]: () => { stats.released++; } };
      },
    },
    sessionData: {
      async create(header: SessionHeader, options: SessionDataCreateOptions) {
        stats.writes++;
        assert.equal(header.isSeeded, true);
        assert.equal(options.parentSource?.endSeq, options.inheritedEventCount);
        const data = await fixtureData.create(header, options);
        records.set(header.id, Session.fromData(data, { mode: 'create' }));
        return { flush: async () => { if (stats.fail) throw new Error('write not confirmed'); },
          close: async () => { stats.closed++; await data.close(); } };
      },
    },
  } as unknown as Context;
  const service = new HistoryStaysDsh(ctx);
  const selector = new HistoryStaysSelector(service);
  async function request(q: number, id: string = source.id) {
    const p = await selector.preview('local', id);
    return { previewId: p.previewId, blockId: p.blocks[q].id, title: 'First branch', requestId: 'one' };
  }
  return { service, selector, ctx, source, records, stats, request };
}

test('exact fork commits only a completed prefix with title, unmodified parent, nested origin and one write per click', async () => {
  const f = setup();
  const before = structuredClone(snapshot(f.source));
  const input = await f.request(1);
  await assert.rejects(f.selector.fork('other', input), code('PREVIEW_UNAVAILABLE'));
  const [b, duplicate] = await Promise.all([f.selector.fork('local', input), f.selector.fork('local', input)]);
  assert.deepEqual(duplicate, b);
  assert.equal(f.stats.writes, 1);
  assert.deepEqual(b.selectedChronology, [0, 1]);
  const child = f.records.get(b.targetId)!;
  assert(!JSON.stringify(child.snapshotEvents()).includes('Discarded secret'));
  assert.deepEqual(child.snapshotEvents().slice(0, child.inheritedEventCount), before.events.slice(0, child.inheritedEventCount));
  assert.deepEqual(snapshot(f.source), before);
  assert.equal(child.deriveMessages().length, 4);
  appendDshTurn(child, 'Child fact', 3);
  const c = await f.selector.fork('local', await f.request(2, b.targetId));
  const view = await f.service.read(c.targetId);
  assert.deepEqual(view.blocks.map(x => [x.originThreadId, x.originIndex]), [['source', 0], ['source', 1], [b.targetId, 0]]);
  assert(view.blocks.every(x => x.provenance === 'inherited' && x.via?.sourceId === b.targetId));
  assert.deepEqual((await ancestry(f.ctx, view.source.session, new AbortController().signal)).links,
    [{ sourceId: b.targetId, kind: 'fork', indices: [2] }]);
  assert.equal(f.stats.observed, f.stats.released);
  assert.equal(f.stats.closed, 2);
});

test('a fork inside a composition retains clipped and repeated occurrence identities for later composition', async () => {
  const original = dshFixture('original');
  const block = inspectHistory(snapshot(original)).blocks[1];
  const piece = { block, ranges: [{ messageIndex: 0, start: 0, end: 6 }, { messageIndex: 1, start: 0, end: 6 }] };
  const { seed } = compileComposition([piece, piece, { block }], 'hsd_mix', 'original');
  const f = setup(fixtureSession(SessionId('hsd_mix'), seed));
  const result = await f.selector.fork('local', await f.request(1));
  const { blocks, source } = await f.service.read(result.targetId);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].userText, 'Parser');
  assert.equal(blocks[0].originThreadId, 'original');
  assert.notEqual(blocks[0].id, blocks[1].id);
  const again = compileComposition(blocks.map(block => ({ block })), 'hsd_again', result.targetId);
  assert(again.lineage.selectedBlocks.every(b => b.excerpted && b.originIndex === 1));
  const child = f.records.get(result.targetId)!;
  appendDshTurn(child, 'A new question replaces no prior turn', 3);
  const next = await f.selector.fork('local', await f.request(2, result.targetId));
  const nested = await f.service.read(next.targetId);
  assert.deepEqual(nested.blocks.map(b => b.originThreadId), ['original', 'original', child.id]);
  assert.deepEqual(nested.blocks.map(b => b.originIndex), [1, 1, 0]);
  assert.equal(nested.blocks[2].userText, 'A new question replaces no prior turn');
  const damaged = structuredClone(source);
  const marker = damaged.events.find(e => e.type === FORK_EVENT)!;
  if (marker.type === FORK_EVENT) marker.data.origins[0].originIndex = 12;
  assert.throws(() => inspectHistory(damaged), /checksum/);
  const migrated = structuredClone(snapshot(f.source));
  assert.equal(migrated.events[0].type, 'plugin:historystays/lineage');
  assert.equal(migrated.events[0].type, LINEAGE_EVENT);
  assert.throws(() => inspectHistory({ ...source, events: source.events.filter(e => e.type !== FORK_EVENT) }), /fork record/);
});

test('invalid, expired or stale fork plans never acquire a writer', async () => {
  const f = setup();
  const request = await f.request(1);
  for (const title of ['', 'line\nbreak', '字'.repeat(81)]) {
    await assert.rejects(f.selector.fork('local', { ...request, title }), code('INVALID_INPUT'));
  }
  await assert.rejects(f.selector.fork('local', { ...request, sourceId: 'another' }), code('INVALID_INPUT'));
  await assert.rejects(f.selector.fork('local', { ...request, blockId: 'forged' }), code('UNAVAILABLE_BLOCKS'));
  await assert.rejects(f.selector.fork('local', { ...request, previewId: 'expired' }), code('PREVIEW_UNAVAILABLE'));
  f.source.append('turn/start', { turn: 5 });
  await assert.rejects(f.selector.fork('local', request), code('STALE_SOURCE'));
  await assert.rejects(f.selector.fork('local', await f.request(4)), code('UNAVAILABLE_BLOCKS'));
  assert.equal(f.stats.writes, 0);
  assert.equal(f.stats.observed, f.stats.released);
});

test('a failed turn before a completed cut remains in the native prefix but cannot itself be a fork point', async () => {
  const source = dshFixture('thread', ['first']);
  source.append('turn/start', { turn: 2 });
  source.append('turn/end', { turn: 2, reason: { kind: 'interrupted' } });
  appendDshTurn(source, 'third', 3);
  const f = setup(source);
  await assert.rejects(f.selector.fork('local', await f.request(1)), code('UNAVAILABLE_BLOCKS'));
  const result = await f.selector.fork('local', await f.request(2));
  const { blocks } = await f.service.read(result.targetId);
  assert.equal(blocks.length, 3);
  assert(blocks[1].issues.includes('Turn is interrupted'));
  assert.equal(blocks[2].userText, 'third');
  assert.equal(blocks[2].originIndex, 2);
});

test('v0.0.5 unprefixed log-only marker works in the graph, inspector and nested forks', async () => {
  const block = inspectHistory(snapshot(dshFixture('old'))).blocks[2];
  const { seed } = compileComposition([{ block }], 'hsd_legacy', 'old');
  if (seed[0].type !== LINEAGE_EVENT) throw new Error('expected the lineage marker');
  const marker = seed[0];
  seed[0] = { ...marker, type: LEGACY_LINEAGE_EVENT };
  const f = setup(fixtureSession(SessionId('hsd_legacy'), seed));
  assert.deepEqual((await ancestry(f.ctx, f.source.header, new AbortController().signal)).links,
    [{ sourceId: 'old', indices: [2], kind: 'composition' }]);
  const target = await f.selector.fork('local', await f.request(0));
  assert.equal((await f.service.read(target.targetId)).blocks[0].originThreadId, 'old');
  assert.throws(() => inspectHistory({ ...snapshot(f.source), events: [...seed, marker] }), /Multiple/);
});

test('unconfirmed fork retains its target and cannot be replayed via another request or result lookup', async () => {
  const f = setup();
  f.stats.fail = true;
  const request = await f.request(2);
  let target: string | undefined;
  await f.selector.fork('local', request).catch(e => {
    assert(code('WRITE_UNCONFIRMED')(e)); target = e.targetId;
  });
  assert(target && f.records.has(target));
  await assert.rejects(f.selector.result('local', request), (e: unknown) => e instanceof SelectorError && e.targetId === target);
  await assert.rejects(f.selector.fork('local', { ...request, requestId: 'new' }), code('PREVIEW_USED'));
  assert.equal(f.stats.writes, 1);
  assert.equal(f.stats.closed, 1);
  assert.equal(f.stats.observed, f.stats.released);
});

test('timeline preserves missing and handoff parents without guessing, hides text and survives a damaged record', async () => {
  const f = setup();
  const header = f.source.header;
  const headers: SessionHeader[] = [header, { ...header, id: SessionId('hsd_missing') },
    { ...header, id: SessionId('no-parent'), isSeeded: true },
    { ...header, id: SessionId('child'), parentSession: header.id, origin: 'side' }];
  const sessions = headers.map(h => ({ id: h.id, title: h.id, createdAt: h.createdAt }));
  const abort = new AbortController();
  const result = await timeline(f.ctx, sessions, headers, abort.signal);
  assert.deepEqual(result.map(r => r.status), [undefined, 'unavailable', 'unknown-parent', undefined]);
  assert.equal(result[3].links[0].kind, 'side');
  assert(!JSON.stringify(result).includes('Parser'));
  abort.abort();
  await assert.rejects(timeline(f.ctx, sessions, headers, abort.signal), /abort/i);
});
