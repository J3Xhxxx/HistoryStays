import type { MessageRange } from '../core/excerpts.js';

/** Browser contract: visible conversation text and provenance, independent of Harness SDK types. */
export interface SelectorSession {
  id: string;
  title: string;
  createdAt: number;
  testFixture?: boolean;
}
export type TimelineLinkKind = 'fork' | 'selection' | 'composition' | 'side' | 'rewind' | 'subagent';
export interface TimelineLink {
  sourceId: string;
  kind: TimelineLinkKind;
  /** Source Q numbers in target order. Repeats are intentional. Forks store only their inclusive cut. */
  indices: number[];
}
export interface TimelineEntry extends SelectorSession {
  links: TimelineLink[];
  status?: 'unavailable' | 'unknown-parent';
}
export interface ForkInput {
  requestId: string;
  previewId: string;
  blockId: string;
  title: string;
}

export interface SelectorBlock {
  id: string;
  chronology: number;
  time?: number;
  originThreadId: string;
  originTurnId: string;
  originIndex: number;
  provenance: 'native' | 'inherited';
  fingerprint: string;
  excerpted?: boolean;
  via?: { sourceId: string; chronology: number };
  userText: string;
  assistantText: string;
  messages: { role: 'user' | 'assistant'; text: string }[];
  issues: string[];
}

export interface SelectorPreview {
  sourceId: string;
  previewId: string;
  expiresAt: number;
  workspace: string;
  agentPreset?: string;
  blocks: SelectorBlock[];
}

export interface SelectorCreateInput {
  previewId: string;
  selectedIds: string[];
  requestId: string;
}

export const MAX_COMPOSITION_ITEMS = 10_000;
export const MAX_COMPOSITION_SOURCES = 50;
export const MAX_COMPOSITION_BYTES = 8 * 1024 * 1024;
export interface OrderedBlockRef {
  previewId: string;
  blockId: string;
  ranges?: MessageRange[];
}
export interface ComposeInput {
  requestId: string;
  workspacePreviewId: string;
  title: string;
  items: OrderedBlockRef[];
}

export interface SelectorResultInput {
  previewId: string;
  requestId: string;
}

export interface SelectorCreated {
  targetId: string;
  sourceId: string;
  selectedChronology: number[];
  orderedSourceIds?: string[];
}

export type SelectorErrorCode = 'INVALID_INPUT' | 'PREVIEW_UNAVAILABLE' | 'PREVIEW_USED' | 'UNAUTHORIZED'
  | 'UNAVAILABLE_BLOCKS' | 'STALE_SOURCE' | 'WRITE_UNCONFIRMED' | 'CREATE_FAILED'
  | 'DISPOSED' | 'TOO_MANY_PREVIEWS' | 'CANCELLED' | 'READ_FAILED' | 'RESULT_UNKNOWN';

export interface SelectorFailure {
  code: SelectorErrorCode;
  message: string;
  targetId?: string;
}
