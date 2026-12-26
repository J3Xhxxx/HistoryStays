import React, { useState } from 'react';
import { Button, Input, Modal, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import { PAGE_SIZE, sourceIds, sourceLetter, type Board, type Views, type resolveBoard } from './board.js';
import { Glyph, Origin, Pager, shortId, Transcript } from './controls.js';

export interface ReviewProps {
  board: Board;
  views: Views;
  content: ReturnType<typeof resolveBoard>;
  names: ReadonlyMap<string, string>;
  title: string;
  busy: boolean;
  staged: number;
  onTitle: (title: string) => void;
  onWorkspace: (id: string) => void;
  onCreate: () => void;
  onClose: () => void;
}
export function ReviewDialog({ board, views, content, names, title, busy, staged, onTitle, onWorkspace, onCreate, onClose }: ReviewProps) {
  const [copied, setCopied] = useState('');
  const sources = sourceIds(board);
  const workspace = views.get(board.workspaceId);
  const invalidTitle = new TextEncoder().encode(title.trim().replace(/\s+/gu, ' ')).length > 240;
  async function copy() {
    const text = content.messages.map(m => (m.role === 'user' ? '你' : '助手') + '\n' + m.text).join('\n\n');
    try { setCopied(await writeClipboard(text) ? '已复制问答文本' : '未能写入剪贴板'); }
    catch { setCopied('未能写入剪贴板'); }
  }
  const [start, setStart] = useState(0);
  return <Modal open title="预览新会话" closeLabel="关闭预览" onClose={() => { if (!busy) onClose(); }}
    className="hc-modal hc-review" contentClassName="hc-modal-content"
    footer={<><Button onClick={onClose} disabled={busy}>返回编排</Button>
      <Button variant="primary" disabled={busy || !!content.problem || !workspace || invalidTitle || !content.turns.length}
        onClick={onCreate}>{busy ? '正在创建…' : '创建并打开新会话'}</Button></>}>
    <div className="hc-dialog-inner">
      <div className="hc-settings">
        <label><span>新会话名称（可选）</span><Input aria-label="新会话名称" placeholder="使用 DSH 默认标题" maxLength={240}
          disabled={busy} value={title} onChange={e => onTitle(e.target.value)} /></label>
        <label><span>工作区与代理预设取自</span><select aria-label="工作区来源" disabled={busy || sources.length === 1}
          onChange={e => onWorkspace(e.target.value)} value={board.workspaceId}>
          {sources.map((id, i) => <option key={id} value={id}>{sourceLetter(i)} · {names.get(id) || shortId(id)} · {shortId(id)}</option>)}
        </select></label>
      </div>
      {invalidTitle && <p role="alert" className="hc-warning">名称超过 240 个 UTF-8 字节，请缩短。</p>}
      <p className="hc-path" dir="auto"><Glyph name="folder" />{workspace?.workspace}{workspace?.agentPreset && ' · ' + workspace.agentPreset}</p>
      <div className="hc-flex hc-preview-summary">
        <strong>{content.turns.length} 轮 · {content.messages.length} 条消息 · {content.characters.toLocaleString()} 字符</strong>
        <Button size="sm" aria-label="复制问答" disabled={busy} icon={<Glyph name="copy" size={14} />} onClick={() => void copy()}>复制问答</Button>
      </div>
      {copied && <p className="hc-meta" role="status">{copied}</p>}
      <p className="hc-hint">以下问答将按此顺序进入新会话。标题、来源标签和序号不会作为消息发送。原会话保持不变。</p>
      {staged > 0 && <p className="hc-repeats">素材区还有 {staged} 轮仅勾选，未加入本次编排。需要它们时，请返回并点击「逐轮加入」或「合为一组」。</p>}
      {content.repeats > 0 && <p className="hc-repeats">其中 {content.repeats} 轮重复引用了相同原文，创建时会按编排保留每一份。</p>}
      <Pager label="消息预览" total={content.turns.length} start={start} onChange={setStart} />
      {content.turns.slice(start, start + PAGE_SIZE).map(({ piece, sourceId, block, messages, repeatOf }, index) =>
        <section key={start + index} className="hc-preview-turn">
          <div className="hc-preview-label"><strong>{start + index + 1}</strong>
            <span>{sourceLetter(sources.indexOf(sourceId))} · {names.get(sourceId) || shortId(sourceId)} · Q{piece.chronology}</span>{piece.ranges && <span className="hc-clip">摘取</span>}
            {repeatOf && <span className="hc-clip">与第 {repeatOf} 轮相同</span>}
            <Origin block={block} /></div>
          <Transcript messages={messages} />
        </section>)}
    </div>
  </Modal>;
}
