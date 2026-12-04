import { beforeEach, describe, expect, it } from 'vitest';
import { SyncOutboxService } from './sync-outbox.service';
import { SyncChange } from './models/sync.model';

function change(docId: string, title: string): SyncChange {
  return {
    docId,
    collection: 'operations',
    clientUpdatedAt: '2026-11-19T10:00:00.000Z',
    deleted: false,
    schemaVersion: 1,
    payload: { title },
  };
}

describe('SyncOutboxService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('deduplicates changes by collection and document', () => {
    const outbox = new SyncOutboxService();
    outbox.enqueue(change('a', 'first'));
    outbox.enqueue(change('a', 'second'));
    outbox.enqueue(change('b', 'other'));

    expect(outbox.size).toBe(2);
    expect(outbox.all().find((item) => item.docId === 'a')?.payload).toEqual({
      title: 'second',
    });
  });

  it('persists and removes acknowledged changes', () => {
    const outbox = new SyncOutboxService();
    const first = change('a', 'first');
    outbox.enqueue(first);
    outbox.enqueue(change('b', 'other'));

    expect(new SyncOutboxService().size).toBe(2);

    outbox.remove([outbox.key(first)]);
    expect(outbox.size).toBe(1);
    expect(new SyncOutboxService().all().map((item) => item.docId)).toEqual(['b']);

    outbox.clear();
    expect(new SyncOutboxService().size).toBe(0);
  });

  it('keeps a newer edit when removing an older sent version', () => {
    const outbox = new SyncOutboxService();
    const sent = change('a', 'sent');
    const newer: SyncChange = {
      ...sent,
      clientUpdatedAt: '2026-11-19T10:00:05.000Z',
      payload: { title: 'newer' },
    };

    outbox.enqueue(sent);
    outbox.enqueue(newer);
    outbox.removeIfCurrent([sent]);

    expect(outbox.size).toBe(1);
    expect(outbox.all()[0].payload).toEqual({ title: 'newer' });

    outbox.removeIfCurrent([newer]);
    expect(outbox.size).toBe(0);
  });
});
