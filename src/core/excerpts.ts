import type { ContextMessage } from './types.js';

/** Offsets use JS / DOM UTF-16 code units. A range can only narrow one visible message. */
export interface MessageRange { messageIndex: number; start: number; end: number }
export interface OriginRange extends MessageRange { originalLength: number }

export function fullRanges(messages: readonly ContextMessage[]): MessageRange[] {
  return messages.map((m, messageIndex) => ({ messageIndex, start: 0, end: m.text.length }));
}

function safeBoundary(text: string, offset: number) {
  const code = text.charCodeAt(offset);
  return !(code >= 0xdc00 && code <= 0xdfff && /[\ud800-\udbff]/.test(text.charAt(offset - 1)));
}

/** Shared by the browser preview and the server compiler. Never accepts replacement text. */
export function extractMessages<T extends ContextMessage>(messages: readonly T[], selection?: readonly MessageRange[]): T[] {
  const ranges = selection ?? fullRanges(messages);
  if (!Array.isArray(ranges) || !ranges.length || ranges.length > messages.length) throw new Error('请选择要保留的问答原文。');
  let previous = -1;
  const result = ranges.map(range => {
    if (!range || typeof range !== 'object' || Object.keys(range).length !== 3) throw new Error('摘取范围格式无效。');
    const { messageIndex, start, end } = range;
    if (![messageIndex, start, end].every(Number.isSafeInteger) || messageIndex <= previous || !messages[messageIndex]) {
      throw new Error('摘取的消息必须按原顺序排列，且不能重复。');
    }
    previous = messageIndex;
    const message = messages[messageIndex];
    if (start < 0 || start >= end || end > message.text.length || !safeBoundary(message.text, start) || !safeBoundary(message.text, end)) {
      throw new Error('摘取范围超出原文或截断了字符。');
    }
    const text = message.text.slice(start, end);
    if (!text.trim()) throw new Error('摘取内容不能为空。');
    return { ...message, text };
  });
  if (result[0].role !== 'user' || !result.some(m => m.role === 'assistant')) throw new Error('每块至少保留一条提问和一条回答，提问在前。');
  return result;
}

/** Project child excerpts into the original turn, even when the parent was already trimmed. */
export function projectRanges(messages: readonly ContextMessage[], selection?: readonly MessageRange[], inherited?: readonly OriginRange[]): OriginRange[] {
  return (selection ?? fullRanges(messages)).map(({ messageIndex, start, end }) => {
    const parent = inherited?.[messageIndex];
    return {
      messageIndex: parent?.messageIndex ?? messageIndex,
      start: (parent?.start ?? 0) + start, end: (parent?.start ?? 0) + end,
      originalLength: parent?.originalLength ?? messages[messageIndex].text.length,
    };
  });
}
