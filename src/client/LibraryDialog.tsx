import React, { useState } from 'react';
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { listRecipes, newRecipe, removeRecipe, saveRecipe, type Recipe } from './recipes.js';
import { sourceIds, totalPieces, type Board } from './board.js';
import { Tool } from './controls.js';

interface Props {
  board: Board;
  onClose: () => void;
  onLoad: (recipe: Recipe, append: boolean) => void;
  onSaved: (name: string) => void;
}
export function LibraryDialog({ board, onClose, onLoad, onSaved }: Props) {
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState('');
  const [error, setError] = useState('');
  const [data, setData] = useState(() => {
    try { return listRecipes(window.localStorage); }
    catch { return null; }
  });
  function save() {
    try {
      const recipe = newRecipe(name, board);
      saveRecipe(window.localStorage, recipe); onSaved(recipe.name);
    } catch { setError('无法保存方案。请确认本地存储可用且有足够空间。'); }
  }
  function remove(recipe: Recipe) {
    try { removeRecipe(window.localStorage, recipe); setData(listRecipes(window.localStorage)); setDeleting(''); }
    catch (e) { setError((e as Error).message); }
  }
  return <Modal open title="我的方案" onClose={onClose} closeLabel="关闭方案" className="hc-modal hc-library" contentClassName="hc-modal-content">
    <div className="hc-dialog-inner">
      <p className="hc-hint">仅在当前客户端保存方案名、顺序和原文引用。再次使用时会核对原文。移除方案不会删除任何会话。</p>
      {board.cards.length > 0 && <form className="hc-save" onSubmit={e => { e.preventDefault(); save(); }}>
        <Input data-modal-autofocus aria-label="方案名称" placeholder="给当前编排起个名字" maxLength={80} value={name} onChange={e => setName(e.target.value)} />
        <Button type="submit" variant="primary" disabled={!name.trim() || !data}>保存当前方案</Button>
      </form>}
      {error && <p role="alert" className="hc-warning">{error}</p>}
      {!data && <p role="alert">此客户端未开放本地存储，仍可继续编排和创建会话。</p>}
      {!!data?.damaged && <p role="alert" className="hc-warning">有 {data.damaged} 份方案无法读取，已保留原始记录。请检查客户端备份。</p>}
      {data && !data.recipes.length && <p className="hc-hint hc-center">暂无已保存的方案。加入问答后，可以在这里保存。</p>}
      {data?.recipes.map(recipe => <div className="hc-recipe" key={recipe.id}>
        <div><h3>{recipe.name}</h3>
          <p className="hc-meta">{totalPieces(recipe.board)} 轮 · {sourceIds(recipe.board).length} 个来源 · {new Date(recipe.savedAt).toLocaleDateString()}</p>
        </div>
        {deleting === recipe.id ? <div className="hc-actions"><Button size="sm" onClick={() => setDeleting('')}>取消</Button>
          <Button size="sm" variant="outline" onClick={() => remove(recipe)}>确认移除方案</Button></div> :
          <div className="hc-actions">
            <Button size="sm" variant="outline" onClick={() => onLoad(recipe, false)}>载入</Button>
            {board.cards.length > 0 && <Button size="sm" onClick={() => onLoad(recipe, true)}>追加</Button>}
            <Tool name="clear" label={'移除方案 ' + recipe.name} onClick={() => setDeleting(recipe.id)} />
          </div>}
      </div>)}
    </div>
  </Modal>;
}
