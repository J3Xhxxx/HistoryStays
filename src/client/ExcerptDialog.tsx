import React, { useState } from 'react';
import { Button, Checkbox, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { extractMessages, fullRanges, type MessageRange } from '../core/excerpts.js';
import type { SelectorBlock } from '../dsh/selectorTypes.js';
import { sourceOffset } from './board.js';
import { Origin, Transcript } from './controls.js';

interface Props {
  block: SelectorBlock;
  ranges?: MessageRange[];
  editing: boolean;
  onClose: () => void;
  onApply: (ranges?: MessageRange[]) => void;
}

export function ExcerptDialog({ block, ranges, editing, onClose, onApply }: Props) {
  const full = fullRanges(block.messages);
  const [chosen, setChosen] = useState(ranges ?? full);
  const [highlight, setHighlight] = useState<MessageRange>();
  const [showPreview, setShowPreview] = useState(false);
  let messages: SelectorBlock['messages'] = [];
  let issue = '';
  try { messages = extractMessages(block.messages, chosen); }
  catch (e) { issue = (e as Error).message; }
  function set(index: number, range?: MessageRange) {
    const others = chosen.filter(c => c.messageIndex !== index);
    setChosen(range ? [...others, range].sort((a, b) => a.messageIndex - b.messageIndex) : others);
    setHighlight(undefined);
  }
  const isFull = chosen.length === full.length && chosen.every((r, i) => r.start === 0 && r.end === full[i].end);
  return <Modal open title={'摘取原文 · Q' + block.chronology} closeLabel="关闭摘取" onClose={onClose}
    className="hc-modal hc-excerpt" contentClassName="hc-modal-content"
    footer={<><Button onClick={onClose}>取消</Button>
      <Button variant="outline" disabled={!!highlight || (!!issue && !showPreview)} onClick={() => setShowPreview(!showPreview)}>{showPreview ? '继续摘取' : '预览本块'}</Button>
      <Button variant="primary" disabled={!!issue || !!highlight} onClick={() => onApply(isFull ? undefined : chosen)}>{editing ? '应用摘取' : '加入编排'}</Button></>}>
    <div className="hc-dialog-inner">
      <div className="hc-flex"><Origin block={block} /><Button size="sm" onClick={() => { setChosen(full); setHighlight(undefined); setShowPreview(false); }}>恢复整轮</Button></div>
      {showPreview ? <Transcript messages={messages} /> : <>
        <p className="hc-hint">在原文中选中文字，再点「只保留选中部分」。每条消息可截取一段，复制积木后可以摘取另一段。</p>
        {block.messages.map((message, i) => {
          const current = chosen.find(r => r.messageIndex === i);
          const clipped = current && (current.start !== 0 || current.end !== message.text.length);
          const selection = highlight?.messageIndex === i ? highlight : undefined;
          const role = (message.role === 'user' ? '提问' : '回答') + (block.messages.length > 2 ? ' ' + (i + 1) : '');
          return <section key={i} className={'hc-extract-row' + (current ? '' : ' hc-skipped')}>
            <div className="hc-flex">
              <Checkbox label={'保留' + role} checked={!!current} onChange={enabled => set(i, enabled ? full[i] : undefined)} />
              <span className="hc-meta">{current ? (clipped ? '已摘取 ' : '全文 ') + (current.end - current.start).toLocaleString() + ' 字符' : '已排除'}</span>
            </div>
            <textarea readOnly aria-label={role + '原文'} value={message.text.replace(/\r\n?/g, '\n')} dir="auto" disabled={!current}
              rows={Math.min(10, Math.max(3, message.text.split('\n').length + Math.floor(message.text.length / 65)))}
              onKeyDown={event => {
                // In a read-only Chromium textarea Ctrl+Home can move the document
                // selection outside the field. Keep both anchor and focus in the text.
                if (!(event.ctrlKey || event.metaKey) || !['Home', 'End'].includes(event.key)) return;
                event.preventDefault(); event.stopPropagation();
                const field = event.currentTarget;
                const end = event.key === 'Home' ? 0 : field.value.length;
                const anchor = event.shiftKey
                  ? (field.selectionDirection === 'backward' ? field.selectionEnd : field.selectionStart) : end;
                field.setSelectionRange(Math.min(anchor, end), Math.max(anchor, end), end < anchor ? 'backward' : 'forward');
                field.scrollTop = end ? field.scrollHeight : 0;
              }}
              onSelect={event => {
                const { selectionStart: start, selectionEnd: end } = event.currentTarget;
                if (start < end) setHighlight({ messageIndex: i, start: sourceOffset(message.text, start), end: sourceOffset(message.text, end) });
                else setHighlight(previous => previous?.messageIndex === i ? undefined : previous);
              }} />
            <div className="hc-extract-actions">
              <Button size="sm" variant={selection ? 'primary' : 'outline'} disabled={!selection || !current} onMouseDown={e => e.preventDefault()}
                onClick={() => { if (selection) set(i, selection); }}>只保留选中部分</Button>
              {selection && <Button size="sm" onClick={() => setHighlight(undefined)}>放弃选区</Button>}
              {clipped && <Button size="sm" onClick={() => set(i, full[i])}>恢复全文</Button>}
            </div>
            {clipped && <div className="hc-kept"><strong>已保留</strong><pre dir="auto">{message.text.slice(current.start, current.end)}</pre></div>}
          </section>;
        })}
      </>}
      {highlight && <p className="hc-hint" role="status">选区尚未应用。请先保留或放弃选中的文字。</p>}
      {issue && <p className="hc-warning" role="alert">{issue}</p>}
    </div>
  </Modal>;
}
