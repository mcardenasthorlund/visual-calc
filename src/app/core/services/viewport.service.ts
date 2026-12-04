import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ViewportService {
  readonly isDesktop = signal(this.mediaQuery()?.matches ?? false);

  constructor() {
    const query = this.mediaQuery();
    query?.addEventListener('change', (event) => this.isDesktop.set(event.matches));
  }

  private mediaQuery(): MediaQueryList | null {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return null;
    }
    return window.matchMedia('(min-width: 1024px)');
  }
}
