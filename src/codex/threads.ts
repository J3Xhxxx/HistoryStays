import type { Rpc } from './rpc.js';
import type { Thread } from '../../generated/v2/Thread';
import type { ThreadListParams } from '../../generated/v2/ThreadListParams';
import type { ThreadTurnsListParams } from '../../generated/v2/ThreadTurnsListParams';
import type { Turn } from '../../generated/v2/Turn';
import type { ThreadStartParams } from '../../generated/v2/ThreadStartParams';
import type { ThreadInjectItemsParams } from '../../generated/v2/ThreadInjectItemsParams';
import type { ContextTurn } from '../core/normalizeTurn.js';
import { compileContext } from '../core/contextCompiler.js';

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
  const metadata = thread(object(await rpc.request('thread/read', { threadId: id, includeTurns: false })).thread);
  if (metadata.historyMode !== 'paginated') return thread(object(await rpc.request('thread/read', { threadId: id, includeTurns: true })).thread);
  const turns: Turn[] = [];
  let cursor: string | null = null;
  const seen = new Set<string>();
  do {
    const params: ThreadTurnsListParams = { threadId: id, cursor, limit: 100, sortDirection: 'asc', itemsView: 'full' };
    const page = object(await rpc.request('thread/turns/list', params));
    if (!Array.isArray(page.data) || !(page.nextCursor === null || typeof page.nextCursor === 'string')) throw new Error('Malformed thread/turns/list response');
    turns.push(...page.data as Turn[]);
    cursor = page.nextCursor;
    if (cursor) { if (seen.has(cursor)) throw new Error('Repeated turns cursor'); seen.add(cursor); }
  } while (cursor);
  return { ...metadata, turns };
}

export async function createSelectiveThread(rpc: Rpc, source: { id: string; cwd: string }, turns: ContextTurn[]): Promise<string> {
  if (turns.some(t => t.sourceThreadId !== source.id)) throw new Error('Source thread mismatch');
  const items = compileContext(turns);
  return createThreadWithItems(rpc, source, items as ThreadInjectItemsParams['items']);
}

/** Low-level transport; product workflows must persist lineage after success. */
export async function createThreadWithItems(rpc: Rpc, source: { id: string; cwd: string }, items: ThreadInjectItemsParams['items'], protectedThreadIds: readonly string[] = []): Promise<string> {
  if (!items.length) throw new Error('Cannot inject empty context');
  const params: ThreadStartParams = { cwd: source.cwd, ephemeral: false, historyMode: 'legacy' };
  const created = thread(object(await rpc.request('thread/start', params)).thread);
  if (created.id === source.id || protectedThreadIds.includes(created.id)) throw new Error('Safety invariant violated: server returned a source/origin thread ID');
  try {
    // The generated injection boundary is JsonValue[]; compiler checks each
    // constructed message against the more precise generated ResponseItem type.
    const inject: ThreadInjectItemsParams = { threadId: created.id, items: items as ThreadInjectItemsParams['items'] };
    object(await rpc.request('thread/inject_items', inject));
    return created.id;
  } catch (error) {
    throw new Error(`Injection failed for NEW thread ${created.id}. Source ${source.id} was not modified. New thread may be empty/partial; no automatic retry or deletion. ${String(error)}`);
  }
}
