import type { Turn } from '../../generated/v2/Turn';

export interface ContextMessage { role: 'user' | 'assistant'; text: string }
export interface ContextTurn {
  sourceThreadId: string;
  turnId: string;
  index: number;
  userText: string;
  assistantText: string;
  messages: ContextMessage[];
  selected: boolean;
  issues: string[];
}

export function normalizeTurn(sourceThreadId: string, turn: Turn, index: number): ContextTurn {
  if (!turn || typeof turn.id !== 'string' || !Array.isArray(turn.items)) throw new Error('Malformed turn response');
  const messages: ContextMessage[] = [];
  const issues: string[] = [];
  if (turn.status !== 'completed') issues.push(`Turn is ${turn.status}`);
  if (turn.itemsView && turn.itemsView !== 'full') issues.push('Turn items are not fully loaded');
  for (const item of turn.items) {
    if (!item || typeof item.type !== 'string') throw new Error('Malformed thread item');
    if (item.type === 'userMessage') {
      if (!Array.isArray(item.content)) throw new Error('Malformed user message');
      const parts: string[] = [];
      for (const input of item.content) {
        if (input.type === 'text') {
          if (typeof input.text !== 'string') throw new Error('Malformed text input');
          parts.push(input.text);
        }
      }
      const text = parts.join('\n');
      if (text.trim()) messages.push({ role: 'user', text });
    } else if (item.type === 'agentMessage' && item.phase !== 'commentary') {
      if (typeof item.text !== 'string') throw new Error('Malformed agent message');
      if (item.text.trim()) messages.push({ role: 'assistant', text: item.text });
    }
  }
  const userText = messages.filter(m => m.role === 'user').map(m => m.text).join('\n\n');
  const assistantText = messages.filter(m => m.role === 'assistant').map(m => m.text).join('\n\n');
  if (!userText.trim()) issues.push('No usable user text');
  if (!assistantText.trim()) issues.push('No final assistant text');
  if (messages[0]?.role !== 'user') issues.push('Turn does not begin with a user message');
  return { sourceThreadId, turnId: turn.id, index, userText, assistantText, messages, issues, selected: false };
}
