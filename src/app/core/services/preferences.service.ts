import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class PreferencesService {
  private readonly lastSession = signal<string | null>(this.read('visualcalc:last-session'));

  readonly lastSessionId = this.lastSession.asReadonly();

  constructor() {
    // Signal kept in sync in case another tab updates the value.
    window.addEventListener('storage', (event) => {
      if (event.key === 'visualcalc:last-session') {
        this.lastSession.set(event.newValue);
      }
    });
  }

  setLastSessionId(id: string | null): void {
    this.lastSession.set(id);
    this.write('visualcalc:last-session', id ?? '');
  }

  getViewMode(): 'map' | 'tree' | null {
    const value = this.read('visualcalc:view-mode');
    return value === 'map' || value === 'tree' ? value : null;
  }

  setViewMode(mode: 'map' | 'tree'): void {
    this.write('visualcalc:view-mode', mode);
  }

  getDashboardView(): 'grid' | 'list' {
    return this.read('visualcalc:dashboard-view') === 'list' ? 'list' : 'grid';
  }

  setDashboardView(mode: 'grid' | 'list'): void {
    this.write('visualcalc:dashboard-view', mode);
  }

  isDemoSeeded(): boolean {
    return this.read('visualcalc:demo-seeded') === '1';
  }

  markDemoSeeded(): void {
    this.write('visualcalc:demo-seeded', '1');
  }

  isWelcomeDismissed(): boolean {
    return this.read('visualcalc:welcome-dismissed') === '1';
  }

  dismissWelcome(): void {
    this.write('visualcalc:welcome-dismissed', '1');
  }

  private read(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage can be unavailable in private contexts; the app still works in memory.
    }
  }
}
