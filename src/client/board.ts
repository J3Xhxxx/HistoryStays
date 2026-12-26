import { extractMessages, type MessageRange } from '../core/excerpts.js';
import { MAX_COMPOSITION_BYTES, MAX_COMPOSITION_ITEMS, MAX_COMPOSITION_SOURCES,
  type ComposeInput, type SelectorBlock, type SelectorPreview } from '../dsh/selectorTypes.js';

/** Persist references and content fingerprints only. No text, workspace paths or server capabilities. */
export interface Piece {
  id: string;
  fingerprint: string;
  chronology: number;
  ranges?: MessageRange[];
}
export interface Card { key: string; sourceId: string; pieces: Piece[] }
export interface Board { workspaceId: string; cards: Card[]; sourceOrder?: string[] }
export interface History { past: Board[]; board: Board; future: Board[] }
export const PAGE_SIZE = 50;
export function pageStart(index: number, size: number) {
  const bounded = Math.max(0, Math.min(index, size - 1));
  return Math.floor(bounded / PAGE_SIZE) * PAGE_SIZE;
}
export type Edit =
  | { type: 'insert'; cards: Card[]; at?: number }
  | { type: 'move'; key: string; to: number }
  | { type: 'remove' | 'duplicate' | 'split'; key: string }
  | { type: 'trim'; key: string; ranges?: MessageRange[] }
  | { type: 'workspace'; sourceId: string }
  | { type: 'replace'; board: Board }
  | { type: 'clear' } | { type: 'undo' } | { type: 'redo' };

export function emptyBoard(): Board { return { workspaceId: '', cards: [] }; }
export function startHistory(board = emptyBoard()): History { return { past: [], board, future: [] }; }
/** Session letters follow first admission. Dragging a card to the top must not relabel the board. */
export function sourceIds(board: Board) {
  const ids = new Set(board.cards.map(c => c.sourceId));
  const known = (board.sourceOrder ?? []).filter(id => ids.delete(id));
  return [...known, ...ids];
}
export function sourceLetter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : 'A' + String.fromCharCode(65 + index - 26);
}
export const totalPieces = (board: Board) => board.cards.reduce((sum, c) => sum + c.pieces.length, 0);
export function pieceOf(b: SelectorBlock, ranges?: MessageRange[]): Piece {
  return { id: b.id, fingerprint: b.fingerprint, chronology: b.chronology, ...(ranges ? { ranges } : {}) };
}
export function makeCard(sourceId: string, pieces: Piece[]): Card {
  return { key: crypto.randomUUID(), sourceId, pieces };
}
export function cardsFor(sourceId: string, blocks: readonly SelectorBlock[], group: boolean) {
  const pieces = blocks.filter(b => !b.issues.length).map(b => pieceOf(b));
  return group && pieces.length ? [makeCard(sourceId, pieces)] : pieces.map(p => makeCard(sourceId, [p]));
}
export function checkSize(board: Board) {
  if (totalPieces(board) > MAX_COMPOSITION_ITEMS) throw new Error('一个上下文最多加入 ' + MAX_COMPOSITION_ITEMS + ' 轮问答。');
  if (sourceIds(board).length > MAX_COMPOSITION_SOURCES) throw new Error('一个上下文最多组合 ' + MAX_COMPOSITION_SOURCES + ' 个来源。');
}

/** Insertion boundaries are measured in the old board, move targets in the new one. */
export function dropIndex(from: number, boundary: number) {
  return from >= 0 && from < boundary ? boundary - 1 : boundary;
}

function editBoard(board: Board, edit: Exclude<Edit, { type: 'clear' | 'undo' | 'redo' }>): Board {
  if (edit.type === 'replace') return edit.board;
  if (edit.type === 'workspace') return board.workspaceId === edit.sourceId || !board.cards.some(c => c.sourceId === edit.sourceId)
    ? board : { ...board, workspaceId: edit.sourceId };
  const cards = [...board.cards];
  if (edit.type === 'insert') {
    if (!edit.cards.length) return board;
    cards.splice(Math.max(0, edit.at ?? cards.length), 0, ...edit.cards);
  } else {
    const i = cards.findIndex(c => c.key === edit.key);
    if (i < 0) return board;
    const card = cards[i];
    switch (edit.type) {
      case 'move': {
        const j = Math.max(0, Math.min(edit.to, cards.length - 1));
        if (i === j) return board;
        cards.splice(i, 1); cards.splice(j, 0, card); break;
      }
      case 'remove': cards.splice(i, 1); break;
      case 'duplicate': cards.splice(i + 1, 0, makeCard(card.sourceId, card.pieces)); break;
      case 'split':
        if (card.pieces.length < 2) return board;
        cards.splice(i, 1, ...card.pieces.map(p => makeCard(card.sourceId, [p]))); break;
      case 'trim': {
        if (card.pieces.length !== 1) return board;
        const { ranges: _, ...piece } = card.pieces[0];
        cards[i] = { ...card, pieces: [{ ...piece, ...(edit.ranges ? { ranges: edit.ranges } : {}) }] };
        break;
      }
    }
  }
  const sourceOrder = sourceIds({ cards, workspaceId: '', sourceOrder: sourceIds(board) });
  return { cards, sourceOrder, workspaceId: sourceOrder.includes(board.workspaceId) ? board.workspaceId : (sourceOrder[0] ?? '') };
}
export function editHistory(history: History, edit: Edit): History {
  const { past, board, future } = history;
  if (edit.type === 'undo') return past.length ? { past: past.slice(0, -1), board: past.at(-1)!, future: [board, ...future] } : history;
  if (edit.type === 'redo') return future.length ? { past: [...past, board], board: future[0], future: future.slice(1) } : history;
  const next = edit.type === 'clear' ? (board.cards.length ? emptyBoard() : board) : editBoard(board, edit);
  if (next === board) return history;
  checkSize(next);
  return { past: [...past.slice(-49), board], board: next, future: [] };
}

export type View = SelectorPreview & { byId: ReadonlyMap<string, SelectorBlock> };
export const indexView = (p: SelectorPreview): View => ({ ...p, byId: new Map(p.blocks.map(b => [b.id, b])) });
export type Views = ReadonlyMap<string, View>;
export interface ResolvedPiece {
  sourceId: string;
  piece: Piece;
  block: SelectorBlock;
  messages: SelectorBlock['messages'];
  repeatOf?: number;
}
export interface ResolvedCard { card: Card; pieces: ResolvedPiece[]; problem?: string }
export function resolveCard(card: Card, view?: View): ResolvedCard {
  if (!view || view.sourceId !== card.sourceId) return { card, pieces: [], problem: '来源尚未读取或已不可用。' };
  const pieces: ResolvedPiece[] = [];
  for (const piece of card.pieces) {
    const block = view.byId.get(piece.id);
    if (!block || block.fingerprint !== piece.fingerprint || block.chronology !== piece.chronology || block.issues.length) {
      return { card, pieces: [], problem: 'Q' + piece.chronology + ' 已变化或不可用。请从来源重新加入，或移除此块。' };
    }
    try { pieces.push({ sourceId: card.sourceId, piece, block, messages: extractMessages(block.messages, piece.ranges) }); }
    catch { return { card, pieces: [], problem: '摘取范围无效。请重新加入这轮问答。' }; }
  }
  return { card, pieces };
}
export function resolveBoard(board: Board, views: Views) {
  const resolved = board.cards.map(c => resolveCard(c, views.get(c.sourceId)));
  const turns = resolved.flatMap(c => c.pieces);
  const messages = turns.flatMap(t => t.messages);
  // Annotate exact reuses of this source + range. Equal text alone is never a reason to erase a turn.
  const seen = new Map<string, number>();
  turns.forEach((turn, i) => {
    const key = JSON.stringify([turn.block.fingerprint, turn.piece.ranges ?? []]);
    const first = seen.get(key);
    if (first !== undefined) turn.repeatOf = first;
    else seen.set(key, i + 1);
  });
  const repeats = turns.length - seen.size;
  const sizes = new Map<string, number>();
  const encoder = new TextEncoder();
  let characters = 0; let bytes = 0;
  for (const { text } of messages) {
    const length = sizes.get(text) ?? encoder.encode(text).byteLength;
    sizes.set(text, length); bytes += length; characters += text.length;
  }
  const problem = resolved.find(c => c.problem)?.problem ??
    (bytes > MAX_COMPOSITION_BYTES || messages.length > MAX_COMPOSITION_ITEMS * 4 ? '上下文过大，请缩短摘取范围或移除部分积木。' : undefined);
  return { resolved, turns, messages, characters, bytes, repeats, problem };
}

export function buildRequest(board: Board, views: Views, title: string, requestId: string): ComposeInput {
  checkSize(board);
  const preview = resolveBoard(board, views);
  if (preview.problem || !preview.turns.length) throw new Error(preview.problem || '请先加入问答积木。');
  const workspace = views.get(board.workspaceId);
  if (!workspace || !board.cards.some(c => c.sourceId === workspace.sourceId)) throw new Error('选择新会话工作区。');
  const items = board.cards.flatMap(c => c.pieces.map(piece => ({
    previewId: views.get(c.sourceId)!.previewId, blockId: piece.id, ...(piece.ranges ? { ranges: piece.ranges } : {}),
  })));
  return { items, title: title.trim().replace(/\s+/gu, ' '), workspacePreviewId: workspace.previewId, requestId };
}

/** HTML textareas normalize CRLF. Translate browser selections back to exact source offsets. */
export function sourceOffset(text: string, offset: number) {
  let i = 0;
  for (let n = 0; n < offset && i < text.length; n++) {
    if (text[i] === '\r' && text[i + 1] === '\n') i++;
    i++;
  }
  return i;
}
