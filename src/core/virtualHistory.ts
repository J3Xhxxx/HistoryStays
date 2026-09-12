import type { Thread } from '../../generated/v2/Thread';
import type { ThreadItem } from '../../generated/v2/ThreadItem';
import type { Rpc } from '../codex/rpc.js';
import { readThread } from '../codex/threads.js';
import { LineageStore, type LineageRepository } from '../lineage/store.js';
import { parseRecord, type LineageRecord } from '../lineage/schema.js';
import { normalizeTurn, type ContextMessage } from './normalizeTurn.js';
import { nativeBlock, digest, type ContextBlock } from './contextBlock.js';

function inheritedBlocks(threadId: string, record: LineageRecord): ContextBlock[] {
  return record.selectedBlocks.map((b, chronology) => ({
    id: b.id, originThreadId: b.originThreadId, originTurnId: b.originTurnId, originIndex: b.originIndex,
    sourceThreadId: threadId, chronology, provenance: 'inherited',
    messages: structuredClone(b.messages), userText: b.messages.filter(m => m.role === 'user').map(m => m.text).join('\n\n'),
    assistantText: b.messages.filter(m => m.role === 'assistant').map(m => m.text).join('\n\n'),
    issues: [], selected: false,
  }));
}
function visibleMessage(item: ThreadItem): ContextMessage | null {
  if (item.type === 'userMessage' && item.content.every(c => c.type === 'text')) {
    return { role: 'user', text: item.content.map(c => c.type === 'text' ? c.text : '').join('\n') };
  }
  if (item.type === 'agentMessage' && item.phase !== 'commentary') return { role: 'assistant', text: item.text };
  return null;
}

/** Pure merge: no source mutations, no recursive dependency on ancestors. */
export function reconstructHistory(source: Thread, metadata: LineageRecord | null): ContextBlock[] {
  const record = metadata ? parseRecord(metadata, source.id) : null;
  const inherited = record ? inheritedBlocks(source.id, record) : [];
  const injected = new Map<string, ContextMessage>();
  for (const b of record?.selectedBlocks ?? []) b.injectedItemIds.forEach((id, i) => injected.set(id, b.messages[i]));
  const seenNative = new Map<string, string>(); const seenInjected = new Set<string>();
  const native: ContextBlock[] = [];
  for (const raw of source.turns) {
    if (!raw || !Array.isArray(raw.items)) throw new Error('Malformed native turn');
    // A future API may expose injected messages. Only an exact, recorded item
    // identity with matching content can be safely removed from native history.
    const items = raw.items.filter(item => {
      const expected = injected.get(item.id);
      if (!expected) return true;
      if (digest(visibleMessage(item)) !== digest(expected)) throw new Error('Injected item identity/content mismatch; cannot reconstruct lineage safely');
      seenInjected.add(item.id); return false;
    });
    if (items.length !== raw.items.length && !items.some(i => i.type === 'userMessage' || i.type === 'agentMessage')) continue;
    const signature = digest({ items, status: raw.status, itemsView: raw.itemsView, error: raw.error });
    if (seenNative.has(raw.id)) {
      if (seenNative.get(raw.id) !== signature) throw new Error('Conflicting duplicate native turn ID; refresh when the source is idle');
      continue;
    }
    seenNative.set(raw.id, signature);
    const normalized = normalizeTurn(source.id, { ...raw, items }, native.length);
    const block = nativeBlock(normalized, inherited.length + native.length);
    // Content alone is NOT an identity. If a provider rewrites IDs, a repeated
    // native statement and a newly exposed inherited block are indistinguishable.
    // Fail closed instead of deleting legitimate native work or duplicating it.
    native.push(block);
  }
  // A partial projection must not silently lose the other half of an injection.
  if (seenInjected.size && seenInjected.size !== injected.size) throw new Error('Partial injected item projection; cannot reconstruct lineage safely');
  const nativeMessages = native.flatMap(b => b.messages);
  for (const inherited of record?.selectedBlocks ?? []) {
    for (let start = 0; start + inherited.messages.length <= nativeMessages.length; start++) {
      if (digest(nativeMessages.slice(start, start + inherited.messages.length)) === inherited.contentHash) {
        throw new Error('Ambiguous inherited/native duplicate. Codex may have exposed injected messages with new IDs, or native turns repeated them. No context was created; use a compatible Codex version or inspect the source and metadata.');
      }
    }
  }
  return [...inherited, ...native];
}

export async function buildVirtualHistory(threadId: string, rpc: Rpc, store: LineageRepository = new LineageStore()): Promise<{ source: Thread; blocks: ContextBlock[] }> {
  const metadata = await store.read(threadId); // corruption fails before any Codex work
  const source = await readThread(rpc, threadId);
  return { source, blocks: reconstructHistory(source, metadata) };
}
