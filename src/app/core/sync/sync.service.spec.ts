import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNC_CONFIG } from './models/sync-config';
import {
  SyncAccountInfo,
  SyncChange,
  SyncEnvelope,
  SyncPullResult,
  SyncPushResult,
  SyncSession,
} from './models/sync.model';
import { SYNC_PROVIDER, SyncProvider } from './providers/sync-provider';
import { SyncOutboxService } from './sync-outbox.service';
import { SyncSessionStore } from './sync-session.store';
import { SyncService } from './sync.service';

class FakeSyncProvider implements SyncProvider {
  applied: string[] = [];
  conflicts: SyncEnvelope[] = [];
  pushes: SyncChange[][] = [];
  onPush: (() => void) | null = null;

  async register(): Promise<SyncSession> {
    throw new Error('not used');
  }

  async login(): Promise<SyncSession> {
    throw new Error('not used');
  }

  async logout(): Promise<void> {}

  async deleteAccount(): Promise<void> {}

  async getAccount(): Promise<SyncAccountInfo> {
    return { username: 'tester', appId: 'visualcalc', usageBytes: 0 };
  }

  async pull(): Promise<SyncPullResult> {
    return { rev: 2, changes: [] };
  }

  async push(changes: SyncChange[]): Promise<SyncPushResult> {
    this.pushes.push(changes);
    this.onPush?.();
    return { rev: 1, applied: this.applied, conflicts: this.conflicts };
  }
}

function change(docId: string, title: string, timestamp: string): SyncChange {
  return {
    docId,
    collection: 'operations',
    clientUpdatedAt: timestamp,
    deleted: false,
    schemaVersion: 1,
    payload: { title },
  };
}

function envelope(docId: string, title: string, timestamp: string): SyncEnvelope {
  return {
    docId,
    collection: 'operations',
    rev: 5,
    updatedAt: timestamp,
    deleted: false,
    schemaVersion: 1,
    payload: { title },
  };
}

describe('SyncService conflict handling', () => {
  let provider: FakeSyncProvider;
  let outbox: SyncOutboxService;
  let service: SyncService;
  let applied: SyncEnvelope[];

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    applied = [];
    provider = new FakeSyncProvider();

    TestBed.configureTestingModule({
      providers: [
        SyncOutboxService,
        SyncSessionStore,
        { provide: SYNC_PROVIDER, useValue: provider },
        {
          provide: SYNC_CONFIG,
          useValue: { apiBaseUrl: '/api', appId: 'visualcalc', collections: ['operations'] },
        },
      ],
    });

    const sessions = TestBed.inject(SyncSessionStore);
    sessions.set({
      username: 'tester',
      token: 'token',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

    service = TestBed.inject(SyncService);
    outbox = TestBed.inject(SyncOutboxService);
    service.registerHandler({
      collection: 'operations',
      snapshot: () => [],
      applyRemote: (item) => {
        applied.push(item);
      },
    });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('removes conflicting changes and applies the server version', async () => {
    provider.conflicts = [
      envelope('op-1', 'server version', '2026-11-19T10:00:05.000Z'),
    ];

    service.enqueue(change('op-1', 'local version', '2026-11-19T10:00:00.000Z'));
    await service.syncNow();

    expect(applied).toHaveLength(1);
    expect(outbox.size).toBe(0);
    expect(service.pending()).toBe(0);

    // No endless automatic retry: advancing timers should not produce a new
    // push with the already-resolved conflict.
    vi.advanceTimersByTime(5000);
    expect(provider.pushes).toHaveLength(1);
  });

  it('does not discard an edit queued while a push is in flight', async () => {
    const sent = change('op-2', 'sent version', '2026-11-19T10:00:00.000Z');
    const newer = change('op-2', 'newer version', '2026-11-19T10:00:06.000Z');
    provider.conflicts = [envelope('op-2', 'server version', '2026-11-19T10:00:05.000Z')];
    provider.onPush = () => {
      service.enqueue(newer);
    };

    service.enqueue(sent);
    await service.syncNow();

    expect(outbox.size).toBe(1);
    expect(outbox.all()[0].payload).toEqual({ title: 'newer version' });
    expect(service.pending()).toBe(1);
  });
});
