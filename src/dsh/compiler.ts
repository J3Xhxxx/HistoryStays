import { randomUUID } from 'node:crypto';
import { SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session';
import { createSystemMessage, MessageId } from '@deepseek-ai/dsh-llm';
import { digest, validatedBlocks, type ContextBlock } from '../core/contextBlock.js';
import { parseRecord, sealRecord, type LineageRecord } from '../lineage/schema.js';
import { VERSION } from '../version.js';
import { LINEAGE_EVENT, type DshMessage } from './history.js';

/** Compile visible text into the installed Harness event schema, with no tool/reasoning replay. */
export function compileDsh(blocks: ContextBlock[], targetId: string): { seed: SessionEvent[]; lineage: LineageRecord } {
  const selected = structuredClone(validatedBlocks(blocks));
  if (selected.some(b => b.sourceThreadId === targetId || b.originThreadId === targetId)) throw new Error('Target must be a new session');
  const createdAt = new Date().toISOString();
  const lineage = parseRecord(sealRecord({ schemaVersion: 1, targetThreadId: targetId,
    sourceThreadId: selected[0].sourceThreadId, createdAt, compilerVersion: `dsh/${VERSION}`,
    selectedBlocks: selected.map(b => ({ id: b.id, originThreadId: b.originThreadId, originTurnId: b.originTurnId,
      originIndex: b.originIndex, selectedFromChronology: b.chronology, messages: b.messages,
      contentHash: digest(b.messages), injectedItemIds: b.messages.map(() => `msg_${randomUUID().replaceAll('-', '')}`) })),
  }), targetId);
  const time = Date.parse(createdAt);
  const seed: SessionEvent[] = [];
  const add = (event: Omit<SessionEvent, 'seq' | 'time'>) => seed.push({ ...event, seq: SessionSeq(seed.length), time } as SessionEvent);
  // Informational event: absent from deriveMessages; resume works without this plugin.
  add({ type: LINEAGE_EVENT, data: lineage, ignorable: true });
  lineage.selectedBlocks.forEach((b, index) => {
    const turn = index + 1;
    add({ type: 'turn/start', data: { turn } });
    add({ type: 'step/start', data: { turn, step: 1 } });
    // 0.2 reserves surface node zero for the current system prompt. An empty
    // head projects no message and lets resume render its own prompt safely.
    if (index === 0) seed.push({ type: 'system/message', seq: SessionSeq(seed.length), time,
      surfaceOp: 'append', data: { turn, step: 1, message: createSystemMessage('') } });
    b.messages.forEach((m: DshMessage, i) => {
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
  return { seed, lineage };
}
