import { Component, computed, inject, input } from '@angular/core';
import { CalcNode, DEFAULT_FORMAT } from '../../../core/models/calc.model';
import { isInputNode, nodeInputs } from '../../../core/models/session-migration';
import { CalcStore } from '../../../core/services/calc-store';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { UiStore } from '../../../core/services/ui-store';
import { operationLabel, operationSymbol } from '../../../core/math/engine';
import { formatCompact, formatDelta, formatOperand } from '../../../core/math/format';

@Component({
  selector: 'app-calc-node-card',
  templateUrl: './calc-node-card.html',
})
export class CalcNodeCard {
  readonly node = input.required<CalcNode>();
  readonly color = input<string>('#2563EB');

  readonly store = inject(CalcStore);
  readonly ui = inject(UiStore);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  readonly format = computed(() => this.store.session()?.format ?? DEFAULT_FORMAT);
  readonly result = computed(() => this.store.results().get(this.node().id));
  readonly selected = computed(
    () => (this.store.session()?.selectedId ?? this.store.session()?.rootId) === this.node().id,
  );
  readonly isInput = computed(() => isInputNode(this.node()));
  readonly inputs = computed(() => nodeInputs(this.node()));
  readonly childrenCount = computed(() => this.store.dependentCount(this.node().id));
  readonly collapsed = computed(
    () => this.store.session()?.collapsed.includes(this.node().id) ?? false,
  );
  readonly delta = computed(() =>
    this.inputs().length === 1
      ? formatDelta(this.result()?.input ?? null, this.result()?.value ?? null, this.format())
      : null,
  );
  readonly inputSummary = computed(() => {
    if (this.isInput()) return 'Valor base';
    const result = this.result();
    return this.inputs()
      .map(
        (input) =>
          `${input.alias} ${formatCompact(result?.inputs[input.alias] ?? null, this.format())}`,
      )
      .join(' · ');
  });
  readonly referenceSummary = computed(() => {
    const references = this.result()?.references ?? {};
    const names = Object.keys(references);
    return names.length > 0 ? `Refs: ${names.join(', ')}` : '';
  });

  headerLabel(): string {
    if (this.isInput()) return 'Entrada';
    return operationLabel(this.node().op ?? 'add');
  }

  opText(): string {
    const node = this.node();
    if (this.isInput()) return 'Entrada';
    if (node.op === 'expr' || (node.inputs?.length ?? 0) > 1) {
      return node.expression || 'ƒx';
    }
    return `${operationSymbol(node.op ?? 'add')} ${formatOperand(node.operand ?? 0, this.format())}`;
  }

  resultValue(): string {
    return formatCompact(this.result()?.value ?? null, this.format());
  }

  openEditor(): void {
    this.ui.openEditor(this.isInput() ? 'root' : 'edit', this.node().id);
  }

  deleteNode(): void {
    const dependents = this.store.dependentsOf(this.node().id);
    if (dependents.length > 0) {
      const names = dependents
        .slice(0, 3)
        .map((node) => node.label || node.variable || 'nodo')
        .join(', ');
      this.toast.error(
        `No se puede eliminar: lo usan ${dependents.length} nodo(s) (${names}). Elimina antes esas conexiones.`,
      );
      return;
    }
    if (this.isInput() && this.store.inputCount() <= 1) {
      this.toast.error('Debe quedar al menos una entrada en la operación.');
      return;
    }

    void this.confirm
      .ask({
        title: this.isInput() ? 'Eliminar entrada' : 'Eliminar nodo',
        message: `¿Eliminar "${this.node().label || this.headerLabel()}"?`,
        detail: 'No tiene nodos dependientes. Podrás deshacerlo mientras la operación siga abierta.',
        confirmLabel: 'Eliminar',
        danger: true,
      })
      .then((confirmed) => {
        if (confirmed) {
          this.store.deleteSubtree(this.node().id);
        }
      });
  }

  toggleCollapse(event: Event): void {
    event.stopPropagation();
    this.store.toggleCollapse(this.node().id);
  }
}
