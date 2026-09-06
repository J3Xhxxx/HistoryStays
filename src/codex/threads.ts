import type { Rpc } from './rpc.js';
import type { Thread } from '../../generated/v2/Thread';
import type { ThreadListParams } from '../../generated/v2/ThreadListParams';

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Malformed protocol response: expected object');
  return value as Record<string, unknown>;
}
export function thread(value: unknown): Thread {
  const t = object(value);
  if (typeof t.id !== 'string' || typeof t.cwd !== 'string' || !Array.isArray(t.turns)) throw new Error('Malformed thread response');
  return t as Thread;
}
export async function listThreads(rpc: Rpc): Promise<Array<{ id: string; title: string }>> {
  const results: Array<{ id: string; title: string }> = [];
  let cursor: string | null = null;
  const seen = new Set<string>();
  do {
    const params: ThreadListParams = { cursor, limit: 100, modelProviders: [], useStateDbOnly: true, sourceKinds: ['cli', 'vscode', 'exec', 'appServer', 'unknown', 'subAgent', 'subAgentReview', 'subAgentCompact', 'subAgentThreadSpawn', 'subAgentOther'] };
    const result = object(await rpc.request('thread/list', params));
    if (!Array.isArray(result.data) || !(result.nextCursor === null || typeof result.nextCursor === 'string')) throw new Error('Malformed thread/list response');
    for (const raw of result.data) { const t = thread(raw); results.push({ id: t.id, title: t.name || t.preview || t.id }); }
    cursor = result.nextCursor;
    if (cursor) { if (seen.has(cursor)) throw new Error('Repeated thread/list cursor'); seen.add(cursor); }
  } while (cursor);
  return results;
}
export async function readThread(rpc: Rpc, id: string): Promise<Thread> {
  return thread(object(await rpc.request('thread/read', { threadId: id, includeTurns: true })).thread);
}
