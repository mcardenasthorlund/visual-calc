export interface SyncEnvelope<T = unknown> {
  docId: string;
  collection: string;
  rev: number;
  updatedAt: string;
  deleted: boolean;
  schemaVersion: number;
  payload: T;
}

export interface SyncChange<T = unknown> {
  docId: string;
  collection: string;
  clientUpdatedAt: string;
  deleted: boolean;
  schemaVersion: number;
  payload: T;
}

export interface SyncPullResult<T = unknown> {
  rev: number;
  changes: SyncEnvelope<T>[];
}

export interface SyncPushResult {
  rev: number;
  applied: string[];
  conflicts: SyncEnvelope[];
}

export interface SyncSession {
  username: string;
  token: string;
  expiresAt: string;
}

export interface SyncAccountInfo {
  username: string;
  appId: string;
  usageBytes: number;
}

export type SyncStatus = 'signedOut' | 'idle' | 'syncing' | 'error';

export class SyncHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'SyncHttpError';
  }
}

/**
 * Adapter for one synced collection. Dexie operations are asynchronous, so the
 * generic module awaits both snapshot and remote application.
 */
export interface SyncCollectionHandler {
  collection: string;
  applyRemote(envelope: SyncEnvelope): void | Promise<void>;
  snapshot(): SyncChange[] | Promise<SyncChange[]>;
}
