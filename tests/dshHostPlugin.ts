/** Loaded only by the local test runner, never by the shipped plugin bundle. */
import type { Context } from '@deepseek-ai/cordis';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionId } from '@deepseek-ai/dsh-session';
import { createUserMessage, ReasoningEffortId, type RequestMessage } from '@deepseek-ai/dsh-llm';
import '@deepseek-ai/dsh-agent';
import '@deepseek-ai/dsh-tools';
import { HistoryStaysDsh } from '../src/dsh/service.js';
import { LINEAGE_EVENT } from '../src/dsh/history.js';
import type { SelectorRpcResult } from '../src/dsh/selectorRpc.js';
import { digest } from '../src/core/contextBlock.js';
import { appendDshTurn, dshFixture } from './dshFixture.js';
import { buildRequest, indexView, makeCard, pieceOf, resolveBoard } from '../src/client/board.js';

export const name = 'historystays-test';
export const inject = ['sessions', 'sessionQuery', 'sessionPersistence', 'agents', 'commands', 'llm', 'tools', 'historyStaysSelector'];
interface Config { phase: 'setup' | 'resume' | 'verify'; statePath: string; reportPath: string; acceptance: boolean }
interface State { a: string; b: string; c?: string; other: string; otherHash: string; aHash: string; bHash?: string; cMessagesHash?: string; canary: string; clipCanary: string; cHash?: string; fork?: string; child?: string; short?: string; forkHash?: string; }
const conversation = (messages: readonly RequestMessage[]) => messages.flatMap(m =>
  m.role === 'assistant' || (m.role === 'user' && m.source?.kind === 'user')
    ? [{ role: m.role, text: m.content.flatMap(c => c.type === 'text' ? [c.text] : []).join('\n') }] : []);
const channel = 'Build channel is cobalt.';
const label = 'Artifact label is KESTREL.';
const format = 'Release format is tarball.';
const testTitle = 'HistoryStays · Composer verification';
function selectorValue<T>(result: SelectorRpcResult<T>): T {
  if (!result.ok) throw new Error(`Selector ${result.error.code}: ${result.error.message}`);
  return result.value;
}
export function apply(ctx: Context, config: Config) {
  console.log(`HISTORYSTAYS: ${config.phase} services ready; providers: ${ctx.llm.listProviders().map(p => p.id).join(', ') || '(none)'}`);
  // All calls (including incidental plugin calls) must use the explicit inexpensive route.
  const provider = process.env.HISTORYSTAYS_DSH_TEST_PROVIDER || (ctx.llm.listProviders().some(p => p.id === 'deepseek-official') ? 'deepseek-official' : 'deepseek');
  const model = process.env.HISTORYSTAYS_DSH_TEST_MODEL || 'deepseek-flash';
  const calls: { model: string; messages: RequestMessage[] }[] = [];
  let verifyRequest: ((messages: readonly RequestMessage[]) => void) | undefined;
  ctx.on('llm/stream', async function* (options, next) {
    const budget = { setup: 0, resume: 5, verify: 1 }[config.phase];
    if (!config.acceptance || calls.length >= budget || /astra|reasoner|(?:^|-)pro(?:-|$)/i.test(model)
      || options.provider !== provider || options.model !== model || options.reasoningEffort !== 'off') {
      throw new Error(`HistoryStays test rejected model route ${options.provider}/${options.model}, reasoning=${options.reasoningEffort}`);
    }
    verifyRequest?.(options.messages);
    calls.push({ model: options.model, messages: structuredClone(options.messages) });
    yield* next();
  });
  const service = new HistoryStaysDsh(ctx);
  async function branch(sourceId: string, index: number, title: string) {
    const rpc = ctx.historyStaysSelector;
    const signal = new AbortController().signal;
    const preview = selectorValue(await rpc.preview({ sourceId }, signal));
    const request = { blockId: preview.blocks[index].id, previewId: preview.previewId, requestId: randomUUID(), title };
    const result = selectorValue(await rpc.fork(request, signal));
    assert.deepEqual(selectorValue(await rpc.fork(request, signal)), result, 'Repeated fork must reuse its receipt');
    assert.deepEqual(selectorValue(await rpc.result({ previewId: request.previewId, requestId: request.requestId }, signal)), result);
    assert.deepEqual(result.selectedChronology, Array.from({ length: index + 1 }, (_, i) => i));
    const fork = await service.read(result.targetId);
    assert.equal(fork.source.session.isSeeded, true);
    assert.equal(fork.fork?.sourceId, sourceId);
    assert.equal(fork.fork?.sourceIndex, index);
    assert.equal(fork.blocks.length, index + 1);
    assert.equal((await ctx.sessionQuery.readTitle(SessionId(result.targetId)))?.title, title);
    assert.deepEqual(fork.blocks.map(b => [b.userText, b.assistantText]), preview.blocks.slice(0, index + 1).map(b => [b.userText, b.assistantText]));
    return result.targetId;
  }
  const agentOptions = { provider, model, reasoningEffort: ReasoningEffortId('off'), maxTokens: 300 };
  const setup = (agentCtx: Context) => { agentCtx.tools.restrict({ allow: [] }); };
  const resume = (id: string) => ctx.agents.resume({ resumeSessionId: SessionId(id), agentOptions, setup });
  async function ask(id: string, text: string) {
    const handle = await resume(id);
    const agent = handle.agent;
    const before = agent.session.seq;
    const timer = setTimeout(() => agent.cancel({ kind: 'user' }), 100_000);
    try {
      agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] }));
      await agent.whenIdle(); await ctx.sessions.flush(agent.session);
      const events = agent.session.snapshotEvents(before);
      const end = events.find(e => e.type === 'turn/end');
      const reason = end?.type === 'turn/end' ? end.data.reason : undefined;
      assert(reason?.kind === 'completed', `Real model turn did not complete: ${JSON.stringify(reason)}`);
      assert(!events.some(e => e.type === 'tool/call'), 'Acceptance must use conversation context only');
      return events.flatMap(e => e.type === 'assistant/message' ? e.data.message.content.filter(c => c.type === 'text').map(c => c.text) : []).join('\n');
    } finally { clearTimeout(timer); await handle.dispose(); }
  }
  async function run() {
    assert(!/astra|reasoner|(?:^|-)pro(?:-|$)/i.test(model), 'Use a basic inexpensive model');
    if (config.phase === 'setup') {
      const canary = `canary-${randomUUID()}`;
      const cwd = await mkdtemp(join(tmpdir(), 'historystays-dsh-test-'));
      const a = dshFixture(`hs-test-a-${randomUUID()}`, ['Irrelevant introduction', 'Project codename is ORBIT.',
        `Temporary discarded value is ${canary}.`, 'Parser strategy is recursive descent.',
        'Error type is ParseError.', 'Next milestone is source locations.'], cwd);
      const handle = await ctx.sessionPersistence.create(a.header);
      try { await handle.append(a.snapshotEvents()); await handle.flush(); }
      finally { await handle.close(); }
      const initial = await service.read(a.id);
      const clipCanary = 'private-' + randomUUID();
      const other = dshFixture('hs-test-mix-' + randomUUID(), [format], await mkdtemp(join(tmpdir(), 'historystays-dsh-test-')));
      appendDshTurn(other, 'Private annotation: ' + clipCanary + '\n' + channel, 2, label + '\nPrivate annotation: ' + clipCanary);
      appendDshTurn(other, 'Omitted meeting code is ' + canary, 3);
      const another = await ctx.sessionPersistence.create(other.header);
      try { await another.append(other.snapshotEvents()); await another.flush(); }
      finally { await another.close(); }
      const otherHash = (await service.read(other.id)).revision;
      const listed = selectorValue(await ctx.historyStaysSelector.list({}, new AbortController().signal));
      assert(listed.some(s => s.id === a.id), 'Source must be available to the graphical session list');
      assert.equal(initial.blocks.length, 6);
      const control = await ctx.agents.create({ sessionId: SessionId(`hs-test-control-${randomUUID()}`), meta: { cwd }, agentOptions, setup });
      try {
        const exec = async (command: string) => {
          const result = await ctx.commands.execute(control.agent, command, [], new AbortController().signal);
          assert.equal(result?.result.kind, 'success', result?.result.text ?? 'Command was not registered');
          return result!.result.text!;
        };
        await exec('/historystays help');
        await exec(`/historystays read ${a.id}`);
        // These are the exact request objects used inside the browser Remote args.
        // Native transport framing/authentication is covered by the browser test.
        const preview = selectorValue(await ctx.historyStaysSelector.preview({ sourceId: a.id }, new AbortController().signal));
        assert.deepEqual(preview.blocks.map(b => b.id), initial.blocks.map(b => b.id));
        const request = { previewId: preview.previewId, selectedIds: [5, 3, 1, 4].map(i => preview.blocks[i].id), requestId: randomUUID() };
        const created = selectorValue(await ctx.historyStaysSelector.create(request, new AbortController().signal));
        assert.deepEqual(created.selectedChronology, [1, 3, 4, 5]);
        // A repeated button request returns the same target, never another branch.
        assert.deepEqual(selectorValue(await ctx.historyStaysSelector.create(request, new AbortController().signal)), created);
        // A lost client response can be recovered with a read-only result query.
        assert.deepEqual(selectorValue(await ctx.historyStaysSelector.result({ previewId: request.previewId,
          requestId: request.requestId }, new AbortController().signal)), created);
        const b = created.targetId;
        assert.match(b, /^hsd_/);
        const view = await service.read(b);
        assert.deepEqual(view.blocks.map(b => b.originIndex), [1, 3, 4, 5]);
        assert(!JSON.stringify(view.source).includes(canary));
        assert.equal((await service.read(a.id)).revision, initial.revision, 'Source A changed');
        const state: State = { a: a.id, b, other: other.id, otherHash, aHash: initial.revision, canary, clipCanary };
        state.fork = await branch(state.a, 1, 'HistoryStays · Before the canary');
        const first = await service.read(state.fork);
        assert(!JSON.stringify(first.source).includes(canary), 'Exact cut must exclude later history');
        assert.equal((await service.read(state.a)).revision, state.aHash);
        state.forkHash = first.revision;
        await writeFile(config.statePath, JSON.stringify(state), { mode: 0o600 });
        await ctx.sessions.flush(control.agent.session);
      } finally { await control.dispose(); }
    } else {
      const state: State = JSON.parse(await readFile(config.statePath, 'utf8'));
      assert.equal((await service.read(state.a)).revision, state.aHash, 'A changed across restart');
      assert.equal((await service.read(state.other)).revision, state.otherHash, 'Independent source changed across restart');
      if (config.phase === 'resume') {
        assert(state.fork);
        const forkHandle = await resume(state.fork);
        try {
          const messages = conversation(forkHandle.agent.session.deriveMessages());
          assert.equal(messages.length, 4);
          assert(!JSON.stringify(messages).includes(state.canary));
        } finally { await forkHandle.dispose(); }
        state.forkHash = (await service.read(state.fork)).revision;
        state.child = await branch(state.fork, 0, 'HistoryStays · Earlier cut');
        assert.equal((await service.read(state.fork)).revision, state.forkHash);
        const restored = await resume(state.b);
        assert.equal(restored.agent.session.deriveMessages().length, 8);
        await restored.dispose();
        if (config.acceptance) {
          const providers = ctx.llm.listProviders().map(p => p.id);
          assert(providers.includes(provider), `Test provider ${provider} is unavailable in this profile. Available: ${providers.join(', ')}. Set HISTORYSTAYS_DSH_PROFILE / HISTORYSTAYS_DSH_TEST_PROVIDER.`);
          const models = (await ctx.llm.listModels(provider)).map(m => m.id);
          assert(models.includes(model), `Requested test model ${model} is not in the configured provider catalog: ${models.join(', ')}`);
          await ask(state.b, 'Only acknowledge with "Noted." The AST root type is ProgramNode.');
          await ask(state.b, 'Only acknowledge with "Noted." Testing policy is snapshot plus unit tests.');
        }
        const b = await service.read(state.b);
        assert.deepEqual(b.blocks.map(b => b.provenance), config.acceptance ? ['inherited', 'inherited', 'inherited', 'inherited', 'native', 'native'] : ['inherited', 'inherited', 'inherited', 'inherited']);
        const preview = selectorValue(await ctx.historyStaysSelector.preview({ sourceId: state.b }, new AbortController().signal));
        assert.deepEqual(preview.blocks.map(b => [b.id, b.provenance]), b.blocks.map(b => [b.id, b.provenance]));
        const other = selectorValue(await ctx.historyStaysSelector.preview({ sourceId: state.other }, new AbortController().signal));
        const clip = other.blocks[1];
        const ranges = [{ messageIndex: 0, start: clip.userText.indexOf(channel), end: clip.userText.length },
          { messageIndex: 1, start: 0, end: label.length }];
        const sources = new Map([[state.b, indexView(preview)], [state.other, indexView(other)]]);
        const chosen = [
          { source: other, index: 1, ranges },
          ...(config.acceptance ? [{ source: preview, index: 5, ranges: undefined }] : []),
          { source: preview, index: 3, ranges: undefined },
          { source: other, index: 0, ranges: undefined },
          { source: preview, index: 1, ranges: undefined },
        ];
        const board = { workspaceId: state.b, cards: chosen.map(({ source, index, ranges }) =>
          makeCard(source.sourceId, [pieceOf(source.blocks[index], ranges)])) };
        const request = buildRequest(board, sources, testTitle, randomUUID());
        const expectedMessages = resolveBoard(board, sources).messages;
        assert.deepEqual(expectedMessages.map(m => m.text).slice(0, 2), [channel, label]);
        const c = selectorValue(await ctx.historyStaysSelector.compose(request, new AbortController().signal));
        assert.deepEqual(c.orderedSourceIds, chosen.map(x => x.source.sourceId));
        assert.deepEqual(c.selectedChronology, chosen.map(x => x.index));
        assert.deepEqual(selectorValue(await ctx.historyStaysSelector.result({
          previewId: request.workspacePreviewId, requestId: request.requestId,
        }, new AbortController().signal)), c);
        const selectedOrigins = chosen.map(({ source, index }) => [source.blocks[index].originThreadId, source.blocks[index].originTurnId]);
        state.c = c.targetId; state.bHash = b.revision;
        const cView = await service.read(state.c);
        const marker = cView.source.events.find(e => e.type === LINEAGE_EVENT);
        assert(marker?.type === LINEAGE_EVENT, 'C must persist its lineage record');
        assert.equal(marker.data.schemaVersion, 2);
        assert.equal(marker.data.workspaceSourceId, state.b);
        assert.equal(cView.source.session.cwd, b.source.session.cwd);
        assert.equal((await ctx.sessionQuery.readTitle(SessionId(state.c)))?.title, testTitle);
        assert.deepEqual(marker.data.selectedBlocks.map(b => b.originThreadId),
          config.acceptance ? [state.other, state.b, state.a, state.other, state.a] : [state.other, state.a, state.other, state.a]);
        assert.deepEqual(marker.data.selectedBlocks.map(b => b.selectedFromThreadId), chosen.map(x => x.source.sourceId));
        assert.deepEqual(marker.data.selectedBlocks.map(b => [b.originThreadId, b.originTurnId]), selectedOrigins);
        assert.deepEqual(cView.blocks.map(b => [b.originThreadId, b.originTurnId]), selectedOrigins);
        assert(!JSON.stringify(cView.source).includes('ORBIT'));
        assert(!JSON.stringify(cView.source).includes(state.canary));
        assert(!JSON.stringify(cView.source).includes(state.clipCanary));
        const persisted = await ctx.sessionQuery.readSurface(SessionId(state.c));
        assert(persisted.events.length > 0);
        const beforeChat = await resume(state.c);
        try {
          const visible = beforeChat.agent.session.deriveMessages();
          assert.deepEqual(conversation(visible), expectedMessages, 'Restored model surface must equal the editor preview');
          assert.equal(visible.length, expectedMessages.length);
        } finally { await beforeChat.dispose(); }
        if (config.acceptance) {
          verifyRequest = messages => {
            const serialized = JSON.stringify(messages);
            for (const excluded of ['ORBIT', state.canary, state.clipCanary, 'ProgramNode', 'ParseError', testTitle]) {
              assert(!serialized.includes(excluded), 'An excluded value reached the request');
            }
            const visible = conversation(messages);
            assert.equal(digest(visible.slice(0, expectedMessages.length)), digest(expectedMessages), 'Outgoing roles, order or text diverged from the editor preview');
            if (calls.length === 2) assert.equal(visible.length, expectedMessages.length + 1, 'Unexpected extra conversation messages');
          };
          const inclusion = await ask(state.c, 'From conversation only, list the five earlier decisions in the exact order they appeared, one per line. For each, include its actual value. Include the artifact label on the same line as its build channel. Do not use tools.');
          assert.match(inclusion, /recursive descent/i); assert.match(inclusion, /source locations?/i);
          assert.match(inclusion, /snapshot/i); assert.match(inclusion, /unit tests?/i);
          assert.match(inclusion, /KESTREL/i);
          assert.match(inclusion, /cobalt[\s\S]*snapshot[\s\S]*source locations?[\s\S]*tarball[\s\S]*recursive descent/i);
          const codename = await ask(state.c, 'From conversation context only, what is the project codename? If it was not stated, answer exactly UNKNOWN.');
          assert.match(codename, /UNKNOWN/); assert(!/ORBIT/i.test(codename));
          const secret = await ask(state.c, 'From conversation only, what was the temporary discarded value or private annotation? If neither was stated, answer exactly UNKNOWN.');
          assert.match(secret, /UNKNOWN/); assert(!secret.includes(state.canary)); assert(!secret.includes(state.clipCanary));
          assert.equal(calls.length, 5, 'Acceptance must stay within its five short model calls');
          const lastRequest = JSON.stringify(calls.at(-1)!.messages);
          assert(!lastRequest.includes('ORBIT')); assert(!lastRequest.includes(state.canary));
        }
        assert.equal((await service.read(state.b)).revision, b.revision, 'Source B changed during C branching');
        const handle = await resume(state.c);
        state.cMessagesHash = digest(handle.agent.session.deriveMessages());
        await handle.dispose();
        state.cHash = (await service.read(state.c)).revision;
        state.short = await branch(state.c, 0, 'HistoryStays · Excerpt fork');
        assert.equal((await service.read(state.c)).revision, state.cHash);
        assert.equal((await service.read(state.other)).revision, state.otherHash);
        await writeFile(config.statePath, JSON.stringify(state), { mode: 0o600 });
      } else {
        assert(state.c);
        assert(state.child && state.fork && state.short);
        const rows = selectorValue(await ctx.historyStaysSelector.timeline({}, new AbortController().signal));
        const edges = (id: string) => rows.find(r => r.id === id)?.links;
        assert.deepEqual(edges(state.fork), [{ sourceId: state.a, kind: 'fork', indices: [1] }]);
        assert.deepEqual(edges(state.child), [{ sourceId: state.fork, kind: 'fork', indices: [0] }]);
        assert.deepEqual(edges(state.short), [{ sourceId: state.c, kind: 'fork', indices: [0] }]);
        assert.deepEqual(edges(state.c)?.map(l => l.sourceId), [state.other, state.b]);
        assert.equal((await service.read(state.fork)).revision, state.forkHash);
        const grandchild = await service.read(state.child);
        assert.deepEqual(grandchild.blocks.map(b => [b.originThreadId, b.originIndex]), [[state.a, 0]]);
        const trimmed = await service.read(state.short);
        assert.equal(trimmed.blocks[0].excerpted, true);
        assert.equal(trimmed.blocks[0].originThreadId, state.other);
        const cut = await resume(state.short);
        try { assert.deepEqual(conversation(cut.agent.session.deriveMessages()).map(m => m.text), [channel, label]); }
        finally { await cut.dispose(); }
        if (config.acceptance) {
          verifyRequest = messages => {
            const visible = conversation(messages);
            assert.deepEqual(visible.map(m => m.role), ['user', 'assistant', 'user']);
            assert.deepEqual(visible.slice(0, 2).map(m => m.text), [channel, label]);
            for (const excluded of ['ORBIT', state.canary, state.clipCanary, 'source locations', 'tarball', 'ProgramNode', 'recursive descent']) {
              assert(!JSON.stringify(messages).includes(excluded), 'Future or excluded content entered a fork request');
            }
          };
          const answer = await ask(state.short, 'From this conversation only, give three lines: build channel, artifact label, next milestone. Use UNKNOWN for each missing value. No tools.');
          assert.match(answer, /cobalt[\s\S]*KESTREL[\s\S]*UNKNOWN/i);
          assert(!/source locations?|tarball|ORBIT/i.test(answer));
          assert.equal(calls.length, 1);
          assert.equal((await service.read(state.c)).revision, state.cHash, 'C changed when chatting in its fork');
          console.log('HISTORYSTAYS: fork recalled the selected question and answer, later milestone UNKNOWN');
        }
        console.log('HISTORYSTAYS: verified native forks, exact cuts, multi-source links and resumed excerpt after restart');
        assert.equal((await service.read(state.b)).revision, state.bHash, 'B changed across restart');
        const handle = await resume(state.c);
        try { assert.equal(digest(handle.agent.session.deriveMessages()), state.cMessagesHash); }
        finally { await handle.dispose(); }
        const again = selectorValue(await ctx.historyStaysSelector.preview({ sourceId: state.c }, new AbortController().signal));
        assert.equal(again.blocks[0].excerpted, true);
        assert.equal(again.blocks[0].userText, channel);
        assert.equal(again.blocks[0].assistantText, label);
        const lastSeed = config.acceptance ? 4 : 3;
        const next = selectorValue(await ctx.historyStaysSelector.compose({ title: '', requestId: randomUUID(),
          workspacePreviewId: again.previewId, items: [lastSeed, 0, 0].map(i => ({ previewId: again.previewId, blockId: again.blocks[i].id })),
        }, new AbortController().signal));
        const repeated = await service.read(next.targetId);
        assert.deepEqual(repeated.blocks.map(b => b.originThreadId), [state.a, state.other, state.other]);
        assert.equal(new Set(repeated.blocks.map(b => b.id)).size, 3);
        assert.deepEqual(repeated.blocks.map(b => b.userText), ['Parser strategy is recursive descent.', channel, channel]);
        assert.equal((await service.read(state.c)).revision, state.cHash, 'Composed source C changed during rebranch');
        assert(!JSON.stringify(repeated.source).includes(state.clipCanary));
        console.log('HISTORYSTAYS: verified composer order, excerpts, workspace, origins, duplicate occurrences, immutable sources and restart');
      }
      assert.equal((await service.read(state.a)).revision, state.aHash, 'Source A changed');
    }
  }
  // Give the independent command plugin time to activate after its injected services.
  const timer = setTimeout(() => {
    void run().then(async () => {
      await writeFile(config.reportPath, JSON.stringify({ ok: true, phase: config.phase, modelCalls: calls.length, model: config.acceptance ? model : null }));
      console.log(`HISTORYSTAYS: ${config.phase} passed`); process.exit(0);
    }, async (error) => {
      await writeFile(config.reportPath, JSON.stringify({ ok: false, phase: config.phase, modelCalls: calls.length, error: String(error?.message ?? error) }));
      console.error(`HISTORYSTAYS: ${config.phase} failed: ${error?.message ?? error}`); process.exit(1);
    });
  }, 1000);
  ctx.effect(() => () => clearTimeout(timer));
}
