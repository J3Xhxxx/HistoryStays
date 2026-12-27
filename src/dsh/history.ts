import type { SessionEvent, SessionHeader } from '@deepseek-ai/dsh-session';
import type { AssistantProviderMetadata } from '@deepseek-ai/dsh-llm';
import { digest, nativeBlock } from '../core/contextBlock.js';
import type { ContextMessage, ContextTurn } from '../core/types.js';
import { occurrenceId, parseDshLineage, type DshBlock, type DshLineage } from './composition.js';
import { prefixHash, readFork } from './fork.js';
import { fullRanges } from '../core/excerpts.js';

// The v3 → v4 migration prefixes unknown ignorable events. v0.0.5 also wrote
// unprefixed records in format v4 so those may never pass through migration.
export const LINEAGE_EVENT = 'plugin:historystays/lineage';
export const LEGACY_LINEAGE_EVENT = 'historystays/lineage';
export function isLineage(event: SessionEvent): event is Extract<SessionEvent,
  { type: typeof LINEAGE_EVENT | typeof LEGACY_LINEAGE_EVENT }> {
  return event.type === LINEAGE_EVENT || event.type === LEGACY_LINEAGE_EVENT;
}
export interface DshMessage extends ContextMessage {
  /** Only the original route, never provider-private replay state or reasoning. */
  assistantSource?: Pick<AssistantProviderMetadata, 'provider' | 'model'>;
}
export interface DshSnapshot { session: SessionHeader; events: readonly SessionEvent[]; inheritedEventCount?: number }
declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap { 'plugin:historystays/lineage': DshLineage; 'historystays/lineage': DshLineage }
}
export interface DshTurn extends ContextTurn {
  messageIds: string[]; messages: DshMessage[];
  time?: number;
  /** Last closing event, even for a non-completed turn. Only a normal completion is a legal new cut. */
  lastSeq?: number;
  endSeq?: number;
}

/** Read completed human conversations, not injected plugin prompts or tool results. */
export function normalizeDsh(snapshot: DshSnapshot): DshTurn[] {
  const turns: DshTurn[] = [];
  let current: DshTurn | undefined;
  let turnNumber: number | undefined;
  const finish = () => {
    if (!current) return;
    current.userText = current.messages.filter(m => m.role === 'user').map(m => m.text).join('\n\n');
    current.assistantText = current.messages.filter(m => m.role === 'assistant').map(m => m.text).join('\n\n');
    if (!current.userText.trim()) current.issues.push('No usable user text');
    if (!current.assistantText.trim()) current.issues.push('No assistant text');
    if (current.messages[0]?.role !== 'user') current.issues.push('Turn does not begin with a user message');
    turns.push(current); current = undefined;
  };
  for (const event of snapshot.events) {
    if (event.type === 'turn/start') {
      if (current) throw new Error('Malformed dsh history: overlapping turns');
      turnNumber = event.data.turn;
      current = { sourceThreadId: snapshot.session.id, turnId: `turn@${event.seq}`, index: turns.length, time: event.time,
        messages: [], messageIds: [], userText: '', assistantText: '', selected: false, issues: [] };
    } else if (event.type === 'turn/end') {
      if (!current || event.data.turn !== turnNumber) throw new Error('Malformed dsh history: unmatched turn end');
      current.lastSeq = event.seq;
      if (event.data.reason.kind !== 'completed') current.issues.push(`Turn is ${event.data.reason.kind}`);
      else current.endSeq = event.seq;
      finish();
    } else if (current && (event.type === 'user/message' || event.type === 'assistant/message')) {
      // Replacements change the model surface; they are not new human transcript entries.
      if (event.surfaceOp !== 'append') continue;
      const message = event.type === 'user/message' ? event.data : event.data.message;
      if (message.role === 'user' && message.source.kind !== 'user') continue;
      if (event.type === 'assistant/message' && event.data.interrupted) current.issues.push('Assistant message was interrupted');
      const text = message.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
      if (!text.trim()) continue;
      const normalized: DshMessage = { role: message.role as 'user' | 'assistant', text };
      if (message.source.kind === 'model') normalized.assistantSource = {
        provider: message.source.provider, model: message.source.model,
      };
      current.messages.push(normalized); current.messageIds.push(message.id);
    }
  }
  if (current) { current.issues.push('Turn is in progress'); finish(); }
  return turns;
}

/** Seeds are visible in Harness history. Match exact message IDs, never text alone. */
export function reconstructDsh(snapshot: DshSnapshot): DshBlock[] {
  return inspectHistory(snapshot).blocks;
}

export function inspectHistory(snapshot: DshSnapshot) {
  const fork = readFork(snapshot);
  const cut = snapshot.inheritedEventCount ?? 0;
  const markers = snapshot.events.filter(isLineage);
  if (markers.some(m => m.ignorable !== true)) throw new Error('Invalid HistoryStays record envelope');
  if (markers.length > 1) throw new Error('Multiple HistoryStays lineage records; refusing ambiguous history');
  if (!markers.length && snapshot.session.id.startsWith('hsd_')) throw new Error('Missing HistoryStays lineage record');
  const copied = snapshot.session.isSeeded && markers.length > 0 && markers[0].seq < cut;
  const record = markers.length ? parseDshLineage(markers[0].data,
    copied ? markers[0].data?.targetThreadId : snapshot.session.id) : null;
  if (record && !record.compilerVersion.startsWith('dsh/')) throw new Error('Incompatible HistoryStays compiler');
  const turns = normalizeDsh(snapshot);
  const prefix = turns.filter(t => t.lastSeq !== undefined && t.lastSeq < cut);
  if (fork && (prefix.length !== fork.origins.length || prefix.at(-1)?.endSeq !== fork.endSeq
    || prefixHash(prefix) !== fork.prefixHash)) throw new Error('HistoryStays fork prefix mismatch');
  // Exact prefix forks can stop inside a previously composed seed. Its marker
  // still describes its original parent, so validate only the surviving prefix.
  // A second fork after a native reply can extend beyond its parent's cut.
  // Only turns before the earliest seed boundary belong to the original
  // composition. Later native messages cannot fill a truncated seed.
  const firstCut = copied ? snapshot.events.find(e => e.type === 'session/end-seed')?.seq ?? cut : 0;
  const copiedCount = copied ? prefix.filter(t => t.lastSeq! < firstCut).length : 0;
  const inherited = copied ? record!.selectedBlocks.slice(0, copiedCount) : record?.selectedBlocks ?? [];
  const allIds = new Set<string>();
  for (const t of turns) for (const id of t.messageIds) {
    if (allIds.has(id)) throw new Error('Duplicate dsh message identity');
    allIds.add(id);
  }
  const blocks: DshBlock[] = [];
  // The recorded seed is a complete prefix. A partial/moved/replaced seed fails closed.
  for (const [index, stored] of inherited.entries()) {
    const t = turns[index];
    if (!t || t.issues.length || digest(t.messageIds) !== digest(stored.injectedItemIds)
      || digest(t.messages) !== stored.contentHash) throw new Error('HistoryStays seed/lineage mismatch; restore a trusted session backup');
    const block: DshBlock = { ...nativeBlock(t), id: stored.id, originThreadId: stored.originThreadId,
      originTurnId: stored.originTurnId, originIndex: stored.originIndex, provenance: 'inherited' };
    if (record?.schemaVersion === 2) {
      const composed = record.selectedBlocks[index];
      if (composed.originRanges.some((r, i) => r.end - r.start !== t.messages[i].text.length)) {
        throw new Error('HistoryStays excerpt/lineage mismatch');
      }
      block.originRanges = composed.originRanges;
      block.excerpted = composed.excerpted;
      block.via = { sourceId: composed.selectedFromThreadId, chronology: composed.selectedFromChronology };
    } else if (record) {
      block.via = { sourceId: record.sourceThreadId, chronology: stored.selectedFromChronology };
    }
    blocks.push(block);
  }
  turns.slice(inherited.length).forEach((t, index) => blocks.push(nativeBlock({ ...t, index }, blocks.length)));
  if (fork) {
    fork.origins.forEach((origin, index) => {
      const block = blocks[index];
      if (!block) throw new Error('HistoryStays fork turn missing');
      block.originThreadId = origin.originThreadId;
      block.originTurnId = origin.originTurnId;
      block.originIndex = origin.originIndex;
      block.provenance = 'inherited';
      block.via = { sourceId: fork.sourceId, chronology: index };
    });
  }
  // Re-key occurrences in the child namespace. Repeated origins and excerpts
  // must remain selectable even if this child is forked or composed again.
  if (snapshot.session.isSeeded) {
    for (const block of blocks.slice(0, fork ? fork.origins.length : inherited.length)) {
      block.id = occurrenceId(snapshot.session.id, block.chronology);
      block.originRanges ??= fullRanges(block.messages).map(r => ({ ...r, originalLength: r.end }));
    }
    const start = fork?.origins.length ?? inherited.length;
    for (let i = start; i < blocks.length; i++) blocks[i].originIndex = i - start;
  }
  return { turns, blocks, fork, record };
}
