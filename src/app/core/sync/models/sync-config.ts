import { InjectionToken } from '@angular/core';

export interface SyncConfig {
  apiBaseUrl: string;
  appId: string;
  collections: string[];
}

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  apiBaseUrl: '/api',
  appId: 'visualcalc',
  collections: ['operations'],
};

export const SYNC_CONFIG = new InjectionToken<SyncConfig>('SYNC_CONFIG', {
  providedIn: 'root',
  factory: () => DEFAULT_SYNC_CONFIG,
});
