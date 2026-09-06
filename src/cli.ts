#!/usr/bin/env node
import { connect } from './codex/appServer.js';
import { listThreads, readThread, createSelectiveThread } from './codex/threads.js';
import { normalizeTurn } from './core/normalizeTurn.js';
import { selectTurns, formatSelection } from './core/contextSelection.js';
import { checkbox, select, confirm } from '@inquirer/prompts';

const safe = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').replace(/\s+/g, ' ');

async function main() {
  const command = process.argv[2];
  if (command === '--help' || command === '-h') { console.log('HistoryStays / ContextDeck v0.0.1\nUsage: contextdeck [list | read <thread-id>]\nNo arguments: select a session and check turns with Space; Enter confirms.\nDEBUG=contextdeck:* enables metadata-only diagnostics.'); return; }
  if (command && command !== 'list' && command !== 'read') throw new Error('Unknown command. Use --help.');
  if (command === 'read' && !process.argv[3]) throw new Error('Usage: contextdeck read <thread-id>');
  if (!command && (!process.stdin.isTTY || !process.stdout.isTTY)) throw new Error('Interactive selection requires a terminal. Use list or read <thread-id> for read-only output.');
  const rpc = await connect();
  try {
    if (command === 'read') {
      const source = await readThread(rpc, process.argv[3]);
      for (const t of source.turns.map((t, i) => normalizeTurn(source.id, t, i))) console.log(`Q${t.index} ${safe(t.userText)}\nAssistant: ${safe(t.assistantText)}${t.issues.length ? '\nUnavailable: ' + t.issues.join('; ') : ''}\n`);
      if (!source.turns.length) console.log('This thread has no turns.');
      return;
    }
    const sessions = await listThreads(rpc);
    if (command === 'list') { for (const t of sessions) console.log(`${t.id}  ${safe(t.title).slice(0, 100)}`); return; }
    if (!sessions.length) throw new Error('No local non-archived Codex sessions found.');
    const id = await select({ message: 'Select a Codex session:', choices: sessions.map(t => ({ value: t.id, name: `${safe(t.title).slice(0, 100)} (${t.id})` })), pageSize: 15 });
    const source = await readThread(rpc, id);
    if (!source.turns.length) throw new Error('This thread has no turns.');
    const turns = source.turns.map((t, i) => normalizeTurn(id, t, i));
    const ids = await checkbox({ message: 'Select turns to preserve (Space toggles, Enter continues):', choices: turns.map(t => ({ value: t.turnId, name: `Q${t.index} ${safe(t.userText).slice(0, 160)}`, disabled: t.issues.length ? t.issues.join('; ') : false })), pageSize: 15, validate: ids => ids.length > 0 || 'Select at least one usable turn.' });
    const selected = selectTurns(turns, ids);
    const summary = formatSelection(selected.filter(t => t.selected).map(t => t.index));
    console.log(`Selected: ${summary}`);
    if (!await confirm({ message: 'Create selective context thread?', default: true })) return;
    const newId = await createSelectiveThread(rpc, source, selected);
    console.log(`\n✓ Selective-context thread created\n\nSource thread:\n${id}\n\nNew thread:\n${newId}\n\nSelected turns:\n${summary}\n\nResume with:\ncodex resume ${newId}`);
  }
  finally { await rpc.close(); }
}
main().catch(error => { if (error.name === 'ExitPromptError') { console.log('Cancelled.'); return; } console.error(`HistoryStays: ${safe(error.message)}`); if (process.env.DEBUG?.includes('contextdeck')) console.error(error.stack); process.exitCode = 1; });
