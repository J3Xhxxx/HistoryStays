import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter } from 'node:events';

export function debug(message: string): void {
  if (process.env.DEBUG?.includes('historystays')) process.stderr.write(`[historystays] ${message}\n`);
}

export class Rpc extends EventEmitter {
  private nextId = 1;
  private failure?: Error;
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
  constructor(private child: ChildProcessWithoutNullStreams, private timeout = 30_000) {
    super();
    createInterface({ input: child.stdout }).on('line', line => this.receive(line));
    child.stderr.on('data', () => debug('app-server stderr output (payload suppressed)'));
    child.on('error', error => this.fail(new Error(`Cannot start Codex app-server: ${error.message}`)));
    child.on('exit', (code, signal) => this.fail(new Error(`Codex app-server exited (${code ?? signal})`)));
    child.stdin.on('error', error => this.fail(error));
  }
  private fail(error: Error): void {
    this.failure ??= error;
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear();
    this.emit('disconnected', error);
  }
  private receive(line: string): void {
    try {
      const msg = JSON.parse(line);
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) throw new Error('Expected JSON object');
      if (typeof msg.method === 'string') {
        if ('id' in msg) this.child.stdin.write(JSON.stringify({ id: msg.id, error: { code: -32601, message: 'Client does not support server requests' } }) + '\n');
        else this.emit('notification', msg.method, msg.params);
        return;
      }
      if (typeof msg.id !== 'number' || (('result' in msg) === ('error' in msg))) throw new Error('Invalid response envelope');
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      this.pending.delete(msg.id); clearTimeout(pending.timer);
      if ('error' in msg) pending.reject(new Error(`Codex RPC error ${msg.error?.code}: ${msg.error?.message ?? 'Unknown error'}`));
      else pending.resolve(msg.result);
    } catch (error) { this.fail(new Error(`Malformed protocol response: ${String(error)}`)); }
  }
  request(method: string, params: unknown): Promise<unknown> {
    if (this.failure) return Promise.reject(this.failure);
    const id = this.nextId++;
    debug(`request ${id} ${method}`);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timed out; outcome may be unknown. Do not blindly retry writes.`)); }, this.timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }
  notify(method: string, params: unknown): void { this.child.stdin.write(JSON.stringify({ method, params }) + '\n'); }
  async close(): Promise<void> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => { this.child.kill(); resolve(); }, 2000);
      this.child.once('exit', () => { clearTimeout(timer); resolve(); });
      this.child.stdin.end();
    });
  }
}
