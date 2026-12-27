import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Input, IconGitBranchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { SelectorBlock, SelectorSession } from '../dsh/selectorTypes.js';
import { cardsFor, sourceLetter, type Card, type View } from './board.js';
import { compact, Glyph, Origin, shortId, Tool, Transcript, unavailableReason } from './controls.js';

interface Props {
  sessions: SelectorSession[];
  names: ReadonlyMap<string, string>;
  added: ReadonlyMap<string, number>;
  copies: ReadonlyMap<string, number>;
  onStaged: (count: number) => void;
  sourceIds: string[];
  locate?: { sourceId: string; chronology: number };
  sourceId: string;
  view?: View;
  loading: boolean;
  listing: boolean;
  locked: boolean;
  readError?: string;
  refresh: () => void;
  choose: (id: string) => void;
  timeline: (id: string) => void;
  add: (cards: Card[]) => boolean;
  excerpt: (block: SelectorBlock) => void;
  drag: (event: React.DragEvent, cards: Card[]) => void;
  dragSession: (event: React.DragEvent, id: string) => void;
  endDrag: () => void;
}
const batch = 60;
export function SourcePane(props: Props) {
  const { sessions, added, sourceId, view, locked, listing, loading, names, readError, choose, refresh, add, excerpt, drag, endDrag } = props;
  const [search, setSearch] = useState('');
  const [showTests, setShowTests] = useState(false);
  const [turnSearch, setTurnSearch] = useState('');
  const [checked, setChecked] = useState(new Set<string>());
  const [limit, setLimit] = useState(batch);
  const [sessionLimit, setSessionLimit] = useState(batch);
  const [onlyChosen, setOnlyChosen] = useState(false);
  const materialList = useRef<HTMLDivElement>(null);
  const [located, setLocated] = useState<number>();
  useEffect(() => {
    setTurnSearch(''); setChecked(new Set()); setOnlyChosen(false); setLimit(batch);
  }, [sourceId]);
  useEffect(() => {
    if (!props.locate || props.locate.sourceId !== sourceId) { setLocated(undefined); return; }
    const index = props.locate.chronology;
    setTurnSearch(''); setOnlyChosen(false); setChecked(new Set()); setLimit(Math.max(batch, index + 1));
    setLocated(index);
  }, [props.locate, sourceId]);
  useEffect(() => {
    if (located === undefined || !view) return;
    const node = materialList.current?.querySelector<HTMLElement>('[data-hc-turn="' + located + '"]');
    if (!node) return;
    node.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setLocated(undefined), 2700);
    return () => clearTimeout(timer);
  }, [located, view, props.locate]);

  function open(id: string) {
    setTurnSearch(''); setChecked(new Set()); setOnlyChosen(false); setLimit(batch);
    choose(id);
  }
  const query = search.trim().toLocaleLowerCase();
  const results = sessions.filter(s => (!s.testFixture || showTests || query)
    && (s.title + ' ' + s.id).toLocaleLowerCase().includes(query));
  const available = useMemo(() => view?.blocks.filter(b => !b.issues.length) ?? [], [view]);
  const selected = available.filter(b => checked.has(b.id));
  useEffect(() => { props.onStaged(selected.length); }, [selected.length, props.onStaged]);
  const previousCopies = useRef(props.copies);
  useEffect(() => {
    const before = previousCopies.current;
    previousCopies.current = props.copies;
    if (!checked.size) return;
    const pending = new Set([...checked].filter(id => (props.copies.get(id) ?? 0) <= (before.get(id) ?? 0)));
    if (pending.size !== checked.size) {
      setChecked(pending);
      if (!pending.size) setOnlyChosen(false);
    }
  }, [props.copies, checked]);
  const filtered = useMemo(() => {
    const q = turnSearch.trim().toLocaleLowerCase();
    return (view?.blocks ?? []).filter(b => (!onlyChosen || checked.has(b.id))
      && (!q || ('Q' + b.chronology).toLowerCase() === q || b.messages.some(m => m.text.toLocaleLowerCase().includes(q))));
  }, [view, turnSearch, onlyChosen, checked]);
  const unavailable = (view?.blocks.length ?? 0) - available.length;
  const filtering = !!turnSearch.trim() || onlyChosen;
  const matches = filtering ? filtered.filter(b => !b.issues.length) : available;
  const addLabel = (filtering ? '加入匹配项' : '整段加入') + ' · ' + matches.length + ' 轮';
  const visibleIds = filtering ? new Set(filtered.map(b => b.id)) : undefined;
  const hiddenChecked = visibleIds ? selected.filter(b => !visibleIds.has(b.id)).length : 0;
  const addBatch = (blocks: SelectorBlock[], group: boolean) => {
    if (view && add(cardsFor(view.sourceId, blocks, group))) { setChecked(new Set()); setOnlyChosen(false); }
  };
  return <aside className="hc-source" aria-label="会话素材">
    {!sourceId ? <>
      <div className="hc-pane-top">
        <div className="hc-flex">
          <h2>会话素材 <span className="hc-count">{results.length}</span></h2>
          <Tool name="refresh" label="刷新会话" disabled={listing || locked} onClick={refresh} />
        </div>
        <div className="hc-search"><Input icon={<Glyph name="search" />} aria-label="搜索会话" placeholder="搜索会话标题或 ID"
          value={search} onChange={e => { setSearch(e.target.value); setSessionLimit(batch); }} />
          {search && <Tool label="清除会话搜索" name="close" onClick={() => setSearch('')} />}</div>
        {sessions.some(s => s.testFixture) && <div className="hc-filter">
          <Checkbox label="显示测试会话" checked={showTests} onChange={setShowTests} />
          <span className="hc-meta">{query ? '搜索包含测试会话' : '按创建时间排列'}</span>
        </div>}
      </div>
      <div className="hc-scroll hc-sessions" aria-busy={listing}>
        {listing && <p role="status" className="hc-placeholder">正在读取会话…</p>}
        {!listing && !results.length && <p className="hc-placeholder">{query ? '没有匹配的会话。试试标题中的其他词。' : '暂时没有会话，可以先在 DSH 中开始一段对话。'}</p>}
        {!listing && results.slice(0, sessionLimit).map(s => <button key={s.id} type="button" className="hc-session" draggable={!locked}
          onDragStart={e => props.dragSession(e, s.id)} onDragEnd={endDrag}
          title={'点击挑选问答，拖动整段加入\n' + s.title + '\n' + s.id} disabled={locked} onClick={() => open(s.id)}>
          <span className="hc-session-mark">{s.id.startsWith('hsf_') ? <IconGitBranchOutlineRegular size={17} />
            : <Glyph name={s.id.startsWith('hsd_') ? 'stack' : 'file'} size={17} />}<Glyph name="drag" size={17} /></span>
          <span className="hc-session-body"><strong dir="auto">{s.title}</strong><span className="hc-meta">
            {s.testFixture && <span>测试 · </span>}{new Date(s.createdAt).toLocaleDateString()} · {shortId(s.id)}
          </span></span>
          {added.has(s.id) && <span className="hc-count">{sourceLetter(props.sourceIds.indexOf(s.id))} · {added.get(s.id)} 轮</span>}
          <Glyph name="right" size={14} />
        </button>)}
        {!listing && results.length > sessionLimit && <Button size="sm" onClick={() => setSessionLimit(n => n + batch)}>加载更多会话（剩余 {results.length - sessionLimit}）</Button>}
      </div>
    </> : <>
      <div className="hc-pane-top">
        <div className="hc-flex">
          <Button size="sm" aria-label="切换会话" icon={<Glyph name="back" />} disabled={locked} onClick={() => open('')}>切换会话</Button>
          <div className="hc-inline">
            <Button size="sm" icon={<IconGitBranchOutlineRegular size={15} />} onClick={() => props.timeline(sourceId)}>时间线</Button>
            <Tool name="refresh" label="重新读取当前会话" disabled={loading || locked} onClick={() => open(sourceId)} />
          </div>
        </div>
        <h2 className="hc-source-title" dir="auto" title={sourceId}>{added.has(sourceId) ? sourceLetter(props.sourceIds.indexOf(sourceId)) + ' · ' : ''}{names.get(sourceId) || shortId(sourceId)}</h2>
        <div className="hc-meta hc-wrap"><span>{view ? available.length + ' 轮可用' : shortId(sourceId)}</span>
          {view && <span>{view.blocks.filter(b => b.provenance === 'inherited').length} 继承 · {view.blocks.filter(b => b.provenance === 'native').length} 本会话</span>}
          {!!unavailable && <span>{unavailable} 轮不可用</span>}</div>
        {view && <><div className="hc-search"><Input aria-label="搜索问答" icon={<Glyph name="search" />}
          placeholder="搜索提问、回答或 Q 编号" value={turnSearch} onChange={e => { setTurnSearch(e.target.value); setLimit(batch); }} />
          {turnSearch && <Tool name="close" label="清除问答搜索" onClick={() => setTurnSearch('')} />}</div>
          <div className="hc-filter">
            <Button size="sm" disabled={locked || !filtered.some(b => !b.issues.length)}
              onClick={() => setChecked(new Set([...checked, ...filtered.filter(b => !b.issues.length).map(b => b.id)]))}>{turnSearch ? '勾选匹配项' : '全选可用项'}</Button>
            <Checkbox label="仅看勾选" checked={onlyChosen} onChange={setOnlyChosen} />
            <Button size="sm" disabled={locked || !checked.size} onClick={() => { setChecked(new Set()); setOnlyChosen(false); }}>取消勾选</Button>
          </div></>}
      </div>
      <div ref={materialList} key={sourceId + (view?.previewId ?? '') + turnSearch} className="hc-scroll hc-materials" aria-busy={loading}>
        {loading && <p className="hc-placeholder" role="status">正在读取问答…</p>}
        {readError && <p role="alert" className="hc-warning">{readError}</p>}
        {!loading && view && !filtered.length && <p className="hc-placeholder">
          {!view.blocks.length ? '这个会话没有可显示的问答。' : onlyChosen ? '没有匹配的勾选项。可关闭「仅看勾选」。' : '没有找到匹配的问答。'}</p>}
        {view && filtered.slice(0, limit).map(b => {
          const disabled = locked || !!b.issues.length;
          const picked = checked.has(b.id);
          const count = props.copies.get(b.id) ?? 0;
          return <article key={b.id} data-hc-turn={b.chronology} className={'hc-material' + (picked ? ' hc-picked' : '') + (located === b.chronology ? ' hc-located' : '')} aria-label={'素材 Q' + b.chronology}>
            <div className="hc-flex">
              <div className="hc-inline">
                <span className="hc-grip" title="拖到右边的编排区" aria-label={'拖入 Q' + b.chronology} draggable={!disabled}
                  onDragStart={e => drag(e, cardsFor(sourceId, [b], false))} onDragEnd={endDrag}><Glyph name="drag" /></span>
                <Checkbox label={'Q' + b.chronology} disabled={disabled} checked={picked} onChange={enabled => {
                  const next = new Set(checked); if (enabled) next.add(b.id); else next.delete(b.id); setChecked(next);
                }} />
              </div>
              <div className="hc-source-badges">
                {count > 0 && <span className="hc-clip">{count === 1 ? '已加入' : '已加入 ×' + count}</span>}
                <Origin block={b} />
              </div>
            </div>
            <p className="hc-question" dir="auto">{compact(b.userText || '未找到提问', 220)}</p>
            <p className="hc-answer" dir="auto">{compact(b.assistantText || '未找到回答', 180)}</p>
            {!!b.issues.length && <p className="hc-warning">不可用 · {unavailableReason(b.issues)}</p>}
            <div className="hc-material-actions">
              <details><summary>完整问答</summary><Transcript messages={b.messages} /></details>
              <div className="hc-actions">
                <Button size="sm" disabled={disabled} onClick={() => excerpt(b)} aria-label={'摘取 Q' + b.chronology}>摘取</Button>
                <Button size="sm" variant="outline" icon={<Glyph name="plus" size={14} />} disabled={disabled}
                  aria-label={'加入 Q' + b.chronology} onClick={() => add(cardsFor(sourceId, [b], false))}>加入</Button>
              </div>
            </div>
          </article>;
        })}
        {filtered.length > limit && <Button size="sm" onClick={() => setLimit(n => n + batch)}>加载更多问答（剩余 {filtered.length - limit}）</Button>}
      </div>
      {view && <div className="hc-add-bar">
        {selected.length ? <>
          <span className="hc-meta">待加入 {selected.length} 轮 · {hiddenChecked ? '含 ' + hiddenChecked + ' 轮筛选外内容' : '按原顺序加入'}</span>
          <div className="hc-actions">
            <Button size="sm" variant="outline" disabled={locked} onClick={() => addBatch(selected, true)}>合为一组</Button>
            <Button size="sm" variant="primary" disabled={locked} onClick={() => addBatch(selected, false)}>逐轮加入</Button>
          </div>
        </> : <>
          <span className="hc-meta">{filtering ? '只加入匹配的可用问答' : unavailable ? '跳过 ' + unavailable + ' 轮不可用问答' : '一轮一块，也可整组移动'}</span>
          <Button size="sm" variant="outline" aria-label={addLabel} icon={<Glyph name="stack" size={15} />} disabled={locked || !matches.length}
            onClick={() => addBatch(matches, true)}>{addLabel}</Button>
        </>}
      </div>}
    </>}
  </aside>;
}
