/** Provider-neutral, visible conversation text. No SDK types cross this boundary. */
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
