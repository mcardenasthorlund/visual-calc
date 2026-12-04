import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export interface ConfirmRequest extends ConfirmOptions {
  id: number;
}

@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly request = signal<ConfirmRequest | null>(null);
  private resolver: ((value: boolean) => void) | null = null;
  private counter = 0;

  ask(options: ConfirmOptions): Promise<boolean> {
    this.resolver?.(false);
    this.request.set({ ...options, id: ++this.counter });
    return new Promise<boolean>((resolve) => {
      this.resolver = resolve;
    });
  }

  resolve(value: boolean): void {
    const resolver = this.resolver;
    this.resolver = null;
    this.request.set(null);
    resolver?.(value);
  }
}
