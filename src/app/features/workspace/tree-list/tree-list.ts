import { Component, computed, inject } from '@angular/core';
import { CalcNode, DEFAULT_FORMAT } from '../../../core/models/calc.model';
import { isInputNode, nodeInputs } from '../../../core/models/session-migration';
import { CalcStore } from '../../../core/services/calc-store';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { UiStore } from '../../../core/services/ui-store';
import { branchColor, flattenSession } from '../../../core/math/layout-engine';
import { operationLabel, operationSymbol } from '../../../core/math/engine';
import { formatCompact, formatDelta, formatOperand } from '../../../core/math/format';

@Component({
  selector: 'app-tree-list',
  templateUrl: './tree-list.html',
})
export class TreeList {
  readonly store = inject(CalcStore);
  readonly ui = inject(UiStore);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  readonly format = computed(() => this.store.session()?.format ?? DEFAULT_FORMAT);
  readonly rows = computed(() => {
    const session = this.store.session();
    return session ? flattenSession(session, session.collapsed) : [];
  });
  readonly selectedId = computed(() => this.store.session()?.selectedId ?? null);

  colorFor(index: number): string {
    return branchColor(index);
  }

  isInput(node: CalcNode): boolean {
    return isInputNode(node);
  }

  opText(node: CalcNode): string {
    if (this.isInput(node)) return 'Entrada';
    if (node.op === 'expr' || (node.inputs?.length ?? 0) > 1) {
      return node.expression ?? 'ƒx';
    }
    return `${operationSymbol(node.op ?? 'add')} ${formatOperand(node.operand ?? 0, this.format())}`;
  }

  operationTitle(node: CalcNode): string {
    return this.isInput(node) ? 'Entrada' : operationLabel(node.op ?? 'add');
  }

  inputSummary(id: string): string {
    const node = this.store.nodeOf(id);
    if (!node || this.isInput(node)) return 'Valor base';
    const result = this.store.results().get(id);
    return nodeInputs(node)
      .map(
        (input) =>
          `${input.alias} ${formatCompact(result?.inputs[input.alias] ?? null, this.format())}`,
      )
      .join(' · ');
  }

  referenceSummary(id: string): string {
    const references = this.store.results().get(id)?.references ?? {};
    const names = Object.keys(references);
    return names.length > 0 ? `Refs: ${names.join(', ')}` : '';
  }

  resultValue(id: string): string {
    return formatCompact(this.store.results().get(id)?.value ?? null, this.format());
  }

  delta(id: string): string | null {
    const node = this.store.nodeOf(id);
    if (!node || nodeInputs(node).length !== 1) return null;
    const result = this.store.results().get(id);
    return formatDelta(result?.input ?? null, result?.value ?? null, this.format());
  }

  error(id: string): string | null {
    return this.store.results().get(id)?.error ?? null;
  }

  openEditor(node: CalcNode): void {
    this.ui.openEditor(this.isInput(node) ? 'root' : 'edit', node.id);
  }

  addFromSelected(): void {
    const session = this.store.session();
    if (!session) return;
    const preferred = session.selectedId && session.nodes[session.selectedId]
      ? session.selectedId
      : (this.store.inputNodes()[0]?.id ?? session.rootId);
    this.ui.openEditor('add', preferred);
  }

  toggle(node: CalcNode, event: Event): void {
    event.stopPropagation();
    this.store.toggleCollapse(node.id);
  }

  deleteNode(node: CalcNode, event: Event): void {
    event.stopPropagation();
    const dependents = this.store.dependentsOf(node.id);
    if (dependents.length > 0) {
      this.toast.error(
        `No se puede eliminar: lo usan ${dependents.length} nodo(s). Elimina antes esas conexiones.`,
      );
      return;
    }
    if (this.isInput(node) && this.store.inputCount() <= 1) {
      this.toast.error('Debe quedar al menos una entrada en la operación.');
      return;
    }

    void this.confirm
      .ask({
        title: this.isInput(node) ? 'Eliminar entrada' : 'Eliminar nodo',
        message: `¿Eliminar "${node.label || this.operationTitle(node)}"?`,
        detail: 'No tiene nodos dependientes. Podrás deshacerlo mientras la operación siga abierta.',
        confirmLabel: 'Eliminar',
        danger: true,
      })
      .then((confirmed) => {
        if (confirmed) {
          this.store.deleteSubtree(node.id);
        }
      });
  }
}
