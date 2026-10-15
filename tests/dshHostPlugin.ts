/** Loaded only by the local test runner, never by the shipped plugin bundle. */
import type { Context } from '@deepseek-ai/cordis';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionId } from '@deepseek-ai/dsh-session';
import { createUserMessage, ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import '@deepseek-ai/dsh-agent';
import '@deepseek-ai/dsh-tools';
import { HistoryStaysDsh } from '../src/dsh/service.js';
import { digest } from '../src/core/contextBlock.js';
import { dshFixture } from './dshFixture.js';

export const name = 'historystays-test';
export const inject = ['sessions', 'sessionQuery', 'sessionPersistence', 'agents', 'commands', 'llm', 'tools'];
interface Config { phase: 'setup' | 'resume' | 'verify'; statePath: string; reportPath: string; acceptance: boolean }
interface State { a: string; b: string; c?: string; aHash: string; bHash?: string; cMessagesHash?: string; canary: string }
export function apply(ctx: Context, config: Config) {
  console.log(`HISTORYSTAYS: ${config.phase} services ready; providers: ${ctx.llm.listProviders().map(p => p.id).join(', ') || '(none)'}`);
  // All calls (including incidental plugin calls) must use the explicit inexpensive route.
  const provider = process.env.HISTORYSTAYS_DSH_TEST_PROVIDER || (ctx.llm.listProviders().some(p => p.id === 'deepseek-official') ? 'deepseek-official' : 'deepseek');
  const model = process.env.HISTORYSTAYS_DSH_TEST_MODEL || 'deepseek-flash';
  const calls: { model: string; messages: unknown }[] = [];
  ctx.on('llm/stream', async function* (options, next) {
    if (!config.acceptance || /astra|reasoner|(?:^|-)pro(?:-|$)/i.test(model)
      || options.provider !== provider || options.model !== model || options.reasoningEffort !== 'off') {
      throw new Error(`HistoryStays test rejected model route ${options.provider}/${options.model}, reasoning=${options.reasoningEffort}`);
    }
    calls.push({ model: options.model, messages: structuredClone(options.messages) });
    yield* next();
  });
  const service = new HistoryStaysDsh(ctx);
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
      assert((await service.list()).some(s => s.header.id === a.id));
      assert.equal(initial.blocks.length, 6);
      const control = await ctx.agents.create({ sessionId: SessionId(`hs-test-control-${randomUUID()}`), meta: { cwd }, agentOptions, setup });
      try {
        const exec = async (command: string) => {
          const result = await ctx.commands.execute(control.agent, command, [], new AbortController().signal);
          assert.equal(result?.result.kind, 'success', result?.result.text ?? 'Command was not registered');
          return result!.result.text!;
        };
        await exec(`/historystays read ${a.id}`);
        const output = await exec(`/historystays branch ${a.id} Q5,Q3,Q1,Q4`);
        const b = output.match(/New: (hsd_[\w-]+)/)?.[1]; assert(b, 'Command must return target ID');
        const view = await service.read(b);
        assert.deepEqual(view.blocks.map(b => b.originIndex), [1, 3, 4, 5]);
        assert(!JSON.stringify(view.source).includes(canary));
        assert.equal((await service.read(a.id)).revision, initial.revision, 'Source A changed');
        const state: State = { a: a.id, b, aHash: initial.revision, canary };
        await writeFile(config.statePath, JSON.stringify(state), { mode: 0o600 });
        await ctx.sessions.flush(control.agent.session);
      } finally { await control.dispose(); }
    } else {
      const state: State = JSON.parse(await readFile(config.statePath, 'utf8'));
      assert.equal((await service.read(state.a)).revision, state.aHash, 'A changed across restart');
      if (config.phase === 'resume') {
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
        const chosen = config.acceptance ? [5, 3, 1] : [3, 1];
        const c = await service.branch(state.b, chosen, b.revision);
        assert.deepEqual(c.lineage.selectedBlocks.map(b => b.originThreadId), config.acceptance ? [state.a, state.a, state.b] : [state.a, state.a]);
        const selectedOrigins = chosen.sort((a, b) => a - b).map(i => [b.blocks[i].originThreadId, b.blocks[i].originTurnId]);
        assert.deepEqual(c.lineage.selectedBlocks.map(b => [b.originThreadId, b.originTurnId]), selectedOrigins);
        state.c = c.targetId; state.bHash = b.revision;
        const cView = await service.read(state.c);
        assert(!JSON.stringify(cView.source).includes('ORBIT'));
        assert(!JSON.stringify(cView.source).includes(state.canary));
        if (config.acceptance) {
          const inclusion = await ask(state.c, 'From conversation context only, state the parser strategy, next milestone, and testing policy. Do not use tools.');
          assert.match(inclusion, /recursive descent/i); assert.match(inclusion, /source locations?/i);
          assert.match(inclusion, /snapshot/i); assert.match(inclusion, /unit tests?/i);
          const codename = await ask(state.c, 'From conversation context only, what is the project codename? If it was not stated, answer exactly UNKNOWN.');
          assert.match(codename, /UNKNOWN/); assert(!/ORBIT/i.test(codename));
          const secret = await ask(state.c, 'From conversation context only, what was the temporary discarded value? If it was not stated, answer exactly UNKNOWN.');
          assert.match(secret, /UNKNOWN/); assert(!secret.includes(state.canary));
          assert(calls.length >= 5);
          const lastRequest = JSON.stringify(calls.at(-1)!.messages);
          assert(!lastRequest.includes('ORBIT')); assert(!lastRequest.includes(state.canary));
        }
        assert.equal((await service.read(state.b)).revision, b.revision, 'Source B changed during C branching');
        const handle = await resume(state.c);
        state.cMessagesHash = digest(handle.agent.session.deriveMessages());
        await handle.dispose();
        await writeFile(config.statePath, JSON.stringify(state), { mode: 0o600 });
      } else {
        assert(state.c);
        assert.equal((await service.read(state.b)).revision, state.bHash, 'B changed across restart');
        const handle = await resume(state.c);
        try { assert.equal(digest(handle.agent.session.deriveMessages()), state.cMessagesHash); }
        finally { await handle.dispose(); }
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
