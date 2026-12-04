import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { CalcStore } from '../../core/services/calc-store';
import { UiStore } from '../../core/services/ui-store';
import { SessionRepository } from '../../core/services/session-repository';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { PreferencesService } from '../../core/services/preferences.service';
import { ViewportService } from '../../core/services/viewport.service';
import {
  DEFAULT_FORMAT,
  NumberFormatStyle,
} from '../../core/models/calc.model';
import { formatNumber } from '../../core/math/format';
import { downloadJson, exportFileName, shareJsonFile } from '../../core/utils/file';
import { PathSummary } from './path-summary/path-summary';
import { TreeCanvas } from './tree-canvas/tree-canvas';
import { TreeList } from './tree-list/tree-list';
import { NodeEditorSheet } from './node-editor-sheet/node-editor-sheet';

@Component({
  selector: 'app-workspace',
  imports: [PathSummary, TreeCanvas, TreeList, NodeEditorSheet],
  templateUrl: './workspace.html',
})
export class Workspace {
  readonly id = input.required<string>();
  readonly store = inject(CalcStore);
  readonly ui = inject(UiStore);
  readonly viewport = inject(ViewportService);

  private readonly repository = inject(SessionRepository);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly preferences = inject(PreferencesService);

  readonly loading = signal(true);
  readonly manualView = signal<'map' | 'tree' | null>(null);
  readonly menuOpen = signal(false);
  readonly formatOpen = signal(false);

  readonly effectiveView = computed(
    () => this.manualView() ?? (this.viewport.isDesktop() ? 'map' : 'tree'),
  );
  readonly format = computed(() => this.store.session()?.format ?? DEFAULT_FORMAT);
  readonly savedLabel = computed(() => {
    if (this.store.saving()) return 'Guardando…';
    return this.store.savedAt() ? 'Guardado' : 'Sin guardar';
  });

  constructor() {
    this.manualView.set(this.preferences.getViewMode());

    effect(() => {
      const id = this.id();
      if (!id) return;
      untracked(() => void this.load(id));
    });
  }

  formatValue(value: number | null): string {
    return formatNumber(value, this.format());
  }

  formatBadge(): string {
    const current = this.format();
    if (current.style === 'currency') return current.currency;
    if (current.style === 'percent') return '%';
    return '#';
  }

  setView(mode: 'map' | 'tree'): void {
    this.manualView.set(mode);
    this.preferences.setViewMode(mode);
  }

  onTitleChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const title = input.value.trim();
    const current = this.store.session()?.title ?? '';
    if (!title) {
      input.value = current;
      return;
    }
    this.store.rename(title);
    input.value = this.store.session()?.title ?? title;
  }

  onTitleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      (event.target as HTMLInputElement).blur();
    }
  }

  setFormatStyle(style: NumberFormatStyle): void {
    this.store.setFormat({ style });
  }

  setDecimals(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(value)) {
      this.store.setFormat({ decimals: value });
    }
  }

  setCurrency(event: Event): void {
    const currency = (event.target as HTMLSelectElement).value;
    this.store.setFormat({ currency });
  }

  async goToOperations(): Promise<void> {
    await this.store.flush();
    await this.router.navigate(['/']);
  }

  addInput(): void {
    const index = this.store.inputCount();
    const suffix = ['x', 'y', 'z'][index] ?? String(index + 1);
    const id = this.store.addInput(0, `Entrada ${suffix}`);
    this.ui.openEditor('root', id, { created: true });
  }

  async duplicateSession(): Promise<void> {
    this.menuOpen.set(false);
    await this.store.flush();
    const current = this.store.session();
    if (!current) return;
    const copy = await this.repository.duplicate(current.id);
    if (!copy) {
      this.toast.error('No se pudo duplicar la operación.');
      return;
    }
    this.toast.success('Operación duplicada.');
    await this.router.navigate(['/calc', copy.id]);
  }

  async exportSession(): Promise<void> {
    this.menuOpen.set(false);
    await this.store.flush();
    const current = this.store.session();
    if (!current) return;
    downloadJson(exportFileName(current), current);
    this.toast.success('Operación exportada como JSON.');
  }

  async shareSession(): Promise<void> {
    this.menuOpen.set(false);
    await this.store.flush();
    const current = this.store.session();
    if (!current) return;
    const result = await shareJsonFile(exportFileName(current), current, current.title);
    if (result === 'shared') {
      this.toast.success('Operación compartida.');
    } else if (result === 'downloaded') {
      this.toast.success('Tu dispositivo no permite compartir archivos; se ha descargado el JSON.');
    }
  }

  async deleteSession(): Promise<void> {
    this.menuOpen.set(false);
    const current = this.store.session();
    if (!current) return;
    const confirmed = await this.confirm.ask({
      title: 'Eliminar operación',
      message: `¿Eliminar permanentemente "${current.title}"?`,
      detail: `Se borrarán el nodo raíz y ${this.store.nodeCount()} rama${
        this.store.nodeCount() === 1 ? '' : 's'
      } de este dispositivo.`,
      confirmLabel: 'Eliminar operación',
      danger: true,
    });
    if (!confirmed) return;
    await this.repository.remove(current.id);
    this.store.clear();
    await this.router.navigate(['/']);
    this.toast.success('Operación eliminada.');
  }

  openGuide(): void {
    this.menuOpen.set(false);
    this.ui.welcomeOpen.set(true);
  }

  private async load(id: string): Promise<void> {
    if (this.store.session()?.id === id) {
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    try {
      const session = await this.repository.get(id);
      if (this.id() !== id) return;
      if (!session) {
        this.toast.error('La operación no existe o se ha eliminado.');
        await this.router.navigate(['/']);
        return;
      }
      this.store.load(session);
    } catch (error) {
      console.error('[VisualCalc] No se pudo cargar la operación.', error);
      this.toast.error('No se pudo cargar la operación desde el almacenamiento local.');
    } finally {
      if (this.id() === id) {
        this.loading.set(false);
      }
    }
  }
}
