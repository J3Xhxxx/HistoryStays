import { validateContextSelection } from './contextValidation.js';
import type { ResponseItem } from '../../generated/ResponseItem';
import type { JsonValue } from '../../generated/serde_json/JsonValue';
import type { ContextTurn } from './types.js';

export function compileContext(turns: ContextTurn[]): Extract<ResponseItem, { type: 'message' }>[] {
  return validateContextSelection(turns).flatMap(t => t.messages.map(m => {
    const item = m.role === 'user'
      ? { type: 'message' as const, role: 'user', content: [{ type: 'input_text' as const, text: m.text }] }
      : { type: 'message' as const, role: 'assistant', content: [{ type: 'output_text' as const, text: m.text }], phase: 'final_answer' as const };
    item satisfies JsonValue;
    return item;
  }));
}
