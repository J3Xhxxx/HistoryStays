import type { Context } from '@deepseek-ai/cordis';
import '@deepseek-ai/dsh-commands';
import { HistoryStaysDsh, parseIndices } from './service.js';
import { safeText } from '../prompts.js';
import { HistoryStaysSelectorRpc } from './selectorRpc.js';

export const name = 'historystays';
export const inject = ['sessions', 'sessionData', 'sessionQuery', 'sessionPersistence', 'commands'];

export function apply(ctx: Context) {
  ctx.plugin(HistoryStaysSelectorRpc);
  const service = new HistoryStaysDsh(ctx);
  // Previews contain only fingerprints; no prompt text is retained in this cache.
  const previews = new Map<string, { revision: string; expires: number }>();
  ctx.commands.register({ name: 'historystays', description: 'HistoryStays: select conversation turns into a new session',
    input: { hint: 'list | read <session-id> | branch <session-id> Q1,Q3-Q7,Q9' }, recordInput: false,
    async handler({ agent, rawInput, signal }) {
      try {
        signal.throwIfAborted();
        const [action, sourceId, selection, extra] = rawInput.trim().split(/\s+/);
        if (!action || action === 'help') return { kind: 'success', text: 'HistoryStays — History stays. Context changes.\nUse a separate control conversation:\n/historystays list\n/historystays read <source-session-id>\n/historystays branch <source-session-id> Q1,Q3-Q7,Q9\nThen open the new session from Harness history.' };
        if (action === 'list' && !sourceId) {
          const sessions = await service.list();
          return { kind: 'success', text: sessions.map(s => `${s.header.id}  ${new Date(s.header.createdAt).toISOString()}${s.header.id === agent.id ? ' (control session)' : ''}`).join('\n') || 'No sessions found.' };
        }
        if (!sourceId || extra || !['read', 'branch'].includes(action)) throw new Error('Use /historystays help');
        if (sourceId === agent.id) throw new Error('Use a separate control conversation. Harness logs slash commands in the receiving session.');
        const key = `${agent.id}\0${sourceId}`;
        if (action === 'read' && !selection) {
          const { blocks, revision } = await service.read(sourceId);
          if (!blocks.length) throw new Error('This session has no conversation turns');
          const now = Date.now();
          for (const [k, p] of previews) if (p.expires < now) previews.delete(k);
          if (previews.size >= 100) previews.delete(previews.keys().next().value!);
          previews.set(key, { revision, expires: now + 30 * 60_000 });
          return { kind: 'success', text: blocks.map(b => `Q${b.chronology} [${b.provenance}] ${b.originThreadId}/Q${b.originIndex} — ${safeText(b.userText).slice(0, 180)}${b.issues.length ? ` [unavailable: ${b.issues.join('; ')}]` : ''}`).join('\n') + `\n\nCreate: /historystays branch ${sourceId} Q1,Q3-Q7,Q9\nPreview expires in 30 minutes; completed turns only.` };
        }
        if (action !== 'branch' || !selection) throw new Error('Use /historystays help');
        const preview = previews.get(key);
        if (!preview || preview.expires < Date.now()) throw new Error(`First run /historystays read ${sourceId}`);
        signal.throwIfAborted();
        // Consume the preview before the write: ambiguous outcomes must not cause blind replay.
        const indices = parseIndices(selection);
        previews.delete(key);
        const { targetId } = await service.branch(sourceId, indices, preview.revision);
        return { kind: 'success', text: `HistoryStays session created\nSource: ${sourceId}\nNew: ${targetId}\nSelected: ${indices.map(i => `Q${i}`).join(', ')}\nOpen this ID from Harness session history (refresh if needed). Your source was not changed.` };
      } catch (error) { return { kind: 'error', text: error instanceof Error ? error.message : 'HistoryStays command failed' }; }
    },
  });
  ctx.effect(() => () => { previews.clear(); });
}
