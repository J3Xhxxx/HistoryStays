import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconChevronLeftOutlineRegular, IconGitBranchOutlineRegular, IconLayersOutlineRegular,
  IconNewChatOutlineRegular, IconSearchOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives';
import type { SelectorBlock, SelectorPreview, SelectorResultInput, TimelineEntry } from '../dsh/selectorTypes.js';
import { UiError, type SelectorApi } from './api.js';
import { compact, shortId, Tool, Transcript, unavailableReason } from './controls.js';
import { ForkDialog } from './ForkDialog.js';
import type { SourceNavigation, SourceRequest } from './navigation.js';
import { SessionMap } from './SessionMap.js';
import { childrenAt, families, linkLabel, matchesTurn } from './timelineLayout.js';

type TimelineProps = {
  api: SelectorApi; active: boolean; onBusy: (busy: boolean) => void;
  navigation: SourceNavigation; request?: SourceRequest;
};
interface Pending extends SelectorResultInput { targetId?: string }
const receiptKey = 'historystays:timeline:request:1', currentKey = 'historystays:timeline:current:1';
const sessionValue = (key: string) => { try { return sessionStorage.getItem(key) ?? ''; } catch { return ''; } };
function retained(): Pending | undefined {
  try {
    const r = JSON.parse(sessionValue(receiptKey));
    if (typeof r?.requestId === 'string' && typeof r.previewId === 'string') return {
      requestId: r.requestId, previewId: r.previewId, ...(typeof r.targetId === 'string' ? { targetId: r.targetId } : {}),
    };
  } catch { /* No request has been submitted from this tab. */ }
}
const describe = (error: unknown) => error instanceof Error ? error.message : '连接中断，请检查 Harness。';
const stamp = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });

export function Timeline({ api, active, navigation, request, onBusy }: TimelineProps) {
  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [current, setCurrent] = useState(() => sessionValue(currentKey));
  const [view, setView] = useState<SelectorPreview>();
  const [reading, setReading] = useState(false);
  const [listing, setListing] = useState(false);
  const [readError, setReadError] = useState('');
  const [listError, setListError] = useState('');
  const [created, setCreated] = useState('');
  const [error, setError] = useState('');
  const [cut, setCut] = useState<SelectorBlock>();
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(retained);
  const [mobile, setMobile] = useState<'map' | 'turns'>('map');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(40);
  const [focus, setFocus] = useState<number>();
  const selected = useRef(current);
  const listTask = useRef<AbortController>(), readTask = useRef<AbortController>();
  const submitting = useRef(false), mounted = useRef(true);
  const turns = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(entries.map(e => [e.id, e])), [entries]);
  const row = byId.get(current);
  const children = useMemo(() => childrenAt(entries, current), [entries, current]);
  const matches = useMemo(() => view?.blocks.filter(block => matchesTurn(block, query)) ?? [], [view, query]);
  const inherited = view?.blocks.filter(b => b.provenance === 'inherited').length ?? 0;
  const title = row?.title ?? shortId(current);

  const select = useCallback(async (id: string, at?: number, reveal = true) => {
    readTask.current?.abort();
    const ctrl = new AbortController(); readTask.current = ctrl;
    selected.current = id;
    setView(undefined); setCurrent(id); setReadError(''); setReading(!!id);
    setCut(undefined); setQuery(''); setLimit(Math.max(40, (at ?? 0) + 1)); setFocus(at);
    if (!id) return;
    if (reveal) setMobile('turns');
    try { sessionStorage.setItem(currentKey, id); } catch { /* Navigation still works. */ }
    try {
      const preview = await api.preview(id, ctrl.signal);
      if (!ctrl.signal.aborted) setView(preview);
    } catch (e) { if (!ctrl.signal.aborted) setReadError(describe(e)); }
    finally { if (!ctrl.signal.aborted) setReading(false); }
  }, [api]);
  const refresh = useCallback(async (preferred?: string) => {
    listTask.current?.abort();
    const ctrl = new AbortController(); listTask.current = ctrl;
    const before = selected.current;
    setListing(true); setListError('');
    try {
      const rows = await api.timeline(ctrl.signal);
      if (ctrl.signal.aborted) return;
      setEntries(rows);
      if (before !== selected.current) return;
      const regular = rows.filter(r => !r.testFixture);
      const family = families(regular)[0];
      // Start at a known fork in the most recent family, if there is one.
      const parents = new Set(family?.entries.flatMap(child => child.links.filter(l => l.kind === 'fork').map(l => l.sourceId)));
      const initial = family?.entries.find(r => parents.has(r.id)) ?? family?.entries.at(-1);
      const id = preferred || rows.find(r => r.id === selected.current)?.id || initial?.id || '';
      if (preferred && !rows.some(r => r.id === preferred)) setListError('会话列表尚未更新，请刷新。');
      await select(id, undefined, !!preferred);
    } catch (e) { if (!ctrl.signal.aborted) setListError(describe(e)); }
    finally { if (!ctrl.signal.aborted) setListing(false); }
  }, [api, select]);
  const wasActive = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; wasActive.current = false; listTask.current?.abort(); readTask.current?.abort(); };
  }, []);
  useEffect(() => {
    const becameActive = active && !wasActive.current;
    wasActive.current = active;
    if (!active || submitting.current) return;
    if (request && navigation.consume(request)) { setCreated(''); setError(''); void refresh(request.id); }
    else if (becameActive) void refresh();
  }, [active, navigation, request, refresh]);
  useEffect(() => {
    if (!turns.current || !view) return;
    if (focus === undefined) turns.current.scrollTop = 0;
    else turns.current.querySelector<HTMLElement>('[data-ht-q="' + focus + '"]')?.scrollIntoView({ block: 'center' });
  }, [focus, view, query]);
  function storePending(value?: Pending) {
    if (mounted.current) setReceipt(value);
    try {
      if (value) sessionStorage.setItem(receiptKey, JSON.stringify(value));
      else sessionStorage.removeItem(receiptKey);
    } catch { /* The current panel still retains the lookup key. */ }
  }
  function choose(id: string, at?: number) { setCreated(''); setError(''); void select(id, at); }
  async function open(id: string) {
    try { await api.openSession(id); } catch { setError('未能打开会话，请刷新列表后再试。'); }
  }
  async function runFork(name?: string) {
    if (submitting.current || (name !== undefined && (receipt || !view || !cut))) return;
    const pending = name === undefined ? receipt : { previewId: view!.previewId, requestId: crypto.randomUUID() };
    if (!pending) return;
    submitting.current = true;
    onBusy(true); setBusy(true); setError(''); setCreated('');
    if (name !== undefined) storePending(pending);
    try {
      const result = name === undefined
        ? await api.result({ previewId: pending.previewId, requestId: pending.requestId })
        : await api.fork({ previewId: pending.previewId, requestId: pending.requestId, title: name, blockId: cut!.id });
      if (!result.targetId.startsWith('hsf_') || (name !== undefined &&
        (result.sourceId !== current || result.selectedChronology.length !== cut!.chronology + 1))) {
        throw new UiError('分支返回的来源或截点与请求不符，请核对会话列表。', 'protocol', result.targetId);
      }
      storePending(undefined);
      if (!mounted.current) return;
      setCut(undefined);
      setCreated(result.targetId);
      await refresh(result.targetId);
    } catch (e) {
      if (!mounted.current) return;
      setCut(undefined);
      if (e instanceof UiError && ['INVALID_INPUT', 'UNAVAILABLE_BLOCKS', 'STALE_SOURCE', 'CREATE_FAILED', 'PREVIEW_UNAVAILABLE', 'UNAUTHORIZED'].includes(e.code)) {
        storePending(undefined);
        setError(e.message);
        void select(current);
      } else {
        if (e instanceof UiError && e.targetId) storePending({ ...pending, targetId: e.targetId });
        setError('分支创建结果未确认，请先核对会话或查询回执。不会自动重试。');
      }
    } finally {
      submitting.current = false; onBusy(false);
      if (mounted.current) setBusy(false);
    }
  }
  const inheritedEnd = inherited - 1;
  return <div className="ht-timeline" data-pane={mobile}>
    {(created || error || receipt) && !cut && <div className={'ht-banner' + (error || receipt ? ' ht-error' : '')} role={error ? 'alert' : 'status'}>
      <span>{error || (created ? '分支已创建，原会话保持不变。' : '上次分支操作尚未确认。')}</span>
      {created && (current !== created || readError) && <button type="button" className="ht-link" title={created}
        onClick={() => void open(created)}>打开分支 {shortId(created)}</button>}
      {receipt ? <>
        {receipt.targetId && <button className="ht-link" onClick={() => void open(receipt.targetId!)}>检查会话 {shortId(receipt.targetId)}</button>}
        <Button size="sm" disabled={busy} onClick={() => void runFork()}>查询回执</Button>
        <Button size="sm" disabled={busy} onClick={() => { storePending(); setError(''); void refresh(); }}>已核对，刷新列表</Button>
      </> : <Tool name="close" label="关闭提示" onClick={() => { setError(''); setCreated(''); }} />}
    </div>}
    <div className="ht-panes" ref={el => { if (el) el.inert = busy; }}>
      <SessionMap current={current} entries={entries} choose={id => choose(id)}
        listing={listing} refresh={() => void refresh()} error={listError} />
      <section className="ht-detail" aria-label="会话节点">
        <div className="ht-detail-head">
          <button className="ht-link ht-back" onClick={() => setMobile('map')}><IconChevronLeftOutlineRegular size={15} />会话图谱</button>
          {current && <>
            <div className="ht-title"><h2 title={current} dir="auto">{title}</h2>
              <div className="ht-actions">
                <Button size="sm" variant="outline" disabled={!view} icon={<IconLayersOutlineRegular size={15} />}
                  onClick={() => navigation.select(current)}>自由编排</Button>
                <Button size="sm" variant="primary" className="ht-primary" icon={<IconNewChatOutlineRegular size={15} />}
                  onClick={() => void open(current)}>继续对话</Button>
              </div>
            </div>
            <div className="ht-facts">{row && <time>{day.format(row.createdAt)} {stamp.format(row.createdAt)}</time>}
              {view && <><span>{view.blocks.length} 轮问答</span>{inherited > 0 && <span>{inherited} 轮继承</span>}
                {!!children.size && <span>{children.size} 个分叉点</span>}</>}
            </div>
            {row && row.links.length > 0 && <div className="ht-parents">
              {row.links.map(link => <button key={link.sourceId} className="ht-link" disabled={!byId.has(link.sourceId)}
                title={link.sourceId} onClick={() => choose(link.sourceId, link.indices[0])}>
                <IconGitBranchOutlineRegular size={14} /><span>{byId.get(link.sourceId)?.title || '来源不可用'}</span>{linkLabel(link)}
              </button>)}
            </div>}
            {row?.status === 'unknown-parent' && <p className="ht-small">DSH 未提供这条分支的直接来源。</p>}
            {view && view.blocks.length > 0 && <div className="ht-search"><Input value={query} onChange={e => {
              setQuery(e.target.value); setLimit(40); setFocus(undefined);
            }} aria-label="搜索时间线问答" placeholder="在此会话中查找问答或 Q 编号" icon={<IconSearchOutlineRegular size={16} />} />
              {query && <Tool name="close" label="清除问答搜索" onClick={() => setQuery('')} />}</div>}
          </>}
        </div>
        <div className="ht-turns hc-scroll" ref={turns} aria-busy={reading}>
          {reading && <p role="status" className="hc-placeholder">正在读取问答…</p>}
          {readError && <p className="ht-caution" role="alert">{readError} <button className="ht-link" onClick={() => choose(current)}>重新读取</button></p>}
          {!current && !listing && <div className="ht-blank"><IconGitBranchOutlineRegular size={36} /><h3>从一个会话开始</h3>
            <p>选择左侧会话，在任意已完成的问答下创建分支。</p></div>}
          {view && !matches.length && <p className="hc-placeholder">{query ? '没有找到匹配的问答。' : '这个会话还没有问答。继续对话后即可分支。'}</p>}
          {matches.slice(0, limit).map(b => {
            const i = b.chronology;
            const branches = children.get(i) ?? [];
            const unavailable = !!b.issues.length;
            const inherited = b.provenance === 'inherited';
            return <React.Fragment key={b.id}>
              {!query && inheritedEnd >= 0 && i === inheritedEnd + 1 && <div className="ht-cut-label">从这里开始是新对话</div>}
              <article data-ht-q={i} className="ht-turn" data-linked={!!branches.length} data-focus={i === focus}
                data-inherited={inherited} data-disabled={unavailable} aria-label={'时间线 Q' + i}>
                <div className="ht-turn-body">
                  <div className="ht-turn-head"><span className="ht-index">Q{i}</span>
                    {inherited && (b.via && byId.has(b.via.sourceId)
                      ? <button className="ht-origin" title={byId.get(b.via.sourceId)!.title + ' · Q' + b.via.chronology}
                        onClick={() => choose(b.via!.sourceId, b.via!.chronology)}>
                        {b.excerpted ? '摘自 ' : '来自 '}{byId.get(b.via.sourceId)!.title} · Q{b.via.chronology}
                      </button>
                      : <span className="ht-inherited">{b.excerpted ? '继承摘录' : '继承'}</span>)}
                    {b.time !== undefined && <time>{stamp.format(b.time)}</time>}
                    <button className="ht-fork" type="button" aria-label={'从 Q' + i + ' 创建分支'} disabled={unavailable || !!receipt || busy || listing}
                      onClick={() => setCut(b)}><IconGitBranchOutlineRegular size={15} />从这里分支</button>
                  </div>
                  <h3 dir="auto">{compact(b.userText || '无提问文本', 180)}</h3>
                  <p className="ht-answer" dir="auto">{compact(b.assistantText || '无可见回答', 240)}</p>
                  {unavailable && <p className="ht-caution">{unavailableReason(b.issues)}</p>}
                  <div className="ht-turn-tools">
                    <details><summary>完整问答</summary><Transcript messages={b.messages} /></details>
                    <button type="button" className="ht-link" onClick={() => navigation.select(current, 'compose', i)}>在编排中定位</button>
                  </div>
                </div>
                {!!branches.length && <div className="ht-branches">
                  {branches.map(child => <button key={child.id} className="ht-child" onClick={() => choose(child.id)} title={child.title}>
                    <IconGitBranchOutlineRegular size={15} /><strong dir="auto">{child.title}</strong><span>查看分支</span>
                  </button>)}
                </div>}
              </article>
            </React.Fragment>;
          })}
          {matches.length > limit && <Button onClick={() => setLimit(limit + 40)}>加载更多问答 · 还剩 {matches.length - limit} 轮</Button>}
        </div>
      </section>
    </div>
    {view && cut && <ForkDialog view={view} title={title} block={cut} busy={busy} cancel={() => setCut(undefined)} confirm={name => void runFork(name)} />}
  </div>;
}
