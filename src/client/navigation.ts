export interface SourceRequest { id: string; mode: 'timeline' | 'compose'; chronology?: number }
/** Client-local handoff from Harness's session menu to the editor, even if not mounted yet. */
export class SourceNavigation {
  private next?: SourceRequest;
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  snapshot = () => this.next;
  select(id: string, mode: SourceRequest['mode'] = 'compose', chronology?: number) {
    this.next = { id, mode, chronology };
    this.listeners.forEach(listener => listener());
  }
  consume(request: SourceRequest) {
    if (this.next !== request) return false;
    this.next = undefined;
    this.listeners.forEach(listener => listener());
    return true;
  }
}
