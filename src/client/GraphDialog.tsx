import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconDownloadOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { branchGraph, cardHeight, cardWidth, graphTitle, portableGraph } from './branchGraph.js';
import { linkLabel, type TimelineFamily } from './timelineLayout.js';

const date = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const paint = [
  ['#126bd1', '#e4f0ff'], ['#027c68', '#dcf5ed'], ['#7556be', '#ede7ff'], ['#aa5816', '#fef0de'],
];
const legend = ['原始会话', '会话分支', '多源编排', '选段与关联'];
const dark = [
  ['#69b2ff', '#1e334d'], ['#4bd5ae', '#143d34'], ['#b49afc', '#382e55'], ['#ffb572', '#462d1b'],
];
export function GraphDialog({ family, current, cancel, choose }: {
  family: TimelineFamily; current: string; cancel: () => void; choose: (id: string) => void;
}) {
  const graph = useMemo(() => branchGraph(family), [family]);
  const [chosen, setChosen] = useState(current);
  const [zoom, setZoom] = useState<number>();
  const [fit, setFit] = useState(1);
  const [notice, setNotice] = useState('');
  const [night, setNight] = useState(() => document.body.hasAttribute('data-ds-dark-theme'));
  const [viewport, setViewport] = useState('');
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<SVGSVGElement>(null);
  const scale = zoom === undefined ? Math.max(.77, fit) : zoom || fit;
  const minZoom = Math.min(.35, fit);
  const palette = night ? dark : paint;
  const ink = night ? '#f5f7fa' : '#1a2435', muted = night ? '#b6c1ce' : '#637080';
  const paper = night ? '#222731' : '#ffffff', background = night ? '#191d26' : '#f4f6fa';
  const active = graph.nodes.find(n => n.entry.id === chosen) ?? graph.nodes.find(n => n.entry.id === current)!;
  const links = graph.lines.filter(e => e.from === active || e.to === active);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      setFit(Math.min(1.15, (el.clientWidth - 2) / graph.width, (el.clientHeight - 2) / graph.height));
      setViewport(el.clientWidth + ':' + el.clientHeight);
    };
    const resize = new ResizeObserver(measure);
    resize.observe(el); measure();
    const observer = new MutationObserver(() => setNight(document.body.hasAttribute('data-ds-dark-theme')));
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
    return () => { resize.disconnect(); observer.disconnect(); };
  }, [graph]);
  function centerOn(id: string, reset = false) {
    const node = graph.nodes.find(n => n.entry.id === id);
    if (!node) return;
    setChosen(id);
    if (reset) setZoom(undefined);
    requestAnimationFrame(() => {
      const el = stage.current;
      const svg = picture.current;
      if (!el || !svg) return;
      const ratio = svg.getBoundingClientRect().width / graph.width;
      el.scrollTo({ left: (node.x + cardWidth / 2) * ratio - el.clientWidth / 2,
        top: (node.y + cardHeight / 2) * ratio - el.clientHeight / 2 });
    });
  }
  useEffect(() => { centerOn(active.entry.id); }, [scale, viewport]);
  function download() {
    if (!picture.current) return;
    const url = URL.createObjectURL(portableGraph(picture.current));
    const a = document.createElement('a');
    a.href = url; a.download = 'HistoryStays-timeline.svg';
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    setNotice('已请求导出 SVG，分享前请检查会话名称。');
  }
  return <Modal open title="分支全景图" closeLabel="关闭全景图" onClose={cancel}
    className="hc-modal ht-overview" contentClassName="hc-modal-content"
    footer={<><Button icon={<IconDownloadOutlineRegular size={16} />} variant="outline" onClick={download}>导出 SVG</Button>
      <Button variant="primary" className="ht-primary" onClick={() => choose(active.entry.id)}>查看此会话</Button></>}>
    <div className="ht-overview-content">
      <div className="ht-overview-bar">
        <div className="ht-key">{legend.map((label, i) => graph.nodes.some(n => n.color === i)
          && <span key={label}><i style={{ background: palette[i][0] }} />{label}</span>)}</div>
        <div className="ht-zoom">
          <button type="button" aria-label="缩小图谱" disabled={scale <= minZoom} onClick={() => setZoom(Math.max(minZoom, scale - .15))}>−</button>
          <button type="button" aria-label="适应窗口" title="适应窗口" onClick={() => setZoom(0)}>{Math.max(1, Math.round(scale * 100))}% · 适应</button>
          <button type="button" aria-label="放大图谱" disabled={scale >= 1.7} onClick={() => setZoom(Math.min(1.7, scale + .15))}>+</button>
          <button type="button" onClick={() => centerOn(current, true)}>定位当前</button>
        </div>
      </div>
      <div className="ht-canvas" ref={stage} tabIndex={0} role="region" aria-label="按分支代次排列的会话关系" style={{ background }}>
        <svg ref={picture} width={graph.width * scale} height={graph.height * scale}
          viewBox={'0 0 ' + graph.width + ' ' + graph.height} xmlns="http://www.w3.org/2000/svg"
          fontFamily="-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif">
          <title>HistoryStays · 分支全景图</title>
          <desc>从左向右依次分支。实线代表分支，虚线代表选段和编排。</desc>
          <rect width="100%" height="100%" fill={background} />
          {graph.lines.map(({ from, to, path, link }, i) => {
            const strong = from === active || to === active;
            const color = palette[to.color][0];
            const dotted = link.kind === 'selection' || link.kind === 'composition';
            return <g key={i} opacity={strong ? 1 : .68}>
              <path d={path} stroke={color} fill="none" strokeWidth={strong ? 2.6 : 2} strokeLinecap="round" strokeDasharray={dotted ? '4 6' : undefined} />
              <circle cx={from.x + cardWidth} cy={from.y + cardHeight / 2} r="4" fill={color} />
            </g>;
          })}
          {graph.nodes.map(n => {
            const { entry } = n;
            const title = graphTitle(entry);
            const [color, fill] = palette[n.color];
            const label = entry.links.length > 1 ? entry.links.length + ' 个来源 · 编排'
              : entry.links.length ? linkLabel(entry.links[0]) : entry.status ? '来源未知' : '原始会话';
            return <g key={entry.id} transform={'translate(' + n.x + ' ' + n.y + ')'} role="button" tabIndex={0}
              aria-label={'选中会话 ' + entry.title} aria-pressed={active === n} className="ht-graph-card"
              onClick={() => setChosen(entry.id)} onDoubleClick={() => choose(entry.id)}
              onKeyDown={e => {
                if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); centerOn(entry.id); }
              }}>
              <rect x="0" y="3" width={cardWidth} height={cardHeight} rx="17" fill="#102343" opacity=".05" />
              <rect width={cardWidth} height={cardHeight} rx="17" fill={paper}
                stroke={active === n ? color : night ? '#424957' : '#dbe1ec'} strokeWidth={active === n ? 2 : 1} />
              {n.level > 0 && <circle cx="0" cy={cardHeight / 2} r="4" fill={paper} stroke={color} strokeWidth="2" />}
              <rect x="15" y="13" rx="7" width={Math.max(69, Array.from(label).length * 11 + 12)} height="21" fill={fill} />
              <text x="24" y="27.5" fontSize="11.5" fontWeight="600" fill={color}>{label}</text>
              <text x="16" y="57" fontSize="15.5" fontWeight="600" fill={ink}>{title}</text>
              <text x="16" y="81" fontSize="12.5" fill={muted}>{date.format(entry.createdAt)}</text>
              {n === active && <circle cx={cardWidth - 22} cy="23" r="5" fill={color} />}
            </g>;
          })}
        </svg>
      </div>
      <div className="ht-graph-detail">
        <strong dir="auto">{active.entry.title}</strong>
        <span>{links.filter(e => e.to === active).length} 个来源 · {links.filter(e => e.from === active).length} 个去向</span>
      </div>
      <div className="ht-graph-links">
        {links.map((edge, i) => {
          const isParent = edge.to === active;
          const other = isParent ? edge.from.entry : edge.to.entry;
          return <button key={i} type="button" onClick={() => centerOn(other.id)}>
            {isParent ? '来自 ' : '前往 '}{other.title} · {linkLabel(edge.link)}
            {edge.link.kind !== 'fork' && edge.link.indices.length > 0 && '（' + edge.link.indices.slice(0, 10).map(i => 'Q' + i).join('、')
              + (edge.link.indices.length > 10 ? '…' : '') + '）'}
          </button>;
        })}
      </div>
      <p className="ht-note" role="status">{notice || (graph.missing ? '有来源缺失或循环，仅展示已确认的连接。' :
        '点击节点查看关系，双击打开时间线。导出图包含会话标题和创建时间，不含问答正文。')}</p>
    </div>
  </Modal>;
}
