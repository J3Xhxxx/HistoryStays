import React, { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Input, IconBranchOutlineRegular, IconSearchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { SelectorCreateInput, SelectorPreview, SelectorSession, SelectorCreated } from '../dsh/selectorTypes.js';
import { UiError, type SelectorApi } from './api.js';
import css from './panel.css';
import { unavailableReason } from './controls.js';

interface CreationAttempt {
  input: SelectorCreateInput;
  sourceId: string;
  outcome?: SelectorCreated;
  failure?: UiError;
}

export function ChronologicalPanel({ api, onBusy }: { api: SelectorApi; onBusy: (busy: boolean) => void }) {
  const [sessions, setSessions] = useState<SelectorSession[]>([]);
  const [query, setQuery] = useState('');
  const [showTests, setShowTests] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [preview, setPreview] = useState<SelectorPreview>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlySelected, setOnlySelected] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [consumed, setConsumed] = useState(false);
  const [error, setError] = useState<UiError>();
  const [created, setCreated] = useState<SelectorCreated>();
  const [lastAttempt, setLastAttempt] = useState<CreationAttempt>();
  const [checkingResult, setCheckingResult] = useState(false);
  useEffect(() => { onBusy(creating || checkingResult); }, [onBusy, creating, checkingResult]);
  const writePending = useRef(false);
  const resultPending = useRef(false);
  const readAbort = useRef<AbortController>();
  const listAbort = useRef<AbortController>();
  const mounted = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const asError = (e: unknown) => e instanceof UiError ? e : new UiError(e instanceof Error ? e.message : String(e));

  async function refreshList() {
    listAbort.current?.abort();
    const controller = new AbortController(); listAbort.current = controller;
    setListLoading(true);
    try {
      const result = await api.list(controller.signal);
      if (!controller.signal.aborted && mounted.current) setSessions(result);
    } catch (e) { if (!controller.signal.aborted && mounted.current) setError(asError(e)); }
    finally { if (!controller.signal.aborted && mounted.current) setListLoading(false); }
  }
  useEffect(() => {
    mounted.current = true; void refreshList();
    return () => { mounted.current = false; readAbort.current?.abort(); listAbort.current?.abort(); };
  }, [api]);

  async function read(id: string) {
    if (writePending.current || resultPending.current) return;
    readAbort.current?.abort();
    const controller = new AbortController(); readAbort.current = controller;
    setSourceId(id); setPreview(undefined); setSelected(new Set()); setOnlySelected(false);
    setError(undefined); setCreated(undefined); setConsumed(false); setLoading(true);
    try {
      const result = await api.preview(id, controller.signal);
      if (!controller.signal.aborted && mounted.current) { setPreview(result); heading.current?.focus(); }
    } catch (e) { if (!controller.signal.aborted && mounted.current) setError(asError(e)); }
    finally { if (!controller.signal.aborted && mounted.current) setLoading(false); }
  }

  async function create() {
    if (!preview || !selected.size || consumed || writePending.current || resultPending.current) return;
    writePending.current = true; setCreating(true); setConsumed(true); setError(undefined);
    const attempt: CreationAttempt = { sourceId, input: {
      previewId: preview.previewId, selectedIds: [...selected], requestId: crypto.randomUUID(),
    } };
    setLastAttempt(attempt);
    try {
      const result = await api.create(attempt.input);
      if (!mounted.current) return;
      setLastAttempt({ ...attempt, outcome: result });
      setCreated(result);
      try { await api.openSession(result.targetId); }
      catch { setError(new UiError('新会话已创建，但未能自动打开。请使用下方按钮重新打开。', 'navigation', result.targetId)); }
    } catch (e) { if (mounted.current) setLastAttempt({ ...attempt, failure: asError(e) }); }
    finally { writePending.current = false; if (mounted.current) setCreating(false); }
  }
  async function queryResult() {
    if (!lastAttempt || lastAttempt.outcome || writePending.current || resultPending.current) return;
    const attempt = lastAttempt;
    resultPending.current = true; setCheckingResult(true);
    try {
      // This endpoint only observes a retained promise; it cannot create or inject.
      const result = await api.result({ previewId: attempt.input.previewId, requestId: attempt.input.requestId });
      if (!mounted.current) return;
      setLastAttempt({ ...attempt, outcome: result });
      if (preview?.previewId === attempt.input.previewId) { setCreated(result); setError(undefined); }
    } catch (e) {
      if (mounted.current) setLastAttempt({ ...attempt, failure: asError(e) });
    } finally { resultPending.current = false; if (mounted.current) setCheckingResult(false); }
  }
  const ordered = preview?.blocks.filter(b => selected.has(b.id)) ?? [];
  const available = preview?.blocks.filter(b => !b.issues.length) ?? [];
  const visible = preview?.blocks.filter(b => !onlySelected || selected.has(b.id)) ?? [];
  const source = sessions.find(s => s.id === sourceId);
  const filtered = sessions.filter(s => (showTests || !s.testFixture || query.trim())
    && `${s.title} ${s.id}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const locked = creating || consumed || checkingResult;
  const open = async (id: string) => { try { await api.openSession(id); } catch (e) { if (mounted.current) setError(asError(e)); } };

  return <section className="hs-panel" aria-label="HistoryStays 上下文选择">
    <style>{css}</style>
    {error && <div className="hs-error" role="alert">
      <strong>{created ? '会话已创建' : '操作未完成'}</strong><p>{error.message}</p>
      {consumed && !created && <p>未自动重试创建。请先刷新会话列表检查结果；重新读取会清空当前选择。</p>}
      {error.targetId && <div className="hs-error-target"><code>{error.targetId}</code><Button size="sm" onClick={() => open(error.targetId!)}>检查目标会话</Button></div>}
    </div>}
    {lastAttempt && !creating && (lastAttempt.failure || (lastAttempt.outcome && created?.targetId !== lastAttempt.outcome.targetId)) && <div className="hs-error" role="status">
      <strong>{lastAttempt.outcome ? '已找回上次创建结果' : '上次创建尚未确认成功'}</strong>
      <p>源会话：<code>{lastAttempt.sourceId}</code></p>
      {lastAttempt.outcome ? <div className="hs-error-target"><code>{lastAttempt.outcome.targetId}</code><Button size="sm" onClick={() => open(lastAttempt.outcome!.targetId)}>打开上次创建的会话</Button></div>
        : <>
          <p>{lastAttempt.failure?.message}</p>
          <p>未自动重试创建。查询只读取上次结果；查不到也不代表没有创建。请先查询或刷新会话列表检查，重新读取不会确认上次是否成功。</p>
          <Button size="sm" disabled={checkingResult} onClick={() => void queryResult()}>{checkingResult ? '正在查询…' : '查询上次创建结果'}</Button>
          {lastAttempt.failure?.targetId && <div className="hs-error-target"><code>{lastAttempt.failure.targetId}</code><Button size="sm" onClick={() => open(lastAttempt.failure!.targetId!)}>检查目标会话</Button></div>}
        </>}
    </div>}
    <div className="hs-workspace">
      <aside className="hs-sessions" aria-label="源会话">
        <div className="hs-section-heading"><h2>1. 选择源会话</h2><Button size="sm" disabled={listLoading || creating} onClick={() => void refreshList()}>刷新列表</Button></div>
        <Input aria-label="搜索会话" placeholder="搜索标题或会话 ID" icon={<IconSearchOutlineRegular size={16} />} value={query} onChange={e => setQuery(e.target.value)} />
        <p className="hs-muted hs-session-count" role="status">{listLoading ? '正在读取会话…' : `${filtered.length} 个会话`}</p>
        {sessions.some(s => s.testFixture) && <Checkbox label="显示测试会话" checked={showTests} onChange={setShowTests} />}
        <ul className="hs-session-list">
          {filtered.map(s => <li key={s.id}><button type="button" className="hs-session" aria-pressed={sourceId === s.id} disabled={creating || checkingResult} onClick={() => void read(s.id)}>
            <span className="hs-session-title">{s.title}</span>
            <span className="hs-session-meta"><time>{new Date(s.createdAt).toLocaleDateString()}</time>{s.id.startsWith('hsd_') && <span>HistoryStays</span>}{s.id.startsWith('hsf_') && <span>分支</span>}</span>
            <code title={s.id}>{s.id}</code>
          </button></li>)}
        </ul>
        {!listLoading && !filtered.length && <p className="hs-muted">{query ? '没有匹配的会话。' : '还没有可读取的会话。先在 DSH 中开始一段对话。'}</p>}
      </aside>
      <div className="hs-context">
        <div className="hs-context-heading">
          <div><h2 tabIndex={-1} ref={heading}>2. 勾选要保留的问答</h2><p className="hs-muted">{source ? source.title : '先从左侧选择一个会话。'}</p></div>
          {sourceId && <Button size="sm" variant="outline" disabled={loading || creating || checkingResult} onClick={() => void read(sourceId)}>重新读取</Button>}
        </div>
        {preview && <div className="hs-toolbar">
          <Button size="sm" disabled={locked || !available.length} onClick={() => setSelected(new Set(available.map(b => b.id)))}>全选可用项</Button>
          <Button size="sm" disabled={locked || !selected.size} onClick={() => setSelected(new Set())}>清空选择</Button>
          <Checkbox label="仅看已选" checked={onlySelected} onChange={setOnlySelected} />
          <span className="hs-muted">{preview.blocks.filter(b => b.provenance === 'inherited').length} 继承 / {preview.blocks.filter(b => b.provenance === 'native').length} 本地</span>
        </div>}
        <div className="hs-turns" aria-busy={loading}>
          {loading && <div className="hs-empty" role="status">正在读取上下文…</div>}
          {!loading && !preview && !error && <div className="hs-empty"><IconBranchOutlineRegular size={32} /><h3>历史保留，上下文由你选择</h3><p>原会话保持不变。新会话只继承勾选的问答，顺序始终遵循原始历史。</p><p>也可以再次筛选 HistoryStays 创建的会话。</p></div>}
          {preview && !preview.blocks.length && <div className="hs-empty">这个会话还没有可展示的问答。</div>}
          {preview && onlySelected && !visible.length && <div className="hs-empty">尚未选择任何问答。取消“仅看已选”后开始勾选。</div>}
          {visible.map(b => <article className={`hs-turn${selected.has(b.id) ? ' hs-turn-selected' : ''}`} key={b.id}>
            <div className="hs-turn-head">
              <Checkbox label={`Q${b.chronology}`} checked={selected.has(b.id)} disabled={locked || !!b.issues.length} onChange={checked => setSelected(previous => { const next = new Set(previous); checked ? next.add(b.id) : next.delete(b.id); return next; })} />
              <span className="hs-badge">{b.provenance === 'inherited' ? '继承 · inherited' : '本会话 · native'}</span>
              <span className="hs-origin" title={`${b.originThreadId} / ${b.originTurnId}`}>来源 {b.originThreadId.slice(0, 12)} / Q{b.originIndex}</span>
            </div>
            <p className="hs-turn-preview">{b.userText.slice(0, 260)}{b.userText.length > 260 ? '…' : ''}</p>
            {!!b.issues.length && <p className="hs-unavailable">不可选择 · {unavailableReason(b.issues)}</p>}
            <details><summary>展开完整问答</summary><div className="hs-messages">{b.messages.map((m, i) => <div className="hs-message" key={i}><span>{m.role === 'user' ? '你' : '助手'}</span><pre>{m.text}</pre></div>)}</div></details>
          </article>)}
        </div>
        <footer className="hs-footer">
          <div className="hs-selection" aria-live="polite"><strong>已选 {ordered.length} / {preview?.blocks.length ?? 0} 项</strong><p>{ordered.length ? ordered.map(b => `Q${b.chronology}`).join(' → ') : '勾选上方问答后即可创建。'}</p></div>
          {created ? <Button variant="primary" onClick={() => open(created.targetId)}>打开新会话</Button>
            : <Button variant="primary" disabled={!selected.size || loading || locked} onClick={() => void create()}>{creating ? '正在创建…' : '创建并打开新会话'}</Button>}
          <p className="hs-footer-note">仅复制已选问答；原会话保持不变。选择顺序不改变历史顺序。</p>
        </footer>
      </div>
    </div>
  </section>;
}
