import { Component, computed, inject } from '@angular/core';
import { CalcNode, DEFAULT_FORMAT } from '../../../core/models/calc.model';
import {
  isInputNode,
  nodeInputs,
  sessionVariables,
} from '../../../core/models/session-migration';
import { CalcStore } from '../../../core/services/calc-store';
import { formatNumber } from '../../../core/math/format';

interface InputChip {
  id: string;
  alias: string;
  label: string;
  value: string;
}

@Component({
  selector: 'app-path-summary',
  templateUrl: './path-summary.html',
})
export class PathSummary {
  readonly store = inject(CalcStore);

  readonly format = computed(() => this.store.session()?.format ?? DEFAULT_FORMAT);
  readonly node = computed(() => this.store.selectedNode());
  readonly selectedId = computed(() => this.store.session()?.selectedId ?? null);
  readonly isInput = computed(() => (this.node() ? isInputNode(this.node()!) : false));
  readonly result = computed(() => {
    const node = this.node();
    return node ? this.store.results().get(node.id) : undefined;
  });
  readonly variableMap = computed(() => {
    const session = this.store.session();
    return session ? sessionVariables(session) : new Map<string, string>();
  });

  readonly inputChips = computed<InputChip[]>(() => {
    const node = this.node();
    const result = this.result();
    if (!node || this.isInput()) return [];
    return nodeInputs(node).map((input) => {
      const source = this.store.nodeOf(input.sourceId);
      return {
        id: input.sourceId,
        alias: input.alias,
        label: this.nodeLabel(source, input.sourceId),
        value: formatNumber(result?.inputs[input.alias] ?? null, this.format()),
      };
    });
  });

  readonly referenceChips = computed<InputChip[]>(() => {
    const result = this.result();
    if (!result) return [];
    const variables = this.variableMap();
    return Object.entries(result.references).map(([alias, value]) => {
      const sourceId = variables.get(alias) ?? '';
      const source = sourceId ? this.store.nodeOf(sourceId) : undefined;
      return {
        id: sourceId,
        alias,
        label: this.nodeLabel(source, sourceId),
        value: formatNumber(value, this.format()),
      };
    });
  });

  readonly resultLabel = computed(() => {
    const result = this.result();
    return result?.error ? 'Error' : formatNumber(result?.value ?? null, this.format());
  });

  select(id: string): void {
    if (id) this.store.select(id);
  }

  nodeLabel(node: CalcNode | undefined, fallbackId = ''): string {
    if (!node) return fallbackId || 'Nodo';
    if (node.label) return node.label;
    if (isInputNode(node)) return 'Entrada';
    if (node.variable) return node.variable;
    return 'Nodo';
  }
}
