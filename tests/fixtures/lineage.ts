import type { Thread } from '../../generated/v2/Thread';
import type { Turn } from '../../generated/v2/Turn';
import { sealRecord } from '../../src/lineage/schema.js';
import { blockId, digest } from '../../src/core/contextBlock.js';

export function turn(id: string, user = id, answer = 'Recorded.'): Turn {
  return { id, itemsView: 'full', status: 'completed', error: null, startedAt: null, completedAt: null, durationMs: null,
    items: [{ type: 'userMessage', id: `u-${id}`, clientId: null, content: [{ type: 'text', text: user, text_elements: [] }] },
      { type: 'agentMessage', id: `a-${id}`, text: answer, phase: 'final_answer', memoryCitation: null }] };
}
export function source(id: string, turns: Turn[]): Thread {
  return { id, cwd: '/tmp', turns, historyMode: 'legacy' } as Thread;
}
export function lineage(target = 'B') {
  return sealRecord({ schemaVersion: 1, targetThreadId: target, sourceThreadId: 'A', createdAt: new Date().toISOString(), compilerVersion: '0.0.2', selectedBlocks: [1, 3, 5].map(index => {
    const messages = [{ role: 'user' as const, text: `A${index}` }, { role: 'assistant' as const, text: 'Recorded.' }];
    return { id: blockId('A', `A${index}`), originThreadId: 'A', originTurnId: `A${index}`, originIndex: index, selectedFromChronology: index, messages, contentHash: digest(messages), injectedItemIds: [`msg_${index}u`, `msg_${index}a`] };
  }) });
}
