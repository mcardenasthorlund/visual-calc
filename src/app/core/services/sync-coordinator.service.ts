import { Injectable, inject } from '@angular/core';
import { SyncService } from '../sync/sync.service';
import { SessionRepository } from './session-repository';
import { SessionsFacade } from './sessions-facade';

/**
 * Bootstraps cloud sync after the app has configured the HTTP client and the
 * operation collection handler has been registered by SessionRepository.
 */
@Injectable({ providedIn: 'root' })
export class SyncCoordinator {
  private readonly sync = inject(SyncService);
  private readonly repository = inject(SessionRepository);
  private readonly facade = inject(SessionsFacade);

  start(): void {
    // Force instantiation so the collection handler and dashboard refresh
    // effect are alive before the first pull.
    void this.repository;
    void this.facade;
    if (this.sync.session()) {
      void this.sync.syncNow();
    }
  }
}
