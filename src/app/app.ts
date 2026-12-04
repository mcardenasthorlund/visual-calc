import { Component, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Navbar } from './shared/navbar/navbar';
import { SessionsDrawer } from './shared/sessions-drawer/sessions-drawer';
import { ToastHost } from './shared/toast-host/toast-host';
import { ConfirmDialog } from './shared/confirm-dialog/confirm-dialog';
import { WelcomeDialog } from './shared/welcome/welcome-dialog';
import { InstallGuide } from './shared/install-guide/install-guide';
import { PwaService } from './core/services/pwa.service';
import { PreferencesService } from './core/services/preferences.service';
import { UiStore } from './core/services/ui-store';
import { ToastService } from './core/services/toast.service';
import { SessionRepository } from './core/services/session-repository';
import { SyncCoordinator } from './core/services/sync-coordinator.service';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    Navbar,
    SessionsDrawer,
    ToastHost,
    ConfirmDialog,
    WelcomeDialog,
    InstallGuide,
  ],
  templateUrl: './app.html',
})
export class App {
  private readonly pwa = inject(PwaService);
  private readonly preferences = inject(PreferencesService);
  private readonly ui = inject(UiStore);
  private readonly toast = inject(ToastService);
  private readonly repository = inject(SessionRepository);
  private readonly syncCoordinator = inject(SyncCoordinator);
  private storageWarned = false;
  private updateToastShown = false;

  constructor() {
    this.syncCoordinator.start();

    if (!this.preferences.isWelcomeDismissed()) {
      this.ui.welcomeOpen.set(true);
    }

    effect(() => {
      if (!this.pwa.updateAvailable() || this.updateToastShown) return;
      this.updateToastShown = true;
      this.toast.show(
        'Hay una nueva versión de VisualCalc disponible. Recarga para aplicarla.',
        'info',
        {
          duration: 0,
          action: {
            label: 'Recargar',
            run: () => this.pwa.reloadApp(),
          },
        },
      );
    });

    effect(() => {
      if (!this.repository.persistent() && !this.storageWarned) {
        this.storageWarned = true;
        this.toast.show(
          'El almacenamiento local no está disponible. Las operaciones se conservarán solo mientras la pestaña esté abierta.',
          'warning',
          { duration: 8000 },
        );
      }
    });

    effect(() => {
      if (this.pwa.online()) return;
      this.toast.show(
        'Sin conexión: no se pueden cargar recursos nuevos. Tus operaciones siguen guardadas en este dispositivo.',
        'info',
        { duration: 5000 },
      );
    });
  }
}
