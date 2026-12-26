import React from 'react';
import type { SelectorBlock } from '../dsh/selectorTypes.js';
import { PAGE_SIZE } from './board.js';

const shapes = {
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  up: 'M12 20V4m-7 7 7-7 7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  back: 'M20 12H4m7-7-7 7 7 7',
  undo: 'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12',
  redo: 'M15 5l5 5-5 5m5-5H10a6 6 0 0 0 0 12',
  copy: 'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16H3V5a2 2 0 0 1 2-2h11v2',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  stack: 'm12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  save: 'M6 4h12v17l-6-4-6 4V4Z',
  folder: 'M3 7V4h7l2 3h9v13H3V7Zm0 2h18',
  clear: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  cut: 'M4 4v13a3 3 0 1 0 3 3H20M9 4h8a3 3 0 0 1 3 3v8M15 2l-6 6m0-5v5h5',
  check: 'm4 12 5 5L20 6',
  file: 'M6 3h8l5 5v13H5V3h1Zm7 0v6h6M8 13h8m-8 4h5',
  search: 'M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0Zm-2 5 6 6',
  right: 'm9 5 7 7-7 7',
  split: 'M3 4h18v6H3zM3 14h18v6H3z',
  drag: '',
};
export type GlyphName = keyof typeof shapes;
export function Glyph({ name, size = 16 }: { name: GlyphName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
    strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">
    {name === 'drag' ? [5, 12, 19].flatMap(y => [9, 15].map(x => <circle key={x + '-' + y} cx={x} cy={y} r="1.45" fill="currentColor" stroke="none" />))
      : <path d={shapes[name]} />}
  </svg>;
}
export function Tool({ name, label, className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { name: GlyphName; label: string }) {
  return <button type="button" className={'hc-tool ' + className} title={label} aria-label={label} {...props}><Glyph name={name} /></button>;
}
export function Transcript({ messages }: { messages: SelectorBlock['messages'] }) {
  return <div className="hc-transcript">{messages.map((m, i) => <div key={i} className={'hc-line hc-' + m.role}>
    <span>{m.role === 'user' ? '你' : '助手'}</span><pre dir="auto">{m.text}</pre>
  </div>)}</div>;
}
export function Pager({ total, start, onChange, label }: {
  total: number; start: number; onChange: (index: number) => void; label: string;
}) {
  if (total <= PAGE_SIZE) return null;
  return <nav className="hc-pager" aria-label={label + '分页'}>
    <ButtonPage label="上一页" disabled={!start} onClick={() => onChange(start - PAGE_SIZE)} />
    <select aria-label={label + '页码'} value={start} onChange={e => onChange(Number(e.target.value))}>
      {Array.from({ length: Math.ceil(total / PAGE_SIZE) }, (_, page) => {
        const offset = page * PAGE_SIZE;
        return <option key={offset} value={offset}>{offset + 1}–{Math.min(total, offset + PAGE_SIZE)} / {total}</option>;
      })}
    </select>
    <ButtonPage label="下一页" disabled={start + PAGE_SIZE >= total} onClick={() => onChange(start + PAGE_SIZE)} />
  </nav>;
}
function ButtonPage({ label, ...props }: { label: string; disabled: boolean; onClick: () => void }) {
  return <button type="button" {...props}>{label}</button>;
}
export const shortId = (id: string) => id.length > 16 ? id.slice(0, 8) + '…' + id.slice(-4) : id;
export function unavailableReason(issues: readonly string[]) {
  if (issues.includes('Turn is in progress')) return '本轮仍在进行中，完成后请重新读取';
  if (issues.includes('Assistant message was interrupted')) return '回答被中断';
  if (issues.some(i => i.startsWith('Turn is '))) return '本轮未正常完成';
  if (issues.includes('No usable user text') && issues.includes('No assistant text')) return '没有可用的问答文本';
  if (issues.includes('No usable user text')) return '缺少提问文本';
  if (issues.includes('No assistant text')) return '缺少回答文本';
  if (issues.includes('Turn does not begin with a user message')) return '本轮开头没有可用的用户提问';
  return issues.join(' / ');
}
export const compact = (text: string, length = 150) => {
  const preview = text.slice(0, length + 1).replace(/\s+/g, ' ').trim();
  return text.length > length ? preview.slice(0, length) + '…' : preview;
};
export function Origin({ block }: { block: SelectorBlock }) {
  return <span className="hc-origin" title={block.originThreadId + ' / ' + block.originTurnId
    + (block.via ? '\n上次选自 ' + block.via.sourceId + ' / Q' + block.via.chronology : '')}>
    {block.provenance === 'native' ? '本会话' : '继承自 ' + shortId(block.originThreadId) + ' · Q' + block.originIndex}
    {block.excerpted && ' · 原文摘取'}
  </span>;
}
