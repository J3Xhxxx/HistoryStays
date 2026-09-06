import { createInterface } from 'node:readline';
const mode = process.argv[2];
createInterface({ input: process.stdin }).on('line', line => {
  const req = JSON.parse(line);
  if (mode === 'malformed') { console.log('not json'); return; }
  if (mode === 'envelope') { console.log(JSON.stringify({ id: req.id })); return; }
  if (mode === 'exit') { process.exit(3); }
  if (mode === 'timeout') return;
  if (mode === 'error') { console.log(JSON.stringify({ id: req.id, error: { code: -32600, message: 'Deliberate failure' } })); return; }
  setTimeout(() => console.log(JSON.stringify({ id: req.id, result: req.params })), req.params.delay ?? 0);
});
