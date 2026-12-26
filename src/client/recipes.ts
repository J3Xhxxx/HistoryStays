import { checkSize, emptyBoard, sourceIds, type Board, type Piece } from './board.js';
import type { MessageRange } from '../core/excerpts.js';

export interface Recipe {
  version: 1;
  id: string;
  name: string;
  savedAt: number;
  board: Board;
}
export interface Draft {
  version: 1;
  board: Board;
  title: string;
  receipt?: { previewId: string; requestId: string; targetId?: string; uncertainId?: string };
}
export const draftKey = 'historystays:composer:draft:1';
const prefix = 'historystays:composer:recipe:1:';
const validId = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.length <= 512 && !/[\u0000-\u001f\u007f]/.test(s);
const hash = (s: string) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const validIndex = (n: number) => Number.isSafeInteger(n) && n >= 0;
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('编排数据不完整或版本不兼容，原会话未受影响。');
}
function cleanPiece(p: Piece): Piece {
  check(p && hash(p.id) && hash(p.fingerprint) && validIndex(p.chronology));
  const piece: Piece = { id: p.id, fingerprint: p.fingerprint, chronology: p.chronology };
  if (p.ranges !== undefined) {
    check(Array.isArray(p.ranges) && p.ranges.length >= 2);
    let previous = -1;
    piece.ranges = p.ranges.map((r: MessageRange) => {
      check(r && validIndex(r.messageIndex) && r.messageIndex > previous && validIndex(r.start) && validIndex(r.end) && r.end > r.start);
      previous = r.messageIndex;
      return { messageIndex: r.messageIndex, start: r.start, end: r.end };
    });
  }
  return piece;
}

/** Whitelist the reference fields on both read and write. Never serialize a preview or message. */
export function cleanBoard(board: Board): Board {
  check(board && Array.isArray(board.cards) && typeof board.workspaceId === 'string');
  const seen = new Set<string>();
  const cards = board.cards.map(c => {
    check(c && validId(c.key) && !seen.has(c.key) && validId(c.sourceId) && Array.isArray(c.pieces) && c.pieces.length > 0);
    seen.add(c.key);
    return { key: c.key, sourceId: c.sourceId, pieces: c.pieces.map(cleanPiece) };
  });
  if (board.sourceOrder) check(Array.isArray(board.sourceOrder) && board.sourceOrder.every(validId)
    && board.sourceOrder.length === new Set(board.sourceOrder).size && board.sourceOrder.every(id => cards.some(c => c.sourceId === id)));
  const copy = { cards, workspaceId: board.workspaceId, sourceOrder: sourceIds(board) };
  checkSize(copy);
  check(cards.length ? sourceIds(copy).includes(board.workspaceId) : board.workspaceId === '');
  return copy;
}

export function readDraft(raw: string | null): Draft {
  if (!raw) return { version: 1, board: emptyBoard(), title: '' };
  const d = JSON.parse(raw) as Draft;
  check(d && d.version === 1 && typeof d.title === 'string' && d.title.length <= 240);
  const draft: Draft = { version: 1, board: cleanBoard(d.board), title: d.title };
  const r = d.receipt;
  if (r) {
    check(validId(r.previewId) && validId(r.requestId));
    check(!r.targetId || validId(r.targetId));
    check(!r.uncertainId || validId(r.uncertainId));
    draft.receipt = { previewId: r.previewId, requestId: r.requestId,
      ...(r.targetId ? { targetId: r.targetId } : {}), ...(r.uncertainId ? { uncertainId: r.uncertainId } : {}) };
  }
  return draft;
}
export function newRecipe(name: string, board: Board): Recipe {
  check(validId(name) && name.trim().length <= 80 && board.cards.length);
  return { version: 1, id: crypto.randomUUID(), name: name.trim(), savedAt: Date.now(), board: cleanBoard(board) };
}
export function readRecipe(raw: string): Recipe {
  const r = JSON.parse(raw) as Recipe;
  check(r && r.version === 1 && validId(r.id) && validId(r.name) && r.name.length <= 80 && validIndex(r.savedAt));
  const board = cleanBoard(r.board);
  check(board.cards.length);
  return { version: 1, id: r.id, name: r.name, savedAt: r.savedAt, board };
}

export function listRecipes(storage: Storage) {
  const recipes: Recipe[] = [];
  let damaged = 0;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const recipe = readRecipe(storage.getItem(key)!);
      check(key === prefix + recipe.id);
      recipes.push(recipe);
    } catch { damaged++; }
  }
  return { recipes: recipes.sort((a, b) => b.savedAt - a.savedAt), damaged };
}
export function saveRecipe(storage: Storage, recipe: Recipe) {
  const key = prefix + recipe.id;
  if (storage.getItem(key) !== null) throw new Error('该方案已存在，请另存为新方案。');
  storage.setItem(key, JSON.stringify(readRecipe(JSON.stringify(recipe))));
}
export function removeRecipe(storage: Storage, recipe: Recipe) {
  const key = prefix + recipe.id;
  const previous = storage.getItem(key);
  if (previous === null || JSON.stringify(readRecipe(previous)) !== JSON.stringify(recipe)) throw new Error('方案已经变化，请重新打开列表。');
  storage.removeItem(key);
}
