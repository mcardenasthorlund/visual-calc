import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { CalcInput, CalcNode, DEFAULT_FORMAT, OperationKind, OPERATIONS } from '../../../core/models/calc.model';
import {
  expressionIdentifiers,
  isInputNode,
  nextVariable,
  nodeInputs,
} from '../../../core/models/session-migration';
import { CalcStore, NodePatch } from '../../../core/services/calc-store';
import { UiStore } from '../../../core/services/ui-store';
import { ToastService } from '../../../core/services/toast.service';
import {
  evaluateNode,
  operationSymbol,
  validateExpression,
} from '../../../core/math/engine';
import { formatNumber, parseNumberInput, roundTo } from '../../../core/math/format';
import {
  MATH_CONSTANTS,
  MATH_FUNCTION_GROUPS,
  MathFunctionDoc,
} from '../../../core/math/function-catalog';

type EditorMode = 'simple' | 'advanced';

interface PreviewState {
  input: number | null;
  value: number | null;
  error: string | null;
}

@Component({
  selector: 'app-node-editor-sheet',
  templateUrl: './node-editor-sheet.html',
})
export class NodeEditorSheet {
  readonly ui = inject(UiStore);
  readonly store = inject(CalcStore);
  private readonly toast = inject(ToastService);

  readonly operations = OPERATIONS;
  readonly quickValues = [1, 5, 10, 50, 100];
  readonly sampleExpressions = [
    'x * 1.21',
    'x * 0.85',
    'roundTo(x, 2)',
    'max(x, 0)',
    'x / 3',
  ];
  readonly mathFunctionGroups = MATH_FUNCTION_GROUPS;
  readonly mathConstants = MATH_CONSTANTS;

  readonly editorMode = signal<EditorMode>('simple');
  readonly op = signal<OperationKind>('add');
  readonly operandText = signal('5');
  readonly expression = signal('x * 2');
  readonly labelText = signal('');
  readonly baseText = signal('10');
  readonly variableText = signal('');
  readonly inputs = signal<CalcInput[]>([]);
  readonly functionsOpen = signal(false);

  private readonly expressionCaret = signal<number | null>(null);
  private readonly expressionInput = viewChild<ElementRef<HTMLInputElement>>('expressionInput');

  readonly mode = computed(() => this.ui.editor()?.mode ?? 'add');
  readonly isInputEditor = computed(() => this.mode() === 'root');
  readonly format = computed(() => this.store.session()?.format ?? DEFAULT_FORMAT);
  readonly isMultiInput = computed(() => this.inputs().length > 1);

  readonly target = computed(() => {
    const editor = this.ui.editor();
    const session = this.store.session();
    if (!editor || !session || editor.mode === 'add') return null;
    return session.nodes[editor.nodeId] ?? null;
  });

  readonly availableSources = computed<CalcNode[]>(() => {
    const editor = this.ui.editor();
    const session = this.store.session();
    if (!editor || !session) return [];
    if (editor.mode === 'add') {
      return Object.values(session.nodes).sort((a, b) => a.order - b.order);
    }
    return this.store.availableSources(editor.nodeId);
  });

  readonly variableCandidates = computed<{ variable: string; node: CalcNode }[]>(() => {
    const editor = this.ui.editor();
    const session = this.store.session();
    if (!editor || !session) return [];
    if (editor.mode === 'add') {
      return Object.values(session.nodes)
        .filter((node) => !isInputNode(node) && !!node.variable)
        .map((node) => ({ variable: node.variable!, node }))
        .sort((a, b) => a.node.order - b.node.order);
    }
    return this.store.variablesFor(editor.nodeId);
  });

  readonly referencedVariables = computed(() => {
    const candidates = new Map(
      this.variableCandidates().map((entry) => [entry.variable, entry]),
    );
    const directAliases = new Set(this.inputs().map((input) => input.alias));
    const aliases = new Set<string>();
    for (const identifier of expressionIdentifiers(this.expression())) {
      if (candidates.has(identifier) && !directAliases.has(identifier)) {
        aliases.add(identifier);
      }
    }
    return [...aliases].map((alias) => candidates.get(alias)!);
  });

  readonly effectiveMode = computed<EditorMode>(() =>
    this.isMultiInput() || this.referencedVariables().length > 0
      ? 'advanced'
      : this.editorMode(),
  );

  readonly aliasError = computed(() => {
    const aliases = this.inputs().map((input) => input.alias.trim());
    if (aliases.some((alias) => !alias)) return 'Cada entrada necesita un alias.';
    if (new Set(aliases).size !== aliases.length) {
      return 'Los alias de las entradas deben ser distintos.';
    }
    const reserved = new Set([
      'PI',
      'E',
      ...MATH_FUNCTIONS.map((fn) => fn.name),
      ...this.variableCandidates().map((entry) => entry.variable),
    ]);
    const conflict = aliases.find((alias) => reserved.has(alias));
    return conflict ? `El alias "${conflict}" está reservado. Usa otro.` : null;
  });

  readonly variableError = computed(() => {
    if (this.isInputEditor()) return null;
    const value = this.variableText().trim();
    if (!value) return 'Cada nodo de cálculo necesita una variable de salida.';
    if (!this.store.variableAvailable(value, this.target()?.id)) {
      return 'La variable debe ser única y no puede coincidir con funciones, x, y, z, PI o E.';
    }
    return null;
  });

  readonly preview = computed<PreviewState>(() => {
    if (this.isInputEditor()) {
      const base = parseNumberInput(this.baseText());
      return {
        input: base,
        value: base,
        error: base === null ? 'Introduce un valor numérico válido.' : null,
      };
    }

    const inputs = this.inputs();
    if (inputs.length === 0) {
      return { input: null, value: null, error: 'Añade al menos una entrada.' };
    }

    const results = this.store.results();
    const values: Record<string, number> = {};
    let firstInput: number | null = null;
    const directAliases = new Set<string>();

    for (const input of inputs) {
      const alias = input.alias.trim();
      if (!alias) {
        return { input: null, value: null, error: 'Cada entrada necesita un alias.' };
      }
      if (directAliases.has(alias)) {
        return { input: null, value: null, error: 'Los alias de entrada deben ser distintos.' };
      }
      directAliases.add(alias);
      const source = results.get(input.sourceId);
      if (source?.error) {
        return { input: null, value: null, error: `La entrada "${alias}" tiene un error.` };
      }
      if (source?.value == null) {
        return { input: null, value: null, error: `La entrada "${alias}" no tiene valor.` };
      }
      values[alias] = source.value;
      if (firstInput === null) firstInput = source.value;
    }

    const references = this.referencedVariables();
    for (const reference of references) {
      const source = results.get(reference.node.id);
      if (source?.error) {
        return {
          input: firstInput,
          value: null,
          error: `La referencia "${reference.variable}" tiene un error.`,
        };
      }
      if (source?.value == null) {
        return {
          input: firstInput,
          value: null,
          error: `La referencia "${reference.variable}" no tiene valor.`,
        };
      }
      values[reference.variable] = source.value;
    }

    const mode = this.effectiveMode();
    if (mode === 'advanced' || inputs.length > 1) {
      const expression = this.expression().trim();
      if (!expression) {
        return {
          input: firstInput,
          value: null,
          error: 'Escribe una expresión para este nodo.',
        };
      }
      const validation = validateExpression(expression, [
        ...directAliases,
        ...this.variableCandidates().map((entry) => entry.variable),
      ]);
      if (!validation.ok) {
        return { input: firstInput, value: null, error: validation.error };
      }
      try {
        const value = roundTo(validation.expression.evaluate(values));
        if (!Number.isFinite(value)) {
          return {
            input: firstInput,
            value: null,
            error: 'El resultado no es un número válido.',
          };
        }
        return { input: firstInput, value, error: null };
      } catch {
        return { input: firstInput, value: null, error: 'No se pudo evaluar la expresión.' };
      }
    }

    const operand = parseNumberInput(this.operandText());
    if (operand === null) {
      return { input: firstInput, value: null, error: 'Introduce un valor numérico válido.' };
    }
    const evaluated = evaluateNode(firstInput ?? 0, { op: this.op(), operand });
    return {
      input: firstInput,
      value: evaluated.value,
      error: evaluated.error,
    };
  });

  readonly canSave = computed(() => {
    if (this.preview().error) return false;
    if (this.isInputEditor()) return true;
    if (this.inputs().length === 0) return false;
    if (this.aliasError() || this.variableError()) return false;
    const editor = this.ui.editor();
    if (!editor || editor.mode === 'add') return true;
    return !this.store.wouldCreateCycle(editor.nodeId, this.buildPatch());
  });

  readonly title = computed(() => {
    if (this.isInputEditor()) return 'Editar entrada';
    return this.mode() === 'edit' ? 'Editar nodo' : 'Nueva rama';
  });

  readonly subtitle = computed(() => {
    if (this.isInputEditor()) return 'Valor base y nombre de la entrada';
    if (this.mode() === 'edit') return 'Entradas, referencias y expresión del nodo';
    return 'Conecta una o varias entradas y define el cálculo';
  });

  constructor() {
    effect(() => {
      const editor = this.ui.editor();
      if (!editor) return;
      untracked(() => this.initialize(editor));
    });
  }

  formatResult(value: number | null): string {
    return formatNumber(value, this.format());
  }

  formatInput(): string {
    return formatNumber(this.preview().input, this.format());
  }

  opSymbol(): string {
    return this.effectiveMode() === 'advanced' ? 'ƒx' : operationSymbol(this.op());
  }

  selectOperation(kind: OperationKind): void {
    this.op.set(kind);
  }

  setQuickValue(value: number): void {
    this.operandText.set(String(value));
  }

  setQuickExpression(expression: string): void {
    this.expression.set(expression);
    this.expressionCaret.set(expression.length);
  }

  toggleFunctions(): void {
    this.functionsOpen.update((open) => !open);
  }

  openFunctions(): void {
    this.functionsOpen.set(true);
  }

  rememberCaret(): void {
    const input = this.expressionInput()?.nativeElement;
    if (input) {
      this.expressionCaret.set(input.selectionStart ?? input.value.length);
    }
  }

  insertFunction(fn: MathFunctionDoc): void {
    this.insertText(fn.insert, fn.select);
    this.functionsOpen.set(false);
  }

  insertVariable(variable: string): void {
    this.insertText(variable);
  }

  addInputSource(): void {
    const used = new Set(this.inputs().map((input) => input.sourceId));
    const candidate = this.availableSources().find((node) => !used.has(node.id));
    if (!candidate) {
      this.toast.warning('No hay más nodos disponibles para conectar.');
      return;
    }
    const aliases = this.inputs().map((input) => input.alias);
    const preferred = ['x', 'y', 'z'].find((alias) => !aliases.includes(alias));
    const alias = preferred ?? `i${aliases.length + 1}`;
    this.inputs.update((inputs) => [...inputs, { sourceId: candidate.id, alias }]);
    if (this.inputs().length > 1) this.editorMode.set('advanced');
  }

  removeInput(index: number): void {
    if (this.inputs().length <= 1) {
      this.toast.warning('El nodo necesita al menos una entrada.');
      return;
    }
    this.inputs.update((inputs) => inputs.filter((_, i) => i !== index));
  }

  updateInputSource(index: number, event: Event): void {
    const sourceId = (event.target as HTMLSelectElement).value;
    if (!sourceId) return;
    if (this.inputs().some((input, i) => i !== index && input.sourceId === sourceId)) {
      this.toast.warning('Ese nodo ya está conectado como entrada.');
      return;
    }
    this.inputs.update((inputs) =>
      inputs.map((input, i) => (i === index ? { ...input, sourceId } : input)),
    );
  }

  updateInputAlias(index: number, event: Event): void {
    const alias = (event.target as HTMLInputElement).value;
    this.inputs.update((inputs) =>
      inputs.map((input, i) => (i === index ? { ...input, alias } : input)),
    );
  }

  availableForRow(index: number): CalcNode[] {
    const used = new Set(
      this.inputs()
        .filter((_, i) => i !== index)
        .map((input) => input.sourceId),
    );
    return this.availableSources().filter((node) => !used.has(node.id));
  }

  sourceLabel(node: CalcNode): string {
    if (node.label) return node.label;
    if (isInputNode(node)) return 'Entrada';
    if (node.variable) return `${node.variable} · nodo`;
    return 'Nodo';
  }

  sourceValue(nodeId: string): string {
    return formatNumber(this.store.results().get(nodeId)?.value ?? null, this.format());
  }

  save(): void {
    const editor = this.ui.editor();
    if (!editor) return;
    if (!this.canSave()) {
      this.toast.error(this.preview().error ?? this.aliasError() ?? this.variableError() ?? 'Revisa los datos del nodo.');
      return;
    }

    if (this.isInputEditor()) {
      this.store.updateNode(editor.nodeId, {
        base: parseNumberInput(this.baseText()) ?? 0,
        label: this.labelText(),
      });
      this.toast.success('Entrada actualizada.');
      this.ui.closeEditor();
      return;
    }

    const patch = this.buildPatch();
    if (editor.mode === 'add') {
      this.store.addCalcNode(this.inputs(), patch);
      this.toast.success('Rama añadida con sus entradas.');
    } else {
      this.store.updateNode(editor.nodeId, patch);
      this.toast.success('Nodo actualizado. Todo el grafo se ha recalculado.');
    }
    this.ui.closeEditor();
  }

  close(): void {
    const editor = this.ui.editor();
    if (editor?.mode === 'root' && editor.created) {
      this.store.deleteSubtree(editor.nodeId);
    }
    this.ui.closeEditor();
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (this.functionsOpen()) {
        this.functionsOpen.set(false);
        return;
      }
      this.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const panel = event.currentTarget as HTMLElement;
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private buildPatch(): NodePatch {
    const label = this.labelText();
    if (this.effectiveMode() === 'advanced') {
      return {
        label,
        variable: this.variableText(),
        inputs: this.inputs(),
        op: 'expr',
        expression: this.expression(),
        operand: undefined,
      };
    }
    return {
      label,
      variable: this.variableText(),
      inputs: this.inputs(),
      op: this.op(),
      operand: parseNumberInput(this.operandText()) ?? 0,
      expression: undefined,
    };
  }

  private insertText(text: string, select?: string): void {
    const input = this.expressionInput()?.nativeElement;
    const current = this.expression();
    const hasFocus = input !== undefined && document.activeElement === input;
    const start = hasFocus
      ? (input?.selectionStart ?? current.length)
      : (this.expressionCaret() ?? current.length);
    const end = hasFocus ? (input?.selectionEnd ?? start) : start;
    const next = current.slice(0, start) + text + current.slice(end);
    this.expression.set(next);
    this.functionsOpen.set(false);

    const placeholder = select ? text.indexOf(select) : -1;
    const selectionStart = start + (placeholder >= 0 ? placeholder : text.length);
    const selectionEnd =
      placeholder >= 0 ? selectionStart + (select?.length ?? 0) : selectionStart;
    this.expressionCaret.set(selectionEnd);

    window.setTimeout(() => {
      const element = this.expressionInput()?.nativeElement;
      if (!element) return;
      if (element.value !== next) element.value = next;
      element.focus();
      element.setSelectionRange(selectionStart, selectionEnd);
    });
  }

  private initialize(editor: { mode: 'add' | 'edit' | 'root'; nodeId: string }): void {
    const session = this.store.session();
    const node = session?.nodes[editor.nodeId];
    if (!session || !node) return;

    this.functionsOpen.set(false);
    this.expressionCaret.set(null);

    if (editor.mode === 'root') {
      this.inputs.set([]);
      this.baseText.set(String(node.base ?? 0));
      this.labelText.set(node.label ?? '');
      this.variableText.set('');
      this.editorMode.set('simple');
    } else if (editor.mode === 'add') {
      this.inputs.set([{ sourceId: editor.nodeId, alias: 'x' }]);
      this.editorMode.set('simple');
      this.op.set('add');
      this.operandText.set('5');
      this.expression.set('x');
      this.labelText.set('');
      this.variableText.set(nextVariable(session));
    } else {
      const inputs = nodeInputs(node).map((input) => ({ ...input }));
      this.inputs.set(inputs);
      const advanced = node.op === 'expr' || inputs.length > 1;
      this.editorMode.set(advanced ? 'advanced' : 'simple');
      this.op.set(node.op && node.op !== 'expr' ? node.op : 'add');
      this.operandText.set(node.operand != null ? String(node.operand) : '5');
      this.expression.set(node.expression ?? 'x');
      this.labelText.set(node.label ?? '');
      this.variableText.set(node.variable ?? nextVariable(session));
    }

    window.setTimeout(() => {
      document.getElementById('vc-sheet-input')?.focus();
    }, 60);
  }
}

const MATH_FUNCTIONS = MATH_FUNCTION_GROUPS.flatMap((group) => group.functions);
