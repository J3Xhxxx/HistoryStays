import type { ResponseItem } from '../../generated/ResponseItem';
import type { JsonValue } from '../../generated/serde_json/JsonValue';
import type { ContextTurn } from './normalizeTurn.js';

export function compileContext(turns: ContextTurn[]): Extract<ResponseItem, { type: 'message' }>[] {
  const selected = turns.filter(t => t.selected).sort((a, b) => a.index - b.index);
  if (!selected.length) throw new Error('Select at least one turn.');
  const ids = new Set<string>(); const indices = new Set<number>();
  for (const t of selected) {
    if (!t.turnId || !t.sourceThreadId) throw new Error('Missing source or turn ID');
    if (t.sourceThreadId !== selected[0].sourceThreadId) throw new Error('Cross-session context is unsupported');
    if (!Number.isSafeInteger(t.index) || t.index < 0 || ids.has(t.turnId) || indices.has(t.index)) throw new Error('Invalid or duplicate turn chronology');
    ids.add(t.turnId); indices.add(t.index);
    if (t.issues.length) throw new Error(`Q${t.index}: ${t.issues.join('; ')}`);
    if (t.messages[0]?.role !== 'user' || t.messages.some(m => !['user', 'assistant'].includes(m.role) || typeof m.text !== 'string' || !m.text.trim())) throw new Error(`Q${t.index}: invalid message sequence`);
    if (!t.messages.some(m => m.role === 'user' && m.text.trim()) || !t.messages.some(m => m.role === 'assistant' && m.text.trim())) throw new Error(`Q${t.index}: missing user or assistant message`);
  }
  return selected.flatMap(t => t.messages.map(m => {
    const item = m.role === 'user'
      ? { type: 'message' as const, role: 'user', content: [{ type: 'input_text' as const, text: m.text }] }
      : { type: 'message' as const, role: 'assistant', content: [{ type: 'output_text' as const, text: m.text }], phase: 'final_answer' as const };
    // Check the narrow message schema against both generated protocol boundaries.
    item satisfies JsonValue;
    return item;
  }));
}
