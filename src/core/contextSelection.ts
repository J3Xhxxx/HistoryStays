import type { ContextTurn } from './normalizeTurn.js';

export function selectTurns(turns: ContextTurn[], ids: string[]): ContextTurn[] {
  const selected = new Set(ids);
  for (const id of selected) if (!turns.some(t => t.turnId === id)) throw new Error(`Unknown turn: ${id}`);
  return turns.map(t => ({ ...t, selected: selected.has(t.turnId) }));
}

export function formatSelection(indices: number[]): string {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i]; let end = start;
    while (sorted[i + 1] === end + 1) end = sorted[++i];
    ranges.push(start === end ? `Q${start}` : `Q${start}-Q${end}`);
  }
  return ranges.join(', ');
}
