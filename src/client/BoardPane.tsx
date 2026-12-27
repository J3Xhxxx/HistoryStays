import React, { useRef, useState } from 'react';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { compact, Glyph, Origin, Pager, shortId, Tool, Transcript } from './controls.js';
import { dropIndex, PAGE_SIZE, sourceLetter, totalPieces, type Card, type Edit, type History, type ResolvedCard } from './board.js';

export type Drag = { kind: 'add'; cards: Card[] } | { kind: 'move'; key: string } | { kind: 'session'; id: string };
interface Props {
  history: History;
  resolved: ResolvedCard[];
  sourceIds: string[];
  names: ReadonlyMap<string, string>;
  locked: boolean;
  drag: Drag | null;
  startDrag: (e: React.DragEvent, value: Drag) => void;
  endDrag: () => void;
  dropSession: (sourceId: string, at: number) => void;
  edit: (edit: Edit) => boolean;
  inspect: (card: ResolvedCard) => void;
  excerpt: (card: ResolvedCard) => void;
  reveal: (card: Card) => void;
  verify: () => void;
  focusBoard: React.RefObject<HTMLDivElement>;
  start: number;
  onPage: (index: number) => void;
}

const ordinal = (value: number) => String(value).padStart(2, '0');
export function BoardPane(props: Props) {
  const { history: h, resolved, sourceIds, names, locked, drag, startDrag, endDrag, edit, inspect, excerpt, reveal, verify, focusBoard } = props;
  const [boundary, setBoundary] = useState<number>();
  const [position, setPosition] = useState<{ key: string; from: number; value: string }>();
  const list = useRef<HTMLDivElement>(null);
  const cards = h.board.cards;
  const { start, onPage } = props;
  const end = Math.min(cards.length, start + PAGE_SIZE);
  const from = drag?.kind === 'move' ? cards.findIndex(c => c.key === drag.key) : -1;
  const ids = new Map(sourceIds.map((id, i) => [id, i]));
  function dragOver(e: React.DragEvent) {
    if (!drag || locked) return;
    e.preventDefault(); e.dataTransfer.dropEffect = drag.kind === 'move' ? 'move' : 'copy';
    setBoundary(findBoundary(e.clientY));
    const container = list.current!;
    const rect = container.getBoundingClientRect();
    if (e.clientY < rect.top + 46) container.scrollBy(0, -22);
    else if (e.clientY > rect.bottom - 46) container.scrollBy(0, 22);
  }
  function findBoundary(clientY: number) {
    const rows = list.current?.children;
    if (!rows) return cards.length;
    let low = 0, high = end - start;
    while (low < high) {
      const i = Math.floor((low + high) / 2);
      const rect = rows[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) high = i; else low = i + 1;
    }
    return start + low;
  }
  function drop(e: React.DragEvent) {
    if (!drag || locked) return;
    e.preventDefault(); e.stopPropagation();
    const index = findBoundary(e.clientY);
    if (drag.kind === 'session') props.dropSession(drag.id, index);
    else if (drag.kind === 'add') edit({ type: 'insert', cards: drag.cards, at: index });
    else if (from >= 0) edit({ type: 'move', key: drag.key, to: dropIndex(from, index) });
    setBoundary(undefined); endDrag();
  }
  function move(key: string, to: number) {
    if (edit({ type: 'move', key, to })) requestAnimationFrame(() => {
      const element = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-hc-row]') ?? [])
        .find(el => el.dataset.hcRow === key);
      element?.scrollIntoView({ block: 'nearest' }); element?.focus({ preventScroll: true });
    });
  }
  return <section className="hc-arrange" aria-label="上下文编排" ref={focusBoard} tabIndex={-1}>
    <div className="hc-pane-top hc-board-top">
      <div className="hc-flex">
        <h2>上下文编排 <span className="hc-count">{cards.length} 块</span></h2>
        <div className="hc-actions">
          <Tool name="undo" label="撤销 (Ctrl+Z)" disabled={locked || !h.past.length} onClick={() => edit({ type: 'undo' })} />
          <Tool name="redo" label="重做 (Ctrl+Shift+Z)" disabled={locked || !h.future.length} onClick={() => edit({ type: 'redo' })} />
          <Tool name="refresh" label="重新核对全部来源" disabled={locked || !cards.length} onClick={verify} />
          <Tool name="clear" label="清空编排（可撤销）" disabled={locked || !cards.length} onClick={() => edit({ type: 'clear' })} />
        </div>
      </div>
      <div className="hc-hint">{cards.length ? '从上到下发送 · 拖动手柄或按 Alt + ↑ ↓ 调整顺序' : '拖入问答，或把整个会话作为一组加入。'}</div>
      <Pager label="编排" total={cards.length} start={start} onChange={onPage} />
    </div>
    <div key={start} className={'hc-scroll hc-board-list' + (drag ? ' hc-dropping' : '')} ref={list}
      onDragOver={dragOver} onDrop={drop}
      onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setBoundary(undefined); }}>
      {!cards.length && <div className="hc-empty">
        <div className="hc-illustration" aria-hidden="true">
          <svg viewBox="0 0 188 112" fill="none"><g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="29" y="12" width="126" height="35" rx="9" className="hc-sketch-top" />
            <path d="M54 25h61M54 33h38" /><path strokeWidth="3" strokeDasharray=".1 5" d="M41 24v11m5-11v11" />
            <rect x="29" y="59" width="126" height="37" rx="9" strokeDasharray="4 5" opacity=".5" />
            <g transform="rotate(-7 95 76)"><rect x="52" y="56" width="121" height="36" rx="9" className="hc-sketch-card" />
              <path d="M77 70h56M77 78h35" /><path strokeWidth="3" strokeDasharray=".1 5" d="M64 68v12m5-12v12" /></g>
            <path d="m129 75 2 23 6-7 6 10 5-3-6-10 10-1-23-12Z" className="hc-sketch-pointer" />
          </g></svg>
        </div>
        <h3>{drag ? '松开，加入第一块' : '从一段对话开始'}</h3>
        <p>选取需要的问答，再切换到其他会话继续拼接。原会话始终保留。</p>
      </div>}
      {resolved.slice(start, end).map((row, localIndex) => {
        const index = start + localIndex;
        const { card, pieces, problem } = row;
        const group = card.pieces.length > 1;
        const first = pieces[0];
        const title = names.get(card.sourceId) || shortId(card.sourceId);
        const sourceIndex = ids.get(card.sourceId)!;
        const label = '第 ' + (index + 1) + ' 块';
        return <article key={card.key} data-hc-row={card.key} tabIndex={0} aria-label={label}
          className={['hc-card', 'hc-tone-' + (sourceIndex % 5), group ? 'hc-group' : '', problem ? 'hc-problem' : '', drag && from === index ? 'hc-lifted' : '',
            drag && boundary === index ? 'hc-before' : '', drag && boundary === end && index === end - 1 ? 'hc-after' : ''].join(' ')}
          onKeyDown={e => {
            if (!e.altKey || locked || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault(); e.stopPropagation();
            move(card.key, e.key === 'Home' ? 0 : e.key === 'End' ? cards.length - 1 : index + (e.key === 'ArrowUp' ? -1 : 1));
          }}>
          <div className="hc-handle" draggable={!locked} aria-label={'拖动' + label} title="拖动改变顺序"
            onDragStart={e => startDrag(e, { kind: 'move', key: card.key })} onDragEnd={endDrag}>
            <span>{ordinal(index + 1)}</span><Glyph name="drag" size={20} />
          </div>
          <div className="hc-card-body">
            <div className="hc-card-head">
              <button type="button" disabled={locked} className={'hc-source-tag hc-tone-' + (sourceIndex % 5)}
                aria-label={'定位来源 ' + sourceLetter(sourceIndex) + ' · Q' + card.pieces[0].chronology + ' · ' + title}
                title={'查看来源 · ' + title + '\n' + card.sourceId} onClick={() => reveal(card)}>
                <span className="hc-letter">{sourceLetter(sourceIndex)}</span><span dir="auto">{title}</span>
              </button>
              <span className="hc-qid">{group ? card.pieces.length + ' 轮一组' : 'Q' + card.pieces[0].chronology}</span>
              {!group && card.pieces[0].ranges && <span className="hc-clip">摘取</span>}
              {!!pieces.some(p => p.repeatOf) && <span className="hc-clip">{group ? '含重复问答' : '重复引用'}</span>}
            </div>
            {problem ? <p className="hc-warning">{problem}</p> : <>
              <button className="hc-card-summary" type="button" onClick={() => inspect(row)} title="查看本块完整内容">
                <span className="hc-question" dir="auto">{compact(first.messages[0].text)}</span>
                {group ? <span className="hc-answer" dir="auto">至 Q{pieces.at(-1)!.block.chronology} · {compact(pieces.at(-1)!.messages[0].text)}</span>
                  : <span className="hc-answer" dir="auto">{compact(first.messages.find(m => m.role === 'assistant')!.text)}</span>}
              </button>
              {!group && <Origin block={first.block} />}
            </>}
            <div className="hc-edit-row">
              <div className="hc-actions">{group ? <Button size="sm" icon={<Glyph name="split" size={14} />} disabled={locked}
                aria-label={'拆分' + label} onClick={() => edit({ type: 'split', key: card.key })}>拆分</Button>
                : <Button size="sm" disabled={locked || !!problem} aria-label={'摘取' + label} onClick={() => excerpt(row)}>摘取</Button>}
              {cards.length > 4 && <Button size="sm" disabled={locked} aria-label={label + '移到指定位置'}
                onClick={() => setPosition({ key: card.key, from: index, value: String(index + 1) })}>移到…</Button>}</div>
              <div className="hc-actions">
                <Tool name="up" label={'上移' + label} disabled={locked || index === 0} onClick={() => move(card.key, index - 1)} />
                <Tool name="down" label={'下移' + label} disabled={locked || index === cards.length - 1} onClick={() => move(card.key, index + 1)} />
                <Tool name="copy" label={'复制' + label} disabled={locked || !!problem} onClick={() => edit({ type: 'duplicate', key: card.key })} />
                <Tool name="close" label={'移除' + label} disabled={locked} onClick={() => edit({ type: 'remove', key: card.key })} />
              </div>
            </div>
          </div>
        </article>;
      })}
      {!!cards.length && <div className="hc-board-end" aria-hidden="true"><Glyph name="check" size={13} /> 共 {totalPieces(h.board)} 轮问答</div>}
    </div>
    {position && <Modal open title={'移动第 ' + (position.from + 1) + ' 块'} closeLabel="取消移动" onClose={() => setPosition(undefined)}
      className="hc-modal hc-position" contentClassName="hc-modal-content">
      <form className="hc-position-form" onSubmit={e => {
        e.preventDefault();
        const next = Number(position.value);
        if (locked || !Number.isSafeInteger(next) || next < 1 || next > cards.length) return;
        setPosition(undefined); move(position.key, next - 1);
      }}>
        <label>目标位置（1–{cards.length}）<input type="number" min={1} max={cards.length} step={1} required
          aria-label="目标位置" data-modal-autofocus value={position.value} onFocus={e => e.target.select()}
          onChange={e => setPosition({ ...position, value: e.target.value })} /></label>
        <Button type="submit" variant="primary" disabled={locked}>移动</Button>
      </form>
    </Modal>}
  </section>;
}

export function CardContents({ row }: { row: ResolvedCard }) {
  const [start, setStart] = useState(0);
  return <><Pager label="积木内容" total={row.pieces.length} start={start} onChange={setStart} />
    {row.pieces.slice(start, start + PAGE_SIZE).map(({ block, messages }, i) => <section key={start + i} className="hc-preview-turn">
    <div className="hc-inline"><strong>Q{block.chronology}</strong><Origin block={block} /></div>
    <Transcript messages={messages} />
  </section>)}</>;
}
