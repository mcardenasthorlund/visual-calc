import { Injectable, effect, inject, signal } from '@angular/core';
import { CalcSession, SessionMeta } from '../models/calc.model';
import { SessionRepository } from './session-repository';
import type { ExportPayload } from './session-repository';
import { PreferencesService } from './preferences.service';
import { SyncService } from '../sync/sync.service';
import { createDemoSession, createSession } from './session-factory';

/**
 * Shared session/operation list state used by the dashboard and the quick
 * switcher drawer. Keeps both surfaces in sync after every mutation.
 */
@Injectable({ providedIn: 'root' })
export class SessionsFacade {
  private readonly repository = inject(SessionRepository);
  private readonly preferences = inject(PreferencesService);
  private readonly sync = inject(SyncService);

  readonly sessions = signal<SessionMeta[]>([]);
  readonly loading = signal(false);
  readonly persistent = this.repository.persistent;

  constructor() {
    effect(() => {
      // Refresh the list whenever a cloud sync finishes and may have applied
      // remote operations.
      this.sync.lastSyncAt();
      void this.refresh();
    });
  }

  async refresh(): Promise<void> {
    this.loading.set(true);
    try {
      this.sessions.set(await this.repository.list());
    } finally {
      this.loading.set(false);
    }
  }

  async ensureDemoSeeded(): Promise<void> {
    if (this.preferences.isDemoSeeded()) {
      return;
    }
    const existing = await this.repository.list();
    if (existing.length === 0) {
      await this.repository.save(createDemoSession());
    }
    this.preferences.markDemoSeeded();
  }

  async create(title?: string, base = 10): Promise<CalcSession> {
    const session = createSession(title ?? defaultOperationTitle(), base);
    await this.repository.save(session);
    await this.refresh();
    return session;
  }

  async createDemo(): Promise<CalcSession> {
    const session = createDemoSession();
    await this.repository.save(session);
    await this.refresh();
    return session;
  }

  async rename(id: string, title: string): Promise<void> {
    await this.repository.rename(id, title);
    await this.refresh();
  }

  async duplicate(id: string): Promise<CalcSession | null> {
    const copy = await this.repository.duplicate(id);
    await this.refresh();
    return copy;
  }

  async remove(id: string): Promise<void> {
    await this.repository.remove(id);
    await this.refresh();
  }

  async exportOne(id: string): Promise<CalcSession | null> {
    return this.repository.exportOne(id);
  }

  async exportAll(): Promise<ExportPayload> {
    return this.repository.exportAll();
  }

  async importPayload(text: string): Promise<CalcSession[]> {
    const imported = await this.repository.importPayload(text);
    await this.refresh();
    return imported;
  }

  async hasLocalOperations(): Promise<boolean> {
    return this.repository.hasLocalOperations();
  }
}

export function defaultOperationTitle(): string {
  const label = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
  return `Operación ${label}`;
}
