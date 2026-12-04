import { InjectionToken } from '@angular/core';
import {
  SyncAccountInfo,
  SyncChange,
  SyncPullResult,
  SyncPushResult,
  SyncSession,
} from '../models/sync.model';

export interface SyncProvider {
  register(appId: string, username: string, password: string): Promise<SyncSession>;
  login(appId: string, username: string, password: string): Promise<SyncSession>;
  logout(token: string): Promise<void>;
  deleteAccount(token: string): Promise<void>;
  getAccount(token: string): Promise<SyncAccountInfo>;
  pull(since: number, collections: string[]): Promise<SyncPullResult>;
  push(changes: SyncChange[]): Promise<SyncPushResult>;
}

export const SYNC_PROVIDER = new InjectionToken<SyncProvider>('SYNC_PROVIDER');
