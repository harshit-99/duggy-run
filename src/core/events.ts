import type { GameEvent } from './contracts';

type Listener = (e: GameEvent) => void;

/** Tiny typed event bus shared by gameplay, audio and UI. */
class EventBus {
  private listeners = new Set<Listener>();

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(e: GameEvent): void {
    for (const fn of this.listeners) fn(e);
  }
}

export const events = new EventBus();
