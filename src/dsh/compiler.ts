import { randomUUID } from 'node:crypto';
import { SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session';
import { createSystemMessage, MessageId } from '@deepseek-ai/dsh-llm';
import { normalizeSessionTitle } from '@deepseek-ai/dsh-session-title';
import { digest, validatedBlocks } from '../core/contextBlock.js';
import { parseRecord, sealRecord } from '../lineage/schema.js';
import { extractBlock, occurrenceId, parseDshLineage, type CompositionItem, type CompositionRecord, type DshBlock, type DshLineage } from './composition.js';
import { VERSION } from '../version.js';
import { LINEAGE_EVENT, type DshMessage } from './history.js';
import { MAX_COMPOSITION_BYTES, MAX_COMPOSITION_ITEMS } from './selectorTypes.js';

/** Compile visible text into the installed Harness event schema, with no tool/reasoning replay. */
export function compileDsh(blocks: DshBlock[], targetId: string): { seed: SessionEvent[]; lineage: DshLineage } {
  // The chronological selector may itself read composed occurrences, including repeated origins.
  const picked = blocks.filter(b => b.selected);
  if (picked.some(b => b.originRanges)) {
    if (picked.some(b => b.sourceThreadId !== picked[0].sourceThreadId)
        || new Set(picked.map(b => b.chronology)).size !== picked.length
        || new Set(picked.map(b => b.id)).size !== picked.length) throw new Error('Invalid source chronology');
    return compileComposition(picked.sort((a, b) => a.chronology - b.chronology).map(block => ({ block })), targetId, picked[0].sourceThreadId);
  }
  const selected = structuredClone(validatedBlocks(blocks));
  if (selected.some(b => b.sourceThreadId === targetId || b.originThreadId === targetId)) throw new Error('Target must be a new session');
  const createdAt = new Date().toISOString();
  const lineage = parseRecord(sealRecord({ schemaVersion: 1, targetThreadId: targetId,
    sourceThreadId: selected[0].sourceThreadId, createdAt, compilerVersion: `dsh/${VERSION}`,
    selectedBlocks: selected.map(b => ({ id: b.id, originThreadId: b.originThreadId, originTurnId: b.originTurnId,
      originIndex: b.originIndex, selectedFromChronology: b.chronology, messages: b.messages,
      contentHash: digest(b.messages), injectedItemIds: b.messages.map(() => `msg_${randomUUID().replaceAll('-', '')}`) })),
  }), targetId);
  return { seed: seedEvents(lineage, selected.map(b => b.messages)), lineage };
}

/** Only the explicit composer preserves array order. Never use checkbox click order here. */
export function compileComposition(items: readonly CompositionItem[], targetId: string, workspaceSourceId: string, title = '') {
  if (!items.length) throw new Error('Select at least one turn.');
  if (items.length > MAX_COMPOSITION_ITEMS) throw new Error('积木数量超出限制。');
  let bytes = 0;
  let messageCount = 0;
  const extracted = items.map(item => {
    const result = extractBlock(item);
    for (const message of result.messages) bytes += Buffer.byteLength(message.text, 'utf8');
    messageCount += result.messages.length;
    if (bytes > MAX_COMPOSITION_BYTES || messageCount > MAX_COMPOSITION_ITEMS * 4) throw new Error('上下文过大，请移除部分积木或缩短摘取范围。');
    return result;
  });
  const body: Omit<CompositionRecord, 'recordHash'> = {
    schemaVersion: 2, targetThreadId: targetId, workspaceSourceId,
    createdAt: new Date().toISOString(), compilerVersion: 'dsh/' + VERSION,
    selectedBlocks: items.map(({ block }, position) => {
      const { messages, originRanges, excerpted } = extracted[position];
      return {
        id: occurrenceId(targetId, position), position,
        originThreadId: block.originThreadId, originTurnId: block.originTurnId, originIndex: block.originIndex,
        selectedFromThreadId: block.sourceThreadId, selectedFromBlockId: block.id, selectedFromChronology: block.chronology,
        originRanges, excerpted, contentHash: digest(messages),
        injectedItemIds: messages.map(() => 'msg_' + randomUUID().replaceAll('-', '')),
      };
    }),
  };
  const lineage = parseDshLineage({ ...body, recordHash: digest(body) }, targetId);
  if (lineage.schemaVersion !== 2) throw new Error('Unexpected composition schema');
  const seed = seedEvents(lineage, extracted.map(e => e.messages));
  if (title.trim()) {
    const normalized = normalizeSessionTitle(title, 240);
    if (!normalized || normalized !== title.trim()) throw new Error('会话名称需为单行可见文字，最多 240 个 UTF-8 字节。');
    seed.push({ type: 'session/title', seq: SessionSeq(seed.length), time: Date.parse(lineage.createdAt),
      data: { title: normalized, messageSeqs: [], source: { kind: 'user' } } });
  }
  return { seed, lineage };
}

function seedEvents(lineage: DshLineage, messages: DshMessage[][]): SessionEvent[] {
  const time = Date.parse(lineage.createdAt);
  const seed: SessionEvent[] = [];
  const add = (event: Omit<SessionEvent, 'seq' | 'time'>) => seed.push({ ...event, seq: SessionSeq(seed.length), time } as SessionEvent);
  // Informational event: absent from deriveMessages; resume works without this plugin.
  add({ type: LINEAGE_EVENT, data: lineage, ignorable: true });
  lineage.selectedBlocks.forEach((b, index) => {
    const turn = index + 1;
    add({ type: 'turn/start', data: { turn } });
    add({ type: 'step/start', data: { turn, step: 1 } });
    // Harness reserves surface node zero for the current system prompt. An empty
    // head projects no message and lets resume render its own prompt safely.
    if (index === 0) seed.push({ type: 'system/message', seq: SessionSeq(seed.length), time,
      surfaceOp: 'append', data: { turn, step: 1, message: createSystemMessage('') } });
    messages[index].forEach((m, i) => {
      const content = [{ type: 'text' as const, text: m.text }];
      const id = MessageId(b.injectedItemIds[i]);
      if (m.role === 'user') {
        seed.push({ type: 'user/message', seq: SessionSeq(seed.length), time, surfaceOp: 'append',
          data: { id, role: 'user', source: { kind: 'user' }, content } });
      } else {
        if (!m.assistantSource || typeof m.assistantSource.provider !== 'string' || !m.assistantSource.provider
          || typeof m.assistantSource.model !== 'string' || !m.assistantSource.model) throw new Error('Missing dsh assistant provider/model provenance');
        seed.push({ type: 'assistant/message', seq: SessionSeq(seed.length), time, surfaceOp: 'append', data: {
          turn, step: 1, stream: [], message: { id, role: 'assistant', content,
            source: { kind: 'model', provider: m.assistantSource.provider, model: m.assistantSource.model } },
        } });
      }
    });
    add({ type: 'step/end', data: { turn, step: 1 } });
    add({ type: 'turn/end', data: { turn, reason: { kind: 'completed' } } });
  });
  return seed;
}
