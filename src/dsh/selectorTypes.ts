/** Browser contract: visible conversation text and provenance, independent of Harness SDK types. */
export interface SelectorSession {
  id: string;
  title: string;
  createdAt: number;
}

export interface SelectorBlock {
  id: string;
  chronology: number;
  originThreadId: string;
  originTurnId: string;
  originIndex: number;
  provenance: 'native' | 'inherited';
  userText: string;
  assistantText: string;
  messages: { role: 'user' | 'assistant'; text: string }[];
  issues: string[];
}

export interface SelectorPreview {
  sourceId: string;
  previewId: string;
  expiresAt: number;
  blocks: SelectorBlock[];
}

export interface SelectorCreateInput {
  previewId: string;
  selectedIds: string[];
  requestId: string;
}

export interface SelectorResultInput {
  previewId: string;
  requestId: string;
}

export interface SelectorCreated {
  targetId: string;
  sourceId: string;
  selectedChronology: number[];
}

export type SelectorErrorCode = 'INVALID_INPUT' | 'PREVIEW_UNAVAILABLE' | 'PREVIEW_USED'
  | 'UNAVAILABLE_BLOCKS' | 'STALE_SOURCE' | 'WRITE_UNCONFIRMED' | 'CREATE_FAILED'
  | 'DISPOSED' | 'TOO_MANY_PREVIEWS' | 'CANCELLED' | 'READ_FAILED' | 'RESULT_UNKNOWN';

export interface SelectorFailure {
  code: SelectorErrorCode;
  message: string;
  targetId?: string;
}
