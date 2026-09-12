#!/usr/bin/env node
import { connect } from './codex/appServer.js';
import { listThreads } from './codex/threads.js';
import { buildVirtualHistory } from './core/virtualHistory.js';
import { createSelectiveBranch } from './core/createBranch.js';
import { selectBlocks } from './core/contextBlock.js';
import { formatSelection } from './core/contextSelection.js';
import { checkbox, select, confirm } from '@inquirer/prompts';
import { safeText as safe, blockCheckboxConfig, blockLabel } from './prompts.js';
import { VERSION } from './version.js';
import { recoverLineage } from './lineage/recover.js';

async function main() {
  const command = process.argv[2];
  if (command === '--help' || command === '-h') { console.log(`HistoryStays v${VERSION}\nContext version control for AI coding agents.\nUsage: historystays [list | read <thread-id> | recover <snapshot-file>]\nNo arguments: select inherited/native context blocks with Space; Enter confirms.\nrecover: restore lineage metadata only; never inject or overwrite existing records.\nHISTORYSTAYS_HOME overrides the default ~/.historystays metadata directory.\nDEBUG=historystays:* enables metadata-only diagnostics.`); return; }
  if (command === 'recover') {
    if (!process.argv[3] || process.argv.length !== 4) throw new Error('Usage: historystays recover <snapshot-file>');
    const result = await recoverLineage(process.argv[3]);
    console.log(`${result.status === 'restored' ? '✓ Lineage restored' : '✓ Matching lineage already present'}\nTarget: ${safe(result.targetThreadId)}\nMetadata: ${safe(result.path)}\nNo Codex history was changed.`);
    return;
  }
  if (command && command !== 'list' && command !== 'read') throw new Error('Unknown command. Use --help.');
  if (command === 'read' && !process.argv[3]) throw new Error('Usage: historystays read <thread-id>');
  if (!command && (!process.stdin.isTTY || !process.stdout.isTTY)) throw new Error('Interactive selection requires a terminal. Use list or read <thread-id> for read-only output.');
  const rpc = await connect();
  try {
    if (command === 'read') {
      const { blocks } = await buildVirtualHistory(process.argv[3], rpc);
      for (const b of blocks) console.log(`${blockLabel(b)}\nOrigin: ${safe(b.originThreadId)} / ${safe(b.originTurnId)}\nUser: ${safe(b.userText)}\nAssistant: ${safe(b.assistantText)}${b.issues.length ? '\nUnavailable: ' + b.issues.join('; ') : ''}\n`);
      if (!blocks.length) console.log('This thread has no context blocks.');
      return;
    }
    const sessions = await listThreads(rpc);
    if (command === 'list') { for (const t of sessions) console.log(`${t.id}  ${safe(t.title).slice(0, 100)}`); return; }
    if (!sessions.length) throw new Error('No local non-archived Codex sessions found.');
    const id = await select({ message: 'Select a Codex session:', choices: sessions.map(t => ({ value: t.id, name: `${safe(t.title).slice(0, 100)} (${t.id})` })), pageSize: 15 });
    const { source, blocks } = await buildVirtualHistory(id, rpc);
    if (!blocks.length) throw new Error('This thread has no context blocks.');
    if (blocks.every(b => b.issues.length)) throw new Error('This thread has no usable completed text blocks. Use read <thread-id> to inspect reasons.');
    const ids = await checkbox(blockCheckboxConfig(blocks));
    const selected = selectBlocks(blocks, ids);
    const summary = formatSelection(selected.filter(b => b.selected).map(b => b.chronology));
    console.log(`Selected: ${summary}`);
    for (const b of selected.filter(b => b.selected)) console.log(`  ${blockLabel(b)}`);
    if (!await confirm({ message: 'Create selective context thread?', default: true })) return;
    const newId = await createSelectiveBranch(rpc, source, selected);
    console.log(`\n✓ Selective-context thread created; lineage saved\n\nSource thread:\n${id}\n\nNew thread:\n${newId}\n\nSelected blocks (virtual chronology):\n${summary}\n\nResume with:\ncodex resume ${newId}`);
  }
  finally { await rpc.close(); }
}
main().catch(error => { if (error.name === 'ExitPromptError') { console.log('Cancelled.'); return; } console.error(`HistoryStays: ${safe(error.message)}`); if (process.env.DEBUG?.includes('historystays')) console.error(error.stack); process.exitCode = 1; });
