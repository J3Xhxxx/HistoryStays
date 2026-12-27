import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { MessageRange } from '../core/excerpts.js';
import type { SelectorBlock } from '../dsh/selectorTypes.js';
import { UiError, type SelectorApi } from './api.js';
import { buildRequest, cardsFor, editHistory, emptyBoard, makeCard, pageStart, pieceOf, resolveBoard, sourceIds, startHistory,
  totalPieces, type Card, type Edit, type ResolvedCard } from './board.js';
import { BoardPane, CardContents, type Drag } from './BoardPane.js';
import { Glyph, shortId } from './controls.js';
import { ExcerptDialog } from './ExcerptDialog.js';
import { LibraryDialog } from './LibraryDialog.js';
import { draftKey, readDraft, type Draft, type Recipe } from './recipes.js';
import { ReviewDialog } from './ReviewDialog.js';
import { SourcePane } from './SourcePane.js';
import { useSources } from './useSources.js';
import type { SourceNavigation, SourceRequest } from './navigation.js';

type Dialog = { kind: 'library' } | { kind: 'review' } | { kind: 'inspect'; row: ResolvedCard }
  | { kind: 'excerpt'; block: SelectorBlock; sourceId: string; key?: string; ranges?: MessageRange[] }
  | { kind: 'unconfirmed' };
type Receipt = NonNullable<Draft['receipt']>;
function initialDraft(): { draft: Draft; warning: string } {
  try { return { draft: readDraft(window.sessionStorage.getItem(draftKey)), warning: '' }; }
  catch { return { draft: { version: 1, board: emptyBoard(), title: '' }, warning: '草稿损坏或存储不可用。当前改动仅在本次编排中保留。' }; }
}
function readable(error: unknown) { return error instanceof Error ? error.message : '连接中断，请检查会话列表。'; }

export function Composer({ api, onBusy, navigation, request: linkedSource }: {
  api: SelectorApi; onBusy: (busy: boolean) => void; navigation: SourceNavigation; request?: SourceRequest;
}) {
  const [initial] = useState(initialDraft);
  const [history, setHistory] = useState(() => startHistory(initial.draft.board));
  const [title, setTitle] = useState(initial.draft.title);
  const [receipt, setReceipt] = useState<Receipt | undefined>(initial.draft.receipt);
  const [persistenceError, setPersistenceError] = useState(initial.warning);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dialog, setDialog] = useState<Dialog>();
  const [status, setStatus] = useState('');
  const [staged, setStaged] = useState(0);
  const [boardIndex, setBoardIndex] = useState(0);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [locate, setLocate] = useState<{ sourceId: string; chronology: number }>();
  const [invalidated, setInvalidated] = useState(false);
  const [smallPane, setSmallPane] = useState<'source' | 'board'>('source');
  const [now, setNow] = useState(Date.now);
  const boardEl = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  const { board } = history;
  const ids = useMemo(() => sourceIds(board), [board]);
  const sources = useSources(api, ids);
  const { views, sourceId, sessions, verifying } = sources;
  const names = useMemo(() => new Map(sessions.map(s => [s.id, s.title])), [sessions]);
  const counters = useMemo(() => {
    const counts = new Map<string, number>();
    for (const card of board.cards) counts.set(card.sourceId, (counts.get(card.sourceId) ?? 0) + card.pieces.length);
    return counts;
  }, [board]);
  const content = useMemo(() => resolveBoard(board, views), [board, views]);
  const copies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const card of board.cards) {
      if (card.sourceId !== sourceId) continue;
      for (const p of card.pieces) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
    }
    return counts;
  }, [board, sourceId]);
  const expired = ids.some(id => (views.get(id)?.expiresAt ?? Infinity) <= now);
  const busy = working || verifying || importing;
  const locked = busy || !!receipt;
  const needsCheck = invalidated || expired || !!content.problem;
  const problem = content.problem || (invalidated ? '请重新核对来源，确认原文后再创建。' : expired ? '预览已过期，请重新核对来源。' : '');
  const loading = sources.loading;
  const notify = useCallback((message: string) => { setStatus(message); setError(''); }, []);
  const persist = useCallback((data: Draft) => {
    if (initial.warning) return;
    try { window.sessionStorage.setItem(draftKey, JSON.stringify(data)); }
    catch { setPersistenceError('无法保存临时草稿。离开页面前可尝试「我的方案」。'); }
  }, [initial]);
  useEffect(() => { persist({ version: 1, board, title, receipt }); }, [board, title, receipt, persist]);
  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => { mounted.current = false; clearInterval(timer); };
  }, []);
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  useEffect(() => {
    if (!linkedSource || busy || dialog || !navigation.consume(linkedSource)) return;
    setSmallPane('source');
    setLocate(linkedSource.chronology === undefined ? undefined : { sourceId: linkedSource.id, chronology: linkedSource.chronology });
    void sources.refresh();
    void sources.choose(linkedSource.id);
  }, [linkedSource, navigation, busy, dialog, sources.choose, sources.refresh]);
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 3400);
    return () => clearTimeout(timer);
  }, [status]);

  function edit(action: Edit) {
    if (locked || pending.current) return false;
    try {
      const next = editHistory(history, action);
      if (next === history) return false;
      setHistory(next);
      const message = {
        insert: '已加入编排', undo: '已撤销', redo: '已重做', split: '已拆分为独立问答',
        remove: '已移出编排', duplicate: '已复制积木', trim: '已更新摘取范围',
        clear: '已清空编排，可撤销', move: '已调整顺序', workspace: '已更新工作区', replace: '已载入方案',
      }[action.type];
      notify(message);
      if (action.type === 'replace' || action.type === 'clear') setBoardIndex(0);
      if (action.type === 'move') setBoardIndex(action.to);
      if (action.type === 'insert' || action.type === 'duplicate' || action.type === 'split') {
        const target = action.type === 'insert' ? next.board.cards.indexOf(action.cards[0])
          : history.board.cards.findIndex(c => c.key === action.key) + (action.type === 'duplicate' ? 1 : 0);
        setBoardIndex(target);
        const local = target - pageStart(target, next.board.cards.length);
        requestAnimationFrame(() => boardEl.current?.querySelectorAll('[data-hc-row]')[local]?.scrollIntoView({ block: 'nearest' }));
      }
      return true;
    } catch (e) { setError(readable(e)); return false; }
  }
  function startDrag(e: React.DragEvent, value: Drag) {
    if (locked || (value.kind === 'add' && !value.cards.length)) { e.preventDefault(); return; }
    e.dataTransfer.effectAllowed = value.kind === 'move' ? 'move' : 'copy';
    // Keep conversation text out of the OS drag payload.
    e.dataTransfer.setData('application/x-historystays', 'block');
    const image = e.currentTarget.closest('article');
    if (image) e.dataTransfer.setDragImage(image, 20, 20);
    setDrag(value);
  }
  function add(cards: Card[]) {
    const changed = edit({ type: 'insert', cards });
    if (changed) notify('已加入 ' + cards.reduce((n, c) => n + c.pieces.length, 0) + ' 轮问答');
    return changed;
  }
  async function addSession(id: string, at: number) {
    if (locked || pending.current) return;
    pending.current = true; setImporting(true);
    try {
      const view = await sources.readGroup(id);
      if (!mounted.current) return;
      const cards = cardsFor(id, view.blocks, true);
      if (!cards.length) throw new Error('这个会话没有可用的完整问答。');
      const skipped = view.blocks.length - cards[0].pieces.length;
      pending.current = false;
      if (edit({ type: 'insert', cards, at })) {
        notify('已整组加入 ' + cards[0].pieces.length + ' 轮' + (skipped ? '，已跳过 ' + skipped + ' 轮不可用问答' : ''));
      }
    } catch (e) { if (mounted.current) setError(readable(e)); }
    finally { pending.current = false; if (mounted.current) setImporting(false); }
  }
  function applyExcerpt(ranges?: MessageRange[]) {
    if (dialog?.kind !== 'excerpt') return;
    const changed = dialog.key ? edit({ type: 'trim', key: dialog.key, ranges })
      : add([makeCard(dialog.sourceId, [pieceOf(dialog.block, ranges)])]);
    if (changed) setDialog(undefined);
  }
  async function verify(list = ids) {
    if (pending.current || verifying) return;
    setError(''); setStatus('');
    const ok = await sources.verify(list);
    if (!mounted.current) return;
    setNow(Date.now()); setInvalidated(false);
    if (!ok) setError('部分来源无法读取，已保留原有编排。请检查标出的积木。');
    else notify('已重新读取来源');
  }
  function load(recipe: Recipe, append: boolean) {
    const cards = recipe.board.cards.map(c => makeCard(c.sourceId, c.pieces));
    const next = append ? { workspaceId: board.workspaceId || recipe.board.workspaceId, cards: [...board.cards, ...cards],
      sourceOrder: [...new Set([...ids, ...sourceIds(recipe.board)])] } : { ...recipe.board, cards };
    setDialog(undefined);
    if (edit({ type: 'replace', board: next })) {
      setSmallPane('board');
      void verify(sourceIds(next));
    }
  }
  function saveReceipt(next?: Receipt) {
    // Persist the read-only recovery key before the request can leave this tab.
    persist({ version: 1, board, title, receipt: next });
    if (mounted.current) setReceipt(next);
  }
  async function open(id: string) {
    try { await api.openSession(id); }
    catch { if (mounted.current) setError('会话已创建，但自动打开失败。请点击「打开新会话」重新导航。'); }
  }
  async function create() {
    if (locked || pending.current || !board.cards.length || loading) return;
    if (needsCheck) { setDialog(undefined); return; }
    if (ids.some(id => (views.get(id)?.expiresAt ?? 0) <= Date.now())) {
      setNow(Date.now()); setDialog(undefined); return;
    }
    let request;
    try { request = buildRequest(board, views, title, crypto.randomUUID()); }
    catch (e) { setError(readable(e)); setDialog(undefined); return; }
    const r = { previewId: request.workspacePreviewId, requestId: request.requestId };
    pending.current = true; setWorking(true); saveReceipt(r); setError('');
    try {
      const result = await api.compose(request);
      if (!mounted.current) return;
      saveReceipt({ ...r, targetId: result.targetId }); setDialog(undefined);
      await open(result.targetId);
    } catch (e) {
      if (!mounted.current) return;
      setDialog(undefined);
      if (e instanceof UiError && ['STALE_SOURCE', 'CREATE_FAILED', 'INVALID_INPUT', 'UNAVAILABLE_BLOCKS', 'PREVIEW_UNAVAILABLE'].includes(e.code)) {
        saveReceipt(undefined); setInvalidated(true);
      } else if (e instanceof UiError && e.targetId) saveReceipt({ ...r, uncertainId: e.targetId });
      setError(readable(e));
    } finally { pending.current = false; if (mounted.current) setWorking(false); }
  }
  async function lookup() {
    if (!receipt || receipt.targetId || pending.current) return;
    pending.current = true; setWorking(true); setError('');
    try {
      const result = await api.result({ previewId: receipt.previewId, requestId: receipt.requestId });
      if (mounted.current) saveReceipt({ ...receipt, targetId: result.targetId });
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof UiError && e.targetId) saveReceipt({ ...receipt, uncertainId: e.targetId });
      setError(e instanceof UiError && e.code === 'RESULT_UNKNOWN' ? '已无法查询上次回执。请先在 DSH 会话列表检查结果。' : readable(e));
    } finally { pending.current = false; if (mounted.current) setWorking(false); }
  }
  function resumeEditing() {
    setDialog(undefined); saveReceipt(undefined); setInvalidated(true);
    void verify(ids);
  }
  function newBoard() {
    if (pending.current || busy || !receipt?.targetId) return;
    setHistory(editHistory(history, { type: 'clear' })); setTitle(''); setReceipt(undefined);
    setInvalidated(false); setSmallPane('source'); setLocate(undefined); setDrag(null); setBoardIndex(0);
    void sources.choose(''); void sources.refresh(); notify('已开始新编排');
  }
  function handleKey(e: React.KeyboardEvent) {
    if (locked || dialog || !(e.ctrlKey || e.metaKey) || e.altKey || e.nativeEvent.isComposing) return;
    if ((e.target as Element).closest('input, textarea, select, [contenteditable=true]')) return;
    const key = e.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      e.preventDefault(); e.stopPropagation(); edit({ type: key === 'y' || e.shiftKey ? 'redo' : 'undo' });
    }
  }
  const sourceProps = {
    timeline: (id: string) => navigation.select(id, 'timeline'),
    sessions, names, added: counters, copies, onStaged: setStaged, sourceIds: ids, sourceId, locate, view: loading ? undefined : views.get(sourceId),
    loading, listing: sources.listing, readError: sources.readError, locked, add,
    refresh: () => void sources.refresh(), choose: (id: string) => { setLocate(undefined); void sources.choose(id); },
    excerpt: (block: SelectorBlock) => setDialog({ kind: 'excerpt', block, sourceId }),
    drag: (event: React.DragEvent, cards: Card[]) => startDrag(event, { kind: 'add', cards }), endDrag: () => setDrag(null),
    dragSession: (event: React.DragEvent, id: string) => startDrag(event, { kind: 'session', id }),
  };
  return <div className="hc-composer" onKeyDown={handleKey} data-pane={smallPane}>
    <div className="hc-subbar">
      <div className="hc-wide-intro">{sourceId ? '选取问答，或直接拖入编排区。切换会话会保留已加入的积木。' : '点击会话挑选问答，或直接拖入整段对话。'}</div>
      <div className="hc-pane-switch">
        <button aria-pressed={smallPane === 'source'} onClick={() => setSmallPane('source')}>素材</button>
        <button aria-pressed={smallPane === 'board'} onClick={() => setSmallPane('board')}>编排 · {board.cards.length}</button>
      </div>
      <Button size="sm" aria-label="我的方案" variant="outline" icon={<Glyph name="save" size={15} />} disabled={locked} onClick={() => setDialog({ kind: 'library' })}>我的方案</Button>
    </div>
    {(error || persistenceError || sources.listError) && <div role="alert" className="hc-notice hc-alert">
      <span>{[error, persistenceError, sources.listError].filter(Boolean).join(' ')}</span>
      {error && <button onClick={() => setError('')}>关闭</button>}
    </div>}
    {receipt && !working && <div className="hc-notice" role="status">
      {receipt.targetId ? <>
        <span>已创建新会话 · <code title={receipt.targetId}>{shortId(receipt.targetId)}</code></span>
        <Button size="sm" variant="primary" onClick={() => void open(receipt.targetId!)}>打开新会话</Button>
        <Button size="sm" onClick={() => navigation.select(receipt.targetId!, 'timeline')}>查看时间线</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={resumeEditing}>继续编辑</Button>
        <Button size="sm" disabled={busy} onClick={newBoard}>新建编排</Button>
      </> : <>
        <span>创建结果未确认。请先查询，避免重复创建。{receipt.uncertainId && <code>{receipt.uncertainId}</code>}</span>
        <Button size="sm" variant="outline" onClick={() => void lookup()}>查询上次创建结果</Button>
        {receipt.uncertainId && <Button size="sm" onClick={() => void open(receipt.uncertainId!)}>检查目标会话</Button>}
        <Button size="sm" onClick={() => setDialog({ kind: 'unconfirmed' })}>已检查会话列表</Button>
      </>}
    </div>}
    <div className="hc-columns">
      <SourcePane {...sourceProps} />
      <BoardPane history={history} resolved={content.resolved} sourceIds={ids} names={names} locked={locked}
        start={pageStart(boardIndex, board.cards.length)} onPage={setBoardIndex}
        focusBoard={boardEl} drag={drag} startDrag={startDrag} endDrag={() => setDrag(null)} edit={edit}
        verify={() => void verify()} inspect={row => setDialog({ kind: 'inspect', row })}
        excerpt={row => setDialog({ kind: 'excerpt', sourceId: row.card.sourceId, key: row.card.key, block: row.pieces[0].block, ranges: row.pieces[0].piece.ranges })}
        dropSession={(id, at) => void addSession(id, at)}
        reveal={card => {
          setLocate({ sourceId: card.sourceId, chronology: card.pieces[0].chronology });
          setSmallPane('source'); void sources.choose(card.sourceId);
        }} />
    </div>
    <footer className="hc-footer">
      <div className="hc-footer-text" aria-live="polite">
        <strong>{board.cards.length ? totalPieces(board) + ' 轮问答 · ' + ids.length + ' 个来源' + (content.problem ? '' : ' · ' + content.characters.toLocaleString() + ' 字符') : '尚未加入问答'}</strong>
        <p className={problem && !busy && !receipt ? 'hc-warning' : 'hc-hint'}>{working ? '正在确认创建结果…' : importing ? '正在读取整段会话…' : verifying ? '正在核对来源…'
          : receipt ? '只有新会话会收到这些问答。' : problem || (staged ? '还有 ' + staged + ' 轮仅勾选，尚未加入编排。' : status || '新会话只继承编排中的问答，原会话保持不变。')}</p>
      </div>
      {needsCheck && !receipt && !!ids.length && <Button disabled={busy} variant="outline" size="sm" onClick={() => void verify()}>核对来源</Button>}
      <Button variant="primary" aria-label="预览并创建" icon={<Glyph name="eye" />} disabled={locked || loading || needsCheck || !board.cards.length}
        onClick={() => setDialog({ kind: 'review' })}>预览并创建</Button>
    </footer>
    {dialog?.kind === 'excerpt' && <ExcerptDialog block={dialog.block} ranges={dialog.ranges} editing={!!dialog.key} onApply={applyExcerpt} onClose={() => setDialog(undefined)} />}
    {dialog?.kind === 'review' && <ReviewDialog board={board} views={views} content={content} names={names} staged={staged}
      title={title} busy={working} onTitle={setTitle} onWorkspace={sourceId => edit({ type: 'workspace', sourceId })}
      onCreate={() => void create()} onClose={() => setDialog(undefined)} />}
    {dialog?.kind === 'library' && <LibraryDialog board={board} onClose={() => setDialog(undefined)} onLoad={load}
      onSaved={name => { setDialog(undefined); notify('已保存方案「' + name + '」'); }} />}
    {dialog?.kind === 'inspect' && <Modal open title="积木内容" closeLabel="关闭" className="hc-modal" contentClassName="hc-modal-content" onClose={() => setDialog(undefined)}>
      <div className="hc-dialog-inner"><CardContents row={dialog.row} /></div>
    </Modal>}
    {dialog?.kind === 'unconfirmed' && <Modal open title="保留编排并继续编辑？" closeLabel="取消" onClose={() => setDialog(undefined)}
      description="上一次创建可能已经成功。继续后将无法从这里找回上次回执，请确认已检查会话列表。此操作不会再次创建会话。"
      footer={<><Button onClick={() => setDialog(undefined)}>取消</Button><Button variant="primary" onClick={resumeEditing}>继续编辑</Button></>} />}
  </div>;
}
