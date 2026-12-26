/** Client-local handoff from Harness's session menu to the editor, even if not mounted yet. */
export class SourceNavigation {
  private next?: { id: string };
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  snapshot = () => this.next;
  select(id: string) {
    this.next = { id };
    this.listeners.forEach(listener => listener());
  }
  consume(request: { id: string }) {
    if (this.next !== request) return false;
    this.next = undefined;
    this.listeners.forEach(listener => listener());
    return true;
  }
}
