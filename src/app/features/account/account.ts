import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { SyncService } from '../../core/sync/sync.service';
import { SessionsFacade } from '../../core/services/sessions-facade';
import { ConfirmService } from '../../core/services/confirm.service';
import { ToastService } from '../../core/services/toast.service';
import { formatRelativeDate } from '../../core/math/format';

type AuthMode = 'login' | 'register';

@Component({
  selector: 'app-account',
  templateUrl: './account.html',
})
export class Account {
  readonly sync = inject(SyncService);
  readonly facade = inject(SessionsFacade);

  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  readonly mode = signal<AuthMode>('login');
  readonly username = signal('');
  readonly password = signal('');
  readonly confirmPassword = signal('');
  readonly showPassword = signal(false);
  readonly localError = signal<string | null>(null);

  readonly statusLabel = computed(() => {
    switch (this.sync.status()) {
      case 'signedOut':
        return 'Solo local';
      case 'syncing':
        return 'Sincronizando…';
      case 'idle':
        return 'Sincronizado';
      case 'error':
        return 'Error de sincronización';
      default:
        return 'Solo local';
    }
  });

  readonly canSubmit = computed(() => {
    const username = this.username().trim();
    const password = this.password();
    const validUser = /^[a-zA-Z0-9_-]{3,32}$/.test(username);
    const validPassword = password.length >= 8;
    const passwordsMatch =
      this.mode() === 'login' || password === this.confirmPassword();
    return validUser && validPassword && passwordsMatch;
  });

  readonly usageLabel = computed(() => formatBytes(this.sync.accountInfo()?.usageBytes ?? 0));

  constructor() {
    if (this.sync.session()) {
      void this.sync.refreshAccountInfo();
    }
  }

  setMode(mode: AuthMode): void {
    this.mode.set(mode);
    this.localError.set(null);
    this.password.set('');
    this.confirmPassword.set('');
  }

  async submit(): Promise<void> {
    this.localError.set(null);
    const username = this.username().trim();
    const password = this.password();

    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(username)) {
      this.localError.set(
        'El usuario debe tener entre 3 y 32 caracteres: letras, números, guion o guion bajo.',
      );
      return;
    }
    if (password.length < 8) {
      this.localError.set('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (this.mode() === 'register' && password !== this.confirmPassword()) {
      this.localError.set('Las contraseñas no coinciden.');
      return;
    }

    const previousAccount = this.sync.lastAccount();
    if (previousAccount && previousAccount !== username) {
      const hasLocalData =
        (await this.facade.hasLocalOperations()) || this.sync.pending() > 0;
      if (hasLocalData) {
        const confirmed = await this.confirm.ask({
          title: 'Vincular operaciones locales',
          message: `Este dispositivo ya se utilizó con la cuenta «${previousAccount}».`,
          detail:
            `Las operaciones locales se sincronizarán con la cuenta «${username}». ` +
            'Si no quieres compartir esos datos, cancela e inicia sesión con la cuenta anterior.',
          confirmLabel: 'Vincular y entrar',
        });
        if (!confirmed) return;
      }
    }

    if (this.mode() === 'register') {
      await this.sync.signUp(username, password);
    } else {
      await this.sync.signIn(username, password);
    }

    if (!this.sync.error()) {
      this.password.set('');
      this.confirmPassword.set('');
      this.toast.success(
        this.mode() === 'register'
          ? 'Cuenta creada. Tus operaciones locales se están sincronizando.'
          : 'Sesión iniciada. Sincronizando operaciones…',
      );
      await this.sync.refreshAccountInfo();
    }
  }

  async syncNow(): Promise<void> {
    await this.sync.syncNow();
  }

  async discardPending(): Promise<void> {
    if (this.sync.pending() === 0) return;
    const confirmed = await this.confirm.ask({
      title: 'Descartar cambios pendientes',
      message: `Se descartarán ${this.sync.pending()} cambio(s) que aún no se han subido.`,
      detail:
        'Las operaciones guardadas en este dispositivo no se borran, pero esos cambios no se enviarán a la nube. Si no estás seguro, exporta antes una copia de seguridad.',
      confirmLabel: 'Descartar pendientes',
      danger: true,
    });
    if (!confirmed) return;
    this.sync.discardPendingChanges();
    this.toast.success('Cambios pendientes descartados.');
  }

  async signOut(): Promise<void> {
    if (!this.sync.session()) return;

    await this.sync.syncNow();
    if (this.sync.pending() > 0) {
      const confirmed = await this.confirm.ask({
        title: 'Cambios sin sincronizar',
        message: `Hay ${this.sync.pending()} cambio(s) pendiente(s) de subir.`,
        detail:
          'Si cierras sesión ahora, se subirán la próxima vez que inicies sesión. Las operaciones seguirán guardadas en este dispositivo.',
        confirmLabel: 'Cerrar sesión igualmente',
      });
      if (!confirmed) return;
    }

    await this.sync.signOut();
    this.password.set('');
    this.confirmPassword.set('');
    this.toast.success('Sesión cerrada. Las operaciones siguen en este dispositivo.');
  }

  async deleteAccount(): Promise<void> {
    const session = this.sync.session();
    if (!session) return;

    const confirmed = await this.confirm.ask({
      title: 'Eliminar cuenta',
      message: `¿Eliminar la cuenta «${session.username}» y todos sus datos en la nube?`,
      detail:
        'Se borrarán usuario y operaciones del servidor. Las copias locales de este dispositivo no se tocan. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar cuenta',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await this.sync.deleteAccount();
      this.toast.success('Cuenta eliminada de la nube. Las operaciones locales se mantienen.');
    } catch {
      // `sync.error()` already contains a readable message.
    }
  }

  openOperations(): void {
    void this.router.navigate(['/']);
  }

  lastSyncLabel(): string {
    const last = this.sync.lastSyncAt();
    return last ? formatRelativeDate(Date.parse(last)) : 'Todavía no';
  }

  formatDate(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('es-ES', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
