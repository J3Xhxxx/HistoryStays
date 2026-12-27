import React, { useState } from 'react';
import { Button, IconGitBranchOutlineRegular, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { SelectorBlock, SelectorPreview } from '../dsh/selectorTypes.js';
import { compact } from './controls.js';

export function ForkDialog({ view, title, block, busy, cancel, confirm }: {
  view: SelectorPreview; title: string; block: SelectorBlock; busy: boolean; cancel: () => void; confirm: (name: string) => void;
}) {
  const [name, setName] = useState(() => Array.from(title).slice(0, 32).join('') + ' · Q' + block.chronology + ' 分支');
  const normalized = name.trim().replace(/\s+/gu, ' ');
  const invalid = new TextEncoder().encode(normalized).length > 240;
  const at = block.chronology;
  const skipped = view.blocks.length - at - 1;
  const incomplete = view.blocks.slice(0, at).filter(b => b.issues.length).length;
  return <Modal open title={'从 Q' + at + ' 创建分支'} closeLabel="取消分支" onClose={() => { if (!busy) cancel(); }}
    className="hc-modal ht-modal" contentClassName="hc-modal-content"
    footer={<><Button disabled={busy} onClick={cancel}>取消</Button>
      <Button variant="primary" className="ht-primary" disabled={busy || !normalized || invalid} icon={<IconGitBranchOutlineRegular size={16} />}
        onClick={() => confirm(normalized)}>{busy ? '正在创建…' : '创建分支'}</Button></>}>
    <div className="hc-dialog-inner ht-fork-dialog">
      <label>分支名称<Input value={name} aria-label="分支名称" maxLength={240} onChange={e => setName(e.target.value)} /></label>
      {invalid && <p className="hc-warning">名称超过 240 个 UTF-8 字节，请缩短。</p>}
      <div className="ht-cut">
        <div className="ht-fork-root">{title}</div>
        <div className="ht-fork-point"><span>Q{at}</span>{compact(block.userText, 85)}</div>
        <div className="ht-fork-new"><IconGitBranchOutlineRegular size={17} />{normalized || '未命名分支'}</div>
      </div>
      <p>新会话将继承 <strong>{at ? 'Q0 至 Q' + at : 'Q0'}，共 {at + 1} 轮</strong>。{skipped ? '之后的 ' + skipped + ' 轮不会进入分支。' : '这是当前的最后一轮。'}原会话保持不变。</p>
      <p className="ht-note">这是 DSH 原生分支，会保留分叉点之前的完整事件，包括工具记录和附件引用。{incomplete ? '其中有 ' + incomplete + ' 轮不完整或缺少文本。' : ''}只想保留部分问答原文时，请使用「自由编排」。</p>
    </div>
  </Modal>;
}
