import { Component, computed, inject, input, output, signal } from '@angular/core';
import { SessionMeta } from '../../../core/models/calc.model';
import { SessionsFacade } from '../../../core/services/sessions-facade';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { formatNumber, formatRelativeDate } from '../../../core/math/format';
import { branchColor } from '../../../core/math/layout-engine';
import { downloadJson, exportFileName } from '../../../core/utils/file';

@Component({
  selector: 'app-session-card',
  templateUrl: './session-card.html',
})
export class SessionCard {
  readonly meta = input.required<SessionMeta>();
  readonly last = input(false);
  readonly variant = input<'grid' | 'list'>('grid');
  readonly opened = output<string>();

  private readonly facade = inject(SessionsFacade);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  readonly renaming = signal(false);
  readonly renameText = signal('');

  readonly branchDots = computed(() =>
    Array.from({ length: Math.min(this.meta().branchCount, 5) }, (_, index) => index),
  );

  formatValue(value: number | null): string {
    return formatNumber(value, this.meta().format);
  }

  relative(): string {
    return formatRelativeDate(this.meta().updatedAt);
  }

  formatBadge(): string {
    const format = this.meta().format;
    if (format.style === 'currency') return format.currency;
    if (format.style === 'percent') return '%';
    return '#';
  }

  colorFor(index: number): string {
    return branchColor(index);
  }

  open(): void {
    if (this.renaming()) return;
    this.opened.emit(this.meta().id);
  }

  startRename(event: Event): void {
    event.stopPropagation();
    this.renaming.set(true);
    this.renameText.set(this.meta().title);
    window.setTimeout(() => {
      const input = document.getElementById(`dash-rename-${this.meta().id}`) as HTMLInputElement | null;
      input?.focus();
      input?.select();
    });
  }

  cancelRename(): void {
    this.renaming.set(false);
  }

  async commitRename(): Promise<void> {
    if (!this.renaming()) return;
    const title = this.renameText().trim();
    this.renaming.set(false);
    if (!title || title === this.meta().title) return;
    await this.facade.rename(this.meta().id, title);
    this.toast.success('Operación renombrada.');
  }

  async duplicate(event: Event): Promise<void> {
    event.stopPropagation();
    const copy = await this.facade.duplicate(this.meta().id);
    if (copy) {
      this.toast.success(`"${this.meta().title}" duplicada.`);
    }
  }

  async exportOperation(event: Event): Promise<void> {
    event.stopPropagation();
    const session = await this.facade.exportOne(this.meta().id);
    if (!session) return;
    downloadJson(exportFileName(session), session);
    this.toast.success('Operación exportada como JSON.');
  }

  async remove(event: Event): Promise<void> {
    event.stopPropagation();
    const confirmed = await this.confirm.ask({
      title: 'Eliminar operación',
      message: `¿Eliminar permanentemente "${this.meta().title}"?`,
      detail:
        'Se borrarán todos sus nodos y ramas de este dispositivo. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar operación',
      danger: true,
    });
    if (!confirmed) return;
    await this.facade.remove(this.meta().id);
    this.toast.success('Operación eliminada.');
  }
}
