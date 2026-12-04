import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { environment } from '../environments/environment';
import { SYNC_CONFIG, DEFAULT_SYNC_CONFIG } from './core/sync/models/sync-config';
import { SYNC_PROVIDER } from './core/sync/providers/sync-provider';
import { HttpSyncProvider } from './core/sync/providers/http-sync.provider';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(),
    { provide: SYNC_PROVIDER, useExisting: HttpSyncProvider },
    {
      provide: SYNC_CONFIG,
      useValue: { ...DEFAULT_SYNC_CONFIG, apiBaseUrl: environment.apiBaseUrl },
    },
  ],
};
