#!/usr/bin/env node
import { connect } from './codex/appServer.js';
import { listThreads } from './codex/threads.js';

async function main() {
  const rpc = await connect();
  try { for (const t of await listThreads(rpc)) console.log(`${t.id}  ${t.title.replace(/\s+/g, ' ').slice(0, 100)}`); }
  finally { await rpc.close(); }
}
main().catch(error => { console.error(`HistoryStays: ${error.message}`); if (process.env.DEBUG?.includes('contextdeck')) console.error(error.stack); process.exitCode = 1; });
