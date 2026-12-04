import { Injectable } from '@angular/core';
import { SyncChange } from './models/sync.model';

const OUTBOX_KEY = 'visualcalc_sync_outbox';

@Injectable({ providedIn: 'root' })
export class SyncOutboxService {
  private changes = new Map<string, SyncChange>(this.load());

  get size(): number {
    return this.changes.size;
  }

  enqueue(change: SyncChange): void {
    this.changes.set(this.key(change), change);
    this.persist();
  }

  all(): SyncChange[] {
    return [...this.changes.values()];
  }

  remove(keys: string[]): void {
    for (const key of keys) {
      this.changes.delete(key);
    }
    this.persist();
  }

  /**
   * Removes only the exact versions that were sent to the server. If the user
   * edited the same document while a push was in flight, the newer queued
   * change is kept for the next sync.
   */
  removeIfCurrent(changes: SyncChange[]): void {
    let changed = false;
    for (const change of changes) {
      const key = this.key(change);
      const current = this.changes.get(key);
      if (current && current.clientUpdatedAt === change.clientUpdatedAt) {
        this.changes.delete(key);
        changed = true;
      }
    }
    if (changed) {
      this.persist();
    }
  }

  clear(): void {
    this.changes.clear();
    this.persist();
  }

  key(change: Pick<SyncChange, 'collection' | 'docId'>): string {
    return `${change.collection}:${change.docId}`;
  }

  private load(): Array<[string, SyncChange]> {
    try {
      const raw = localStorage.getItem(OUTBOX_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as SyncChange[];
      return parsed.map((change) => [this.key(change), change] as [string, SyncChange]);
    } catch {
      return [];
    }
  }

  private persist(): void {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(this.all()));
  }
}
