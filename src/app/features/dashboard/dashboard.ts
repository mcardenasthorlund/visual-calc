import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { SessionsFacade } from '../../core/services/sessions-facade';
import { CalcStore } from '../../core/services/calc-store';
import { PreferencesService } from '../../core/services/preferences.service';
import { ToastService } from '../../core/services/toast.service';
import { UiStore } from '../../core/services/ui-store';
import { downloadJson } from '../../core/utils/file';
import { SessionCard } from './session-card/session-card';

@Component({
  selector: 'app-dashboard',
  imports: [SessionCard],
  templateUrl: './dashboard.html',
})
export class Dashboard {
  readonly facade = inject(SessionsFacade);
  readonly ui = inject(UiStore);
  readonly preferences = inject(PreferencesService);

  private readonly store = inject(CalcStore);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly search = signal('');
  readonly viewMode = signal<'grid' | 'list'>(this.preferences.getDashboardView());
  readonly creating = signal(false);
  readonly importing = signal(false);

  readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    const sessions = this.facade.sessions();
    if (!query) return sessions;
    return sessions.filter((session) => session.title.toLowerCase().includes(query));
  });

  constructor() {
    // Avoid a stale breadcrumb/active state while on the dashboard.
    this.store.clear();
    void this.initialize();
  }

  setView(mode: 'grid' | 'list'): void {
    this.viewMode.set(mode);
    this.preferences.setDashboardView(mode);
  }

  async openOperation(id: string): Promise<void> {
    await this.router.navigate(['/calc', id]);
  }

  async newOperation(): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    try {
      const operation = await this.facade.create();
      await this.router.navigate(['/calc', operation.id]);
      this.toast.success('Operación creada. Edita el valor base para empezar.');
    } catch (error) {
      console.error(error);
      this.toast.error('No se pudo crear la operación.');
    } finally {
      this.creating.set(false);
    }
  }

  async openDemo(): Promise<void> {
    try {
      const demo = await this.facade.createDemo();
      await this.router.navigate(['/calc', demo.id]);
      this.toast.success('Operación de ejemplo creada.');
    } catch (error) {
      console.error(error);
      this.toast.error('No se pudo crear la operación de ejemplo.');
    }
  }

  async backupAll(): Promise<void> {
    const payload = await this.facade.exportAll();
    const date = new Date().toISOString().slice(0, 10);
    downloadJson(`visualcalc-backup-${date}.json`, payload);
    this.toast.success('Copia de seguridad descargada.');
  }

  triggerImport(): void {
    const input = document.getElementById('dashboard-import-input') as HTMLInputElement | null;
    input?.click();
  }

  async importFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    this.importing.set(true);
    try {
      const imported = await this.facade.importPayload(await file.text());
      this.toast.success(
        imported.length === 1
          ? 'Operación importada correctamente.'
          : `${imported.length} operaciones importadas correctamente.`,
      );
    } catch (error) {
      console.error(error);
      this.toast.error(
        error instanceof Error ? error.message : 'No se pudo importar el archivo.',
      );
    } finally {
      this.importing.set(false);
    }
  }

  openGuide(): void {
    this.ui.welcomeOpen.set(true);
  }

  private async initialize(): Promise<void> {
    try {
      await this.facade.ensureDemoSeeded();
      await this.facade.refresh();
    } catch (error) {
      console.error('[VisualCalc] No se pudieron cargar las operaciones.', error);
      this.toast.error('No se pudieron cargar las operaciones guardadas.');
    }
  }
}
