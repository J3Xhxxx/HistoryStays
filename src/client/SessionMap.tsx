import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, IconLayersOutlineRegular, IconSearchOutlineRegular, IconFullscreenOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives';
import { GraphDialog } from './GraphDialog.js';
import type { TimelineEntry } from '../dsh/selectorTypes.js';
import { center, edgePath, families, laneX, layout, linkLabel, rowHeight, type TimelineFamily } from './timelineLayout.js';
import { shortId, Tool } from './controls.js';

const timeOf = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function detail(row: TimelineEntry) {
  if (row.status === 'unavailable') return '来源记录不可用';
  if (row.status === 'unknown-parent') return '原生分支 · 来源未知';
  if (row.links.length > 1) return row.links.length + ' 个来源';
  return row.links.length ? linkLabel(row.links[0]) : '原始会话';
}

function Graph({ family, current, query, choose }: {
  family: TimelineFamily; current: string; query: string; choose: (id: string) => void;
}) {
  const map = useMemo(() => layout(family.entries), [family]);
  const { rows, edges, lanes } = map;
  const [limit, setLimit] = useState(70);
  const target = rows.findIndex(r => r.entry.id === current);
  const visible = Math.min(rows.length, Math.max(limit, target + 2));
  const width = laneX(lanes - 1, lanes) + 16;
  const node = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (target >= 0) node.current?.scrollIntoView({ block: 'nearest' });
  }, [target, current]);
  return <div className="ht-family">
    {family.cycle && <p className="ht-caution">来源关系存在循环，仅显示可确定的连线。</p>}
    <div className="ht-graph" style={{ '--ht-rail': width + 'px', '--ht-row': rowHeight + 'px' } as React.CSSProperties}>
      <svg className="ht-rails" width={width} height={rowHeight * visible} aria-hidden="true">
        {edges.map((edge, i) => edge.from < visible && <path key={i} className={'ht-lane-' + edge.lane % 5}
          d={edgePath(edge, map)} strokeDasharray={['selection', 'composition'].includes(edge.link.kind) ? '4 5' : undefined}
          opacity={edge.to === target || edge.from === target ? 1 : .68} />)}
        {rows.slice(0, visible).map(({ entry, lane }, i) => <g key={entry.id} className={'ht-lane-' + lane % 5}
          transform={'translate(' + laneX(lane, lanes) + ' ' + center(i) + ')'}>
          {i === target && <circle r="12" fill="currentColor" opacity=".15" />}
          {entry.links.length > 1 ? <rect x="-5" y="-5" width="10" height="10" rx="2" transform="rotate(45)" fill="currentColor" /> :
            <circle r={i === target ? 6.5 : 4.8} stroke="currentColor" strokeWidth="2.2" fill={i === target ? 'currentColor' : 'var(--ht-sidebar)'} />}
          {i === target && <circle r="2.5" fill="var(--hc-paper)" />}
        </g>)}
      </svg>
      {rows.slice(0, visible).map(({ entry }, i) => {
        const selected = i === target;
        const dim = !!query && !matches(entry, query);
        return <button key={entry.id} ref={selected ? node : undefined} className="ht-row" type="button"
          aria-pressed={selected} data-related={dim} onClick={() => choose(entry.id)} title={entry.title + '\n' + entry.id}>
          <span className="ht-row-body">
            <span className="ht-row-title" dir="auto">{entry.title}</span>
            <span className="ht-row-info"><time>{timeOf.format(entry.createdAt)}</time>
              <span>{entry.links.length > 1 && <IconLayersOutlineRegular size={13} />}{detail(entry)}</span>
            </span>
          </span>
        </button>;
      })}
    </div>
    {rows.length > visible && <Button size="sm" onClick={() => setLimit(visible + 70)}>更多关联会话 · 还剩 {rows.length - visible} 个</Button>}
  </div>;
}

const matches = (r: TimelineEntry, query: string) => (r.title + ' ' + r.id).toLocaleLowerCase().includes(query);
export function SessionMap({ entries, current, choose, refresh, listing, error }: {
  entries: TimelineEntry[]; current: string; choose: (id: string) => void; refresh: () => void; listing: boolean; error: string;
}) {
  const [search, setSearch] = useState('');
  const [tests, setTests] = useState(false);
  const [connectedOnly, setConnectedOnly] = useState(false);
  const [limit, setLimit] = useState(45);
  const [overview, setOverview] = useState(false);
  const query = search.toLocaleLowerCase().trim();
  const visible = useMemo(() => entries.filter(r => tests || !r.testFixture || !!query || r.id === current),
    [entries, tests, !!query, current]);
  const related = useMemo(() => families(visible), [visible]);
  const activeFamily = related.find(f => f.entries.some(e => e.id === current));
  const groups = useMemo(() => related.filter(f => (!connectedOnly || f.entries.some(r => r.links.length || r.status))
    && (!query || f.entries.some(row => matches(row, query)))), [related, connectedOnly, query]);
  const selected = groups.findIndex(f => f.entries.some(e => e.id === current));
  const size = Math.max(limit, selected + 1);
  const count = groups.reduce((n, f) => n + f.entries.length, 0);
  const hasTests = entries.some(r => r.testFixture);
  function clear() { setSearch(''); setConnectedOnly(false); setLimit(45); }
  return <aside className="ht-sidebar" aria-label="会话图谱">
    <header className="ht-sidebar-head">
      <div className="hc-flex"><h2>会话图谱 <span>{count}</span></h2>
        <div className="hc-inline">
          <Button size="sm" disabled={!activeFamily || listing} onClick={() => setOverview(true)}
            icon={<IconFullscreenOutlineRegular size={15} />}>分支全景图</Button>
          <Tool name="refresh" label="刷新时间线" disabled={listing} onClick={refresh} />
        </div></div>
      <div className="ht-search"><Input value={search} placeholder="搜索会话名称或 ID" aria-label="搜索时间线"
        icon={<IconSearchOutlineRegular size={16} />} onChange={e => { setSearch(e.target.value); setLimit(45); }} />
        {search && <Tool name="close" label="清除时间线搜索" onClick={() => setSearch('')} />}</div>
      <div className="ht-filter">
        <button type="button" aria-pressed={!connectedOnly} onClick={() => setConnectedOnly(false)}>全部会话</button>
        <button type="button" aria-pressed={connectedOnly} onClick={() => setConnectedOnly(true)}>有关联</button>
        {hasTests && <Checkbox label="显示测试" checked={tests} onChange={setTests} />}
      </div>
    </header>
    <div className="ht-family-list hc-scroll" aria-busy={listing}>
      {error && <p className="ht-caution" role="alert">{error} <button className="ht-link" onClick={refresh}>重试</button></p>}
      {listing && <p className="ht-small" role="status">正在更新会话关系…</p>}
      {!error && !listing && !groups.length && <div className="hc-placeholder">
        {query || connectedOnly ? <>没有匹配的会话。<button type="button" className="ht-link" onClick={clear}>查看全部</button></>
          : <>这里还没有会话。在 Harness 中完成一轮对话后，刷新时间线。</>}
      </div>}
      {!!query && !!groups.length && <p className="ht-small">同时保留匹配会话的上下游关系</p>}
      {!!current && selected < 0 && !listing && !!groups.length && <button className="ht-link ht-reveal" onClick={clear}>显示当前会话 · {shortId(current)}</button>}
      {groups.slice(0, size).map(group => <Graph key={group.entries[0].id} family={group}
        current={current} query={query} choose={choose} />)}
      {groups.length > size && <Button onClick={() => setLimit(size + 45)}>加载更多会话</Button>}
    </div>
    <footer className="ht-legend"><span><i />分支</span><span><i />选段与编排</span><span>组内从早到晚</span></footer>
    {overview && activeFamily && <GraphDialog family={activeFamily} current={current} cancel={() => setOverview(false)}
      choose={id => { setOverview(false); choose(id); }} />}
  </aside>;
}
