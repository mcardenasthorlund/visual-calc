import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CalcStore } from '../../core/services/calc-store';
import { ConfirmService } from '../../core/services/confirm.service';
import { SessionsFacade } from '../../core/services/sessions-facade';
import { ToastService } from '../../core/services/toast.service';
import { UiStore } from '../../core/services/ui-store';
import { SessionMeta } from '../../core/models/calc.model';
import { formatNumber, formatRelativeDate } from '../../core/math/format';
import { downloadJson, exportFileName } from '../../core/utils/file';

@Component({
  selector: 'app-sessions-drawer',
  templateUrl: './sessions-drawer.html',
})
export class SessionsDrawer {
  readonly ui = inject(UiStore);
  readonly store = inject(CalcStore);
  readonly facade = inject(SessionsFacade);

  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  readonly sessions = this.facade.sessions;
  readonly loading = this.facade.loading;
  readonly search = signal('');
  readonly renamingId = signal<string | null>(null);
  readonly renameText = signal('');
  readonly importing = signal(false);

  readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    if (!query) return this.sessions();
    return this.sessions().filter((session) => session.title.toLowerCase().includes(query));
  });

  readonly activeId = computed(() => this.store.session()?.id ?? null);

  constructor() {
    effect(() => {
      if (this.ui.drawerOpen()) {
        void this.facade.refresh();
      }
    });
  }

  formatValue(value: number | null, format: SessionMeta['format']): string {
    return formatNumber(value, format);
  }

  relative(timestamp: number): string {
    return formatRelativeDate(timestamp);
  }

  close(): void {
    this.ui.closeDrawer();
    this.renamingId.set(null);
  }

  async openOperation(id: string): Promise<void> {
    if (this.store.session()) {
      await this.store.flush();
    }
    this.close();
    await this.router.navigate(['/calc', id]);
  }

  async newOperation(): Promise<void> {
    const operation = await this.facade.create();
    await this.openOperation(operation.id);
    this.toast.success('Operación creada. Edita el valor base para empezar.');
  }

  startRename(meta: SessionMeta, event: Event): void {
    event.stopPropagation();
    this.renamingId.set(meta.id);
    this.renameText.set(meta.title);
    window.setTimeout(() => {
      const input = document.getElementById(`rename-${meta.id}`) as HTMLInputElement | null;
      input?.focus();
      input?.select();
    });
  }

  cancelRename(): void {
    this.renamingId.set(null);
  }

  async commitRename(): Promise<void> {
    const id = this.renamingId();
    if (!id) return;
    const title = this.renameText().trim();
    this.renamingId.set(null);
    if (!title) return;
    await this.facade.rename(id, title);
    if (this.store.session()?.id === id) {
      this.store.rename(title);
    }
    this.toast.success('Operación renombrada.');
  }

  async duplicate(meta: SessionMeta, event: Event): Promise<void> {
    event.stopPropagation();
    if (this.activeId() === meta.id) {
      await this.store.flush();
    }
    const copy = await this.facade.duplicate(meta.id);
    if (copy) {
      this.toast.success(`"${meta.title}" duplicada.`);
    }
  }

  async exportOperation(meta: SessionMeta, event: Event): Promise<void> {
    event.stopPropagation();
    if (this.activeId() === meta.id) {
      await this.store.flush();
    }
    const session = await this.facade.exportOne(meta.id);
    if (!session) return;
    downloadJson(exportFileName(session), session);
    this.toast.success('Operación exportada como JSON.');
  }

  async remove(meta: SessionMeta, event: Event): Promise<void> {
    event.stopPropagation();
    const confirmed = await this.confirm.ask({
      title: 'Eliminar operación',
      message: `¿Eliminar permanentemente "${meta.title}"?`,
      detail:
        'Se borrarán todos sus nodos y ramas de este dispositivo. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar operación',
      danger: true,
    });
    if (!confirmed) return;

    const wasActive = this.activeId() === meta.id;
    await this.facade.remove(meta.id);
    if (wasActive) {
      this.store.clear();
    }

    if (wasActive) {
      if (this.sessions().length > 0) {
        await this.openOperation(this.sessions()[0].id);
      } else {
        await this.newOperation();
      }
    }
    this.toast.success('Operación eliminada.');
  }

  async backupAll(): Promise<void> {
    if (this.store.session()) {
      await this.store.flush();
    }
    const payload = await this.facade.exportAll();
    const date = new Date().toISOString().slice(0, 10);
    downloadJson(`visualcalc-backup-${date}.json`, payload);
    this.toast.success('Copia de seguridad descargada.');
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
      if (imported[0]) {
        await this.openOperation(imported[0].id);
      }
    } catch (error) {
      console.error(error);
      this.toast.error(
        error instanceof Error ? error.message : 'No se pudo importar el archivo.',
      );
    } finally {
      this.importing.set(false);
    }
  }
}
