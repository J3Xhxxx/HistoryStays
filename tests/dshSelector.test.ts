import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Context } from '@deepseek-ai/cordis';
import { Session, SessionId } from '@deepseek-ai/dsh-session';
import { dshFixture, appendDshTurn } from './dshFixture.js';
import { HistoryStaysDsh } from '../src/dsh/service.js';
import { HistoryStaysSelector, SelectorError } from '../src/dsh/selector.js';
import type { SelectorErrorCode } from '../src/dsh/selectorTypes.js';
import { digest } from '../src/core/contextBlock.js';

const hasCode = (code: SelectorErrorCode) => (error: unknown) => error instanceof SelectorError && error.code === code;
function fixture() {
  const session = dshFixture('source');
  let writes = 0;
  let failWrite = false;
  let barrier: Promise<void> = Promise.resolve();
  const ctx = {
    sessionQuery: {
      listSessions: async () => [{ header: session.header, live: false, persisted: true }],
      readSession: async () => ({ session: session.header, events: session.snapshotEvents(), inheritedEventCount: 0 }),
    },
    sessions: { prepare: (id: string, opts: { seed: never }) => Session.create(SessionId(id), opts.seed) },
    sessionPersistence: { create: async () => {
      writes++;
      await barrier;
      if (failWrite) throw new Error('Disk result uncertain');
      return { append: async () => {}, flush: async () => {}, close: async () => {} };
    } },
  } as unknown as Context;
  const service = new HistoryStaysDsh(ctx);
  return { session, service, writes: () => writes, fail: () => { failWrite = true; }, block: (value: Promise<void>) => { barrier = value; } };
}

test('selector lists official titles with ID fallback and exposes only visible text DTOs', async () => {
  const f = fixture();
  const controller = new HistoryStaysSelector(f.service, { readTitles: async ids => {
    assert.deepEqual(ids, ['source']);
    return new Map([['source', 'Parser design']]);
  } });
  const sessions = await controller.list();
  assert.deepEqual(sessions, [{ id: 'source', title: 'Parser design', createdAt: f.session.header.createdAt }]);
  assert.equal((await new HistoryStaysSelector(f.service).list())[0].title, 'Session source');
  assert.equal((await new HistoryStaysSelector(f.service, { readTitles: async () => { throw new Error('No title'); } }).list())[0].title, 'Session source');
  const preview = await controller.preview('peer-a', 'source');
  assert.equal(preview.blocks.length, 4);
  assert.deepEqual(Object.keys(preview.blocks[1].messages[1]), ['role', 'text']);
  assert(!JSON.stringify(preview).includes('assistantSource'));
  assert(!JSON.stringify(preview).includes('revision'));
  preview.blocks[1].messages[0].text = 'client changed display text';
  preview.blocks[1].issues.push('client error');
  assert.equal((await controller.preview('peer-a', 'source')).blocks[1].messages[0].text, 'Parser is recursive descent');
});

test('selector selection follows chronology and never changes source history', async () => {
  const f = fixture(); const controller = new HistoryStaysSelector(f.service);
  const before = digest(f.session.snapshotEvents());
  const preview = await controller.preview('peer-a', 'source');
  const result = await controller.create('peer-a', { previewId: preview.previewId,
    selectedIds: [preview.blocks[3].id, preview.blocks[1].id], requestId: 'request-1' });
  assert.deepEqual(result.selectedChronology, [1, 3]);
  assert.equal(result.sourceId, 'source');
  assert(result.targetId.startsWith('hsd_'));
  assert.equal(f.writes(), 1);
  assert.equal(digest(f.session.snapshotEvents()), before);
});

test('selector binds previews to the authenticated owner and expiry without consuming valid previews', async () => {
  const f = fixture(); let now = 100;
  const controller = new HistoryStaysSelector(f.service, { now: () => now, ttlMs: 100 });
  const preview = await controller.preview('peer-a', 'source');
  const input = { previewId: preview.previewId, selectedIds: [preview.blocks[0].id], requestId: 'request-1' };
  await assert.rejects(controller.create('peer-b', input), hasCode('PREVIEW_UNAVAILABLE'));
  now = preview.expiresAt;
  await assert.rejects(controller.create('peer-a', input), hasCode('PREVIEW_UNAVAILABLE'));
  assert.equal(f.writes(), 0);
  const fresh = await controller.preview('peer-a', 'source');
  await controller.create('peer-a', { ...input, previewId: fresh.previewId });
  assert.equal(f.writes(), 1);
});

test('selector rejects malformed, duplicate, foreign and unavailable choices before writing', async () => {
  const f = fixture(); f.session.append('turn/start', { turn: 5 });
  const controller = new HistoryStaysSelector(f.service);
  const p = await controller.preview('peer-a', 'source');
  const input = { previewId: p.previewId, requestId: 'r', selectedIds: [p.blocks[0].id] };
  for (const invalid of [null, [], {}, { ...input, selectedIds: [] }, { ...input, requestId: 12 },
    { ...input, selectedIds: [p.blocks[0].id, p.blocks[0].id] }, { ...input, selectedIds: ['foreign'] }]) {
    await assert.rejects(controller.create('peer-a', invalid), hasCode('INVALID_INPUT'));
  }
  await assert.rejects(controller.preview('peer-a', { id: 'source' }), hasCode('INVALID_INPUT'));
  await assert.rejects(controller.create('peer-a', { ...input, selectedIds: [p.blocks.at(-1)!.id] }), hasCode('UNAVAILABLE_BLOCKS'));
  assert.equal(f.writes(), 0);
  await controller.create('peer-a', input);
  assert.equal(f.writes(), 1);
});

test('selector detects source changes between preview and create and does not retry a consumed preview', async () => {
  const f = fixture(); const controller = new HistoryStaysSelector(f.service);
  const p = await controller.preview('peer-a', 'source');
  appendDshTurn(f.session, 'New source decision', 5);
  const input = { previewId: p.previewId, requestId: 'r', selectedIds: [p.blocks[0].id] };
  await assert.rejects(controller.create('peer-a', input), hasCode('STALE_SOURCE'));
  await assert.rejects(controller.create('peer-a', input), hasCode('STALE_SOURCE'));
  await assert.rejects(controller.create('peer-a', { ...input, requestId: 'another' }), hasCode('PREVIEW_USED'));
  assert.equal(f.writes(), 0);
});

test('selector coalesces concurrent identical requests, including reversed selection, into one write', async () => {
  const f = fixture(); let release!: () => void;
  f.block(new Promise<void>(resolve => { release = resolve; }));
  const controller = new HistoryStaysSelector(f.service);
  const p = await controller.preview('peer-a', 'source');
  const input = { previewId: p.previewId, requestId: 'r', selectedIds: [p.blocks[3].id, p.blocks[1].id] };
  const first = controller.create('peer-a', input);
  const second = controller.create('peer-a', { ...input, selectedIds: [...input.selectedIds].reverse() });
  assert.equal(first, second);
  await assert.rejects(controller.create('peer-a', { ...input, selectedIds: [p.blocks[0].id] }), hasCode('PREVIEW_USED'));
  input.selectedIds.length = 0;
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.targetId, b.targetId);
  assert.deepEqual(a.selectedChronology, [1, 3]);
  assert.equal(f.writes(), 1);
});

test('selector retains ambiguous write outcome with target identity and never retries injection', async () => {
  const f = fixture(); f.fail();
  const controller = new HistoryStaysSelector(f.service);
  const p = await controller.preview('peer-a', 'source');
  const input = { previewId: p.previewId, requestId: 'r', selectedIds: [p.blocks[1].id] };
  let failure: SelectorError | undefined;
  await controller.create('peer-a', input).catch(error => { failure = error; });
  assert(failure instanceof SelectorError);
  assert.equal(failure.code, 'WRITE_UNCONFIRMED');
  assert(failure.targetId?.startsWith('hsd_'));
  await assert.rejects(controller.create('peer-a', input), error => error === failure);
  await assert.rejects(controller.create('peer-a', { ...input, requestId: 'r2' }), hasCode('PREVIEW_USED'));
  assert.equal(f.writes(), 1);
});

test('selector bounds previews, preserves in-flight writes, and rejects work after disposal', async () => {
  const f = fixture(); const controller = new HistoryStaysSelector(f.service, { maxPreviews: 1 });
  const p = await controller.preview('peer-a', 'source');
  const q = await controller.preview('peer-a', 'source');
  await assert.rejects(controller.create('peer-a', { previewId: p.previewId, requestId: 'r', selectedIds: [p.blocks[0].id] }), hasCode('PREVIEW_UNAVAILABLE'));
  let release!: () => void;
  f.block(new Promise<void>(resolve => { release = resolve; }));
  const writing = controller.create('peer-a', { previewId: q.previewId, requestId: 'r', selectedIds: [q.blocks[0].id] });
  await assert.rejects(controller.preview('peer-a', 'source'), hasCode('TOO_MANY_PREVIEWS'));
  controller.dispose();
  await assert.rejects(controller.list(), hasCode('DISPOSED'));
  await assert.rejects(controller.preview('peer-a', 'source'), hasCode('DISPOSED'));
  await assert.rejects(controller.create('peer-a', {}), hasCode('DISPOSED'));
  await assert.rejects(controller.result('peer-a', {}), hasCode('DISPOSED'));
  release();
  assert((await writing).targetId.startsWith('hsd_'));
  assert.equal(f.writes(), 1);
});

test('result lookup returns the original in-flight and completed outcome without another branch', async () => {
  const f = fixture(); let release!: () => void;
  f.block(new Promise<void>(resolve => { release = resolve; }));
  const controller = new HistoryStaysSelector(f.service);
  const p = await controller.preview('peer-a', 'source');
  const request = { previewId: p.previewId, requestId: 'original-request' };
  const created = controller.create('peer-a', { ...request, selectedIds: [p.blocks[1].id] });
  assert.equal(controller.result('peer-a', request), created);
  release();
  const original = await created;
  assert.deepEqual(await controller.result('peer-a', request), original);
  assert.equal(f.writes(), 1);
});

test('result lookup never starts an unadmitted request and unknown is not proof of no creation', async () => {
  const f = fixture(); let now = 100;
  const controller = new HistoryStaysSelector(f.service, { now: () => now, ttlMs: 100 });
  const p = await controller.preview('peer-a', 'source');
  const request = { previewId: p.previewId, requestId: 'original-request' };
  await assert.rejects(controller.result('peer-a', request), error => hasCode('RESULT_UNKNOWN')(error)
    && /does not mean no session was created/.test((error as Error).message));
  assert.equal(f.writes(), 0);
  const original = await controller.create('peer-a', { ...request, selectedIds: [p.blocks[1].id] });
  for (const [owner, lookup] of [
    ['peer-b', request], ['peer-a', { ...request, requestId: 'other-request' }],
    ['peer-a', { ...request, previewId: 'missing-preview' }],
  ] as const) await assert.rejects(controller.result(owner, lookup), hasCode('RESULT_UNKNOWN'));
  assert.deepEqual(await controller.result('peer-a', request), original);
  now = p.expiresAt;
  await assert.rejects(controller.result('peer-a', request), hasCode('RESULT_UNKNOWN'));
  assert.equal(f.writes(), 1);
  for (const invalid of [null, [], {}, { ...request, requestId: 123 }]) {
    await assert.rejects(controller.result('peer-a', invalid), hasCode('INVALID_INPUT'));
  }
});

test('result lookup preserves an ambiguous target ID and cannot reinject after failure', async () => {
  const f = fixture(); f.fail();
  const controller = new HistoryStaysSelector(f.service);
  const p = await controller.preview('peer-a', 'source');
  const request = { previewId: p.previewId, requestId: 'original-request' };
  let original: unknown;
  await controller.create('peer-a', { ...request, selectedIds: [p.blocks[1].id] }).catch(error => { original = error; });
  assert(original instanceof SelectorError && original.targetId?.startsWith('hsd_'));
  await assert.rejects(controller.result('peer-a', request), error => error === original);
  assert.equal(f.writes(), 1);
});
