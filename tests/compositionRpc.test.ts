import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import { Session, SessionId, type SessionHeader, type SessionEvent } from '@deepseek-ai/dsh-session';
import { selectorApi, UiError } from '../src/client/api.js';
import { HistoryStaysSelectorRpc } from '../src/dsh/selectorRpc.js';
import { HistoryStaysDsh } from '../src/dsh/service.js';
import { HistoryStaysSelector, SelectorError } from '../src/dsh/selector.js';
import { type ComposeInput, type SelectorPreview } from '../src/dsh/selectorTypes.js';
import { dshFixture, appendDshTurn } from './dshFixture.js';
import { digest } from '../src/core/contextBlock.js';
import { reconstructDsh } from '../src/dsh/history.js';

const sig = () => new AbortController().signal;
const ref = (p: SelectorPreview, i: number) => ({ previewId: p.previewId, blockId: p.blocks[i].id });
const code = (value: string) => (e: unknown) => (e instanceof SelectorError || e instanceof UiError) && e.code === value;
async function fixture() {
  const sources = [dshFixture('a', ['alpha', 'beta', 'gamma'], '/project-a'), dshFixture('b', ['apple', 'berry', 'cherry'], '/project-b')];
  const records = new Map<string, Session>(sources.map(s => [s.id, s]));
  const calls = { reads: 0, writes: 0, closes: 0, fail: false, lose: false, endpoints: [] as string[] };
  const ctx = new Context();
  ctx.provide('connection', { operator: { id: 'test-operator' } });
  ctx.provide('sessions', { prepare: (id: SessionId, options: { seed: SessionEvent[]; meta: { cwd: string } }) =>
    Session.create(id, options.seed, { ...sources[0].header, ...options.meta, id }) });
  ctx.provide('sessionQuery', {
    readSession: async (id: string) => {
      calls.reads++;
      const s = records.get(id);
      if (!s) throw new Error('Missing source');
      return structuredClone({ session: s.header, events: s.snapshotEvents(), inheritedEventCount: 0 });
    },
  });
  ctx.provide('sessionPersistence', {
    create: async (header: SessionHeader) => {
      calls.writes++;
      return { append: async (events: SessionEvent[]) => { records.set(header.id, Session.create(header.id, events, header)); },
        flush: async () => { if (calls.fail) throw new Error('Private storage trace'); }, close: async () => { calls.closes++; } };
    },
  });
  const fiber = await ctx.plugin(HistoryStaysSelectorRpc);
  const rpc = ctx.historyStaysSelector;
  const api = selectorApi(async (channel, endpoint, payload) => {
    assert.equal(channel, '/api');
    calls.endpoints.push(endpoint);
    const request = (payload as { args: { request: unknown } }).args.request;
    const method = endpoint.slice('historystays/'.length) as 'preview' | 'compose' | 'result' | 'create';
    const value = await rpc[method](request, sig());
    if (method === 'compose' && calls.lose) throw new Error('Lost reply');
    return { ok: true, value };
  }, async () => {});
  const [a, b] = await Promise.all(['a', 'b'].map(id => api.preview(id)));
  const request: ComposeInput = { requestId: 'order-1', workspacePreviewId: b.previewId, title: 'Test layout',
    items: [ref(a, 2), ref(b, 2), ref(a, 0), { ...ref(b, 2), ranges: [
      { messageIndex: 0, start: 1, end: 4 }, { messageIndex: 1, start: 0, end: 5 },
    ] }] };
  return { ctx, rpc, fiber, api, a, b, request, calls, sources, records };
}

test('browser → RPC → real Harness session preserves sequence, workspace, excerpts and immutable sources', async t => {
  const f = await fixture(); t.after(() => f.fiber.dispose());
  const before = f.sources.map(s => digest(s.snapshotEvents()));
  const result = await f.api.compose(f.request);
  assert.deepEqual(result.orderedSourceIds, ['a', 'b', 'a', 'b']);
  assert.deepEqual(result.selectedChronology, [2, 2, 0, 2]);
  const target = f.records.get(result.targetId)!;
  assert.equal(target.header.cwd, '/project-b');
  assert.equal(f.calls.reads, 4, 'one preview and one final read per distinct source');
  assert.deepEqual(reconstructDsh({ session: target.header, events: target.snapshotEvents() }).map(b => b.userText), ['gamma', 'cherry', 'alpha', 'her']);
  assert.deepEqual(f.sources.map(s => digest(s.snapshotEvents())), before);
  const p = await f.api.preview(target.id);
  assert.equal(p.blocks[3].excerpted, true);
  assert.equal(p.blocks[1].originThreadId, 'b');
  assert.deepEqual(p.blocks[1].via, { sourceId: 'b', chronology: 2 });
  assert(!JSON.stringify(p).includes('assistantSource'));
});

test('ordered admission snapshots mutable input, coalesces exact requests and rejects altered order, title or ranges', async t => {
  const f = await fixture(); t.after(() => f.fiber.dispose());
  const input = structuredClone(f.request);
  const first = f.api.compose(input);
  input.items.reverse(); input.items[0].ranges![0].start = 0;
  const second = f.api.compose(f.request);
  const [one, two] = await Promise.all([first, second]);
  assert.deepEqual(one, two);
  assert.deepEqual(one.selectedChronology, [2, 2, 0, 2]);
  for (const changed of [
    { ...f.request, items: [...f.request.items].reverse() },
    { ...f.request, workspacePreviewId: f.a.previewId }, { ...f.request, title: 'new' },
    { ...f.request, items: f.request.items.slice(0, 2) }, { ...f.request, requestId: 'other' },
  ]) await assert.rejects(f.api.compose(changed), code('PREVIEW_USED'));
  await assert.rejects(f.api.create({ previewId: f.a.previewId, selectedIds: [f.a.blocks[1].id], requestId: 'other' }), code('PREVIEW_USED'));
  assert.equal(f.calls.writes, 1);
});

test('stale or missing second source stops all writes and fresh previews can be used', async t => {
  const f = await fixture(); t.after(() => f.fiber.dispose());
  appendDshTurn(f.sources[1], 'Updated after user selected', 4);
  await assert.rejects(f.api.compose(f.request), code('STALE_SOURCE'));
  assert.equal(f.calls.writes, 0);
  const a = await f.api.preview('a'); const b = await f.api.preview('b');
  f.records.delete('b'); // Detach a test double, never a stored Harness session.
  await assert.rejects(f.api.compose({ ...f.request, items: [ref(a, 0), ref(b, 0)], workspacePreviewId: b.previewId }), code('CREATE_FAILED'));
  assert.equal(f.calls.writes, 0);
});

test('controller rejects foreign, mixed-revision and expired previews and untrusted text before writes', async t => {
  const f = await fixture(); t.after(() => f.fiber.dispose());
  let now = 0;
  const controller = new HistoryStaysSelector(new HistoryStaysDsh(f.ctx), { now: () => now, ttlMs: 50 });
  const a = await controller.preview('owner', 'a');
  const again = await controller.preview('owner', 'a');
  const foreign = await controller.preview('peer', 'b');
  const request = { ...f.request, workspacePreviewId: a.previewId, items: [ref(a, 1)] };
  await assert.rejects(controller.compose('owner', { ...request, items: [ref(a, 1), ref(foreign, 1)] }), code('PREVIEW_UNAVAILABLE'));
  await assert.rejects(controller.compose('owner', { ...request, items: [ref(a, 1), ref(again, 2)] }), code('STALE_SOURCE'));
  for (const invalid of [null, [], { ...request, items: [] }, { ...request, owner: 'peer' },
    { ...request, items: [{ ...ref(a, 1), messages: [] }] }, { ...request, items: [{ ...ref(a, 1), ranges: [{ messageIndex: 0, start: 0, end: 1, text: 'forged' }] }] },
    { ...request, items: [{ previewId: a.previewId, blockId: foreign.blocks[0].id }] },
    { ...request, workspacePreviewId: again.previewId }]) {
    await assert.rejects(controller.compose('owner', invalid), code('INVALID_INPUT'));
  }
  now = a.expiresAt;
  await assert.rejects(controller.compose('owner', request), code('PREVIEW_UNAVAILABLE'));
  assert.equal(f.calls.writes, 0);
});

test('lost ordered reply and unknown persistence results can only be looked up, never replayed', async t => {
  const f = await fixture(); t.after(() => f.fiber.dispose());
  f.calls.lose = true;
  await assert.rejects(f.api.compose(f.request), /Lost reply/);
  const result = await f.api.result({ previewId: f.b.previewId, requestId: f.request.requestId });
  assert(f.records.has(result.targetId));
  assert.equal(f.calls.writes, 1);
  assert.deepEqual(f.calls.endpoints.slice(-2), ['historystays/compose', 'historystays/result']);
  f.calls.lose = false; f.calls.fail = true;
  const a = await f.api.preview('a');
  const request = { ...f.request, items: [ref(a, 1)], workspacePreviewId: a.previewId, requestId: 'write-unknown' };
  const outcome = await f.api.compose(request).catch((e: UiError) => e);
  assert(outcome instanceof UiError && outcome.code === 'WRITE_UNCONFIRMED' && outcome.targetId);
  await assert.rejects(f.api.result({ previewId: a.previewId, requestId: request.requestId }),
    (e: unknown) => e instanceof UiError && e.targetId === outcome.targetId && !e.message.includes('Private'));
  assert.equal(f.calls.writes, 2);
  assert.equal(f.calls.closes, 2);
  await assert.rejects(f.api.compose(request), code('WRITE_UNCONFIRMED'));
  assert.equal(f.calls.writes, 2, 'Later delivery of the same request cannot retry the failed flush');
});

test('browser refuses stale plugin shapes and malformed receipts without retrying writes', async t => {
  const f = await fixture(); t.after(() => f.fiber.dispose());
  let reply: unknown; let count = 0;
  const browser = selectorApi(async () => { count++; return { ok: true, value: { ok: true, value: reply } }; }, async () => {});
  reply = [{ title: 'No ID' }];
  await assert.rejects(browser.list(), code('protocol'));
  for (const preview of [
    { ...f.a, workspace: undefined }, { ...f.a, sourceId: f.b.sourceId },
    { ...f.a, blocks: [{ ...f.a.blocks[0], fingerprint: undefined }] },
    { ...f.a, blocks: [{ ...f.a.blocks[0], assistantText: 'mismatched text' }] },
    { ...f.a, blocks: [{ ...f.a.blocks[0], messages: [] }] },
  ]) {
    reply = preview;
    await assert.rejects(browser.preview('a'), code('protocol'));
  }
  count = 0;
  reply = { targetId: 'hsd_bad', sourceId: 'a', selectedChronology: [2] };
  await assert.rejects(browser.compose(f.request), code('protocol'));
  assert.equal(count, 1);
  assert.equal(f.calls.writes, 0);
});
