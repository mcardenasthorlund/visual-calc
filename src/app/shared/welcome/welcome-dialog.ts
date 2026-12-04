import { Component, computed, effect, inject, signal } from '@angular/core';
import { PreferencesService } from '../../core/services/preferences.service';
import { UiStore } from '../../core/services/ui-store';

interface WelcomeSlide {
  icon: 'branch' | 'node' | 'split' | 'reactive' | 'device';
  title: string;
  description: string;
}

const SLIDES: readonly WelcomeSlide[] = [
  {
    icon: 'branch',
    title: 'Bienvenido a VisualCalc',
    description:
      'Una calculadora que se convierte en un árbol. Parte de un valor base, ramifica operaciones y observa cómo cada rama construye su propio resultado.',
  },
  {
    icon: 'node',
    title: 'Cada nodo es una operación',
    description:
      'Cada tarjeta muestra el valor que recibe, la operación aplicada y el resultado parcial. Pulsa «Editar» para cambiarla en cualquier momento.',
  },
  {
    icon: 'split',
    title: 'Ramifica sin miedo',
    description:
      'Puedes crear tantas ramas como quieras desde un mismo nodo. Cada una conserva su propio camino y sus propios resultados.',
  },
  {
    icon: 'reactive',
    title: 'Todo se recalcula solo',
    description:
      'Si modificas un nodo intermedio, sus descendientes se actualizan al instante. También puedes deshacer y rehacer desde la cabecera.',
  },
  {
    icon: 'device',
    title: 'Tus operaciones, en tu dispositivo',
    description:
      'Las operaciones se guardan en IndexedDB. Instala VisualCalc como app y recupera cualquier cálculo cuando lo necesites; la aplicación siempre se carga desde el servidor para estar al día.',
  },
];

@Component({
  selector: 'app-welcome-dialog',
  templateUrl: './welcome-dialog.html',
})
export class WelcomeDialog {
  readonly ui = inject(UiStore);
  readonly index = signal(0);
  readonly dontShowAgain = signal(false);
  readonly slide = computed(() => SLIDES[this.index()]);
  readonly total = SLIDES.length;
  readonly isLast = computed(() => this.index() === SLIDES.length - 1);

  private readonly preferences = inject(PreferencesService);
  private wasOpen = false;

  constructor() {
    effect(() => {
      const open = this.ui.welcomeOpen();
      if (open && !this.wasOpen) {
        this.index.set(0);
        this.dontShowAgain.set(false);
      }
      this.wasOpen = open;
    });
  }

  next(): void {
    if (this.isLast()) {
      this.close();
      return;
    }
    this.index.update((value) => value + 1);
  }

  previous(): void {
    this.index.update((value) => Math.max(0, value - 1));
  }

  goTo(index: number): void {
    this.index.set(index);
  }

  close(): void {
    if (this.dontShowAgain()) {
      this.preferences.dismissWelcome();
    }
    this.ui.welcomeOpen.set(false);
  }

  progress(): number {
    return ((this.index() + 1) / SLIDES.length) * 100;
  }
}
