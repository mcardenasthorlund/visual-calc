import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CalcStore } from '../../core/services/calc-store';
import { UiStore } from '../../core/services/ui-store';
import { PwaService } from '../../core/services/pwa.service';
import { SessionsFacade } from '../../core/services/sessions-facade';
import { ToastService } from '../../core/services/toast.service';
import { SyncService } from '../../core/sync/sync.service';

@Component({
  selector: 'app-navbar',
  templateUrl: './navbar.html',
})
export class Navbar {
  readonly store = inject(CalcStore);
  readonly ui = inject(UiStore);
  readonly pwa = inject(PwaService);
  readonly sync = inject(SyncService);

  private readonly router = inject(Router);
  private readonly facade = inject(SessionsFacade);
  private readonly toast = inject(ToastService);
  private readonly creating = signal(false);

  readonly inWorkspace = computed(() => this.store.session() !== null);

  readonly showInstall = computed(
    () => !this.pwa.isStandalone() && (this.pwa.installable() || this.pwa.isIOS()),
  );

  async goToOperations(): Promise<void> {
    if (this.store.session()) {
      await this.store.flush();
    }
    this.ui.closeDrawer();
    await this.router.navigate(['/']);
  }

  openAccount(): void {
    void this.router.navigate(['/account']);
  }

  accountTitle(): string {
    const session = this.sync.session();
    return session ? `Cuenta: ${session.username}` : 'Entrar y sincronizar';
  }

  async newOperation(): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    try {
      if (this.store.session()) {
        await this.store.flush();
      }
      const operation = await this.facade.create();
      await this.router.navigate(['/calc', operation.id]);
      this.ui.closeDrawer();
      this.toast.success('Operación creada. Edita el valor base para empezar.');
    } catch (error) {
      console.error(error);
      this.toast.error('No se pudo crear la operación.');
    } finally {
      this.creating.set(false);
    }
  }

  async install(): Promise<void> {
    if (this.pwa.installable()) {
      const accepted = await this.pwa.promptInstall();
      if (accepted) {
        this.toast.success('¡VisualCalc instalado!');
      }
      return;
    }
    this.ui.installGuideOpen.set(true);
  }
}
