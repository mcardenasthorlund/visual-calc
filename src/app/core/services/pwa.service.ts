import { Injectable, signal } from '@angular/core';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

@Injectable({ providedIn: 'root' })
export class PwaService {
  readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
  readonly installable = signal(false);
  readonly updateAvailable = signal(false);

  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private registration: ServiceWorkerRegistration | null = null;
  private watchedRegistration: ServiceWorkerRegistration | null = null;
  private hadController = false;
  private updateTimer: number | null = null;

  constructor() {
    if (typeof window === 'undefined') {
      return;
    }

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.installable.set(true);
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.installable.set(false);
    });

    window.addEventListener('online', () => this.online.set(true));
    window.addEventListener('offline', () => this.online.set(false));

    if ('serviceWorker' in navigator) {
      this.hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (this.hadController) {
          this.updateAvailable.set(true);
        }
        this.hadController = true;
      });
    }

    this.registerWorker();
  }

  isIOS(): boolean {
    if (typeof window === 'undefined') return false;
    const ua = window.navigator.userAgent.toLowerCase();
    return /iphone|ipad|ipod/.test(ua) || (ua.includes('mac') && 'ontouchend' in document);
  }

  isStandalone(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  }

  async promptInstall(): Promise<boolean> {
    if (!this.deferredPrompt) {
      return false;
    }
    await this.deferredPrompt.prompt();
    const choice = await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;
    this.installable.set(false);
    return choice.outcome === 'accepted';
  }

  reloadApp(): void {
    window.location.reload();
  }

  /**
   * Registers the network-only worker in every environment. It cleans caches
   * from the old Angular service worker and never stores an app shell.
   * Only secure contexts can register service workers (localhost or HTTPS).
   */
  private registerWorker(): void {
    if (!window.isSecureContext || !('serviceWorker' in navigator)) {
      return;
    }
    navigator.serviceWorker
      .register('/ngsw-worker.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        this.registration = registration;
        this.watchRegistration(registration);
        this.scheduleUpdateChecks();
        return registration.update();
      })
      .catch((error) => {
        console.warn('[VisualCalc] No se pudo registrar el service worker.', error);
      });
  }

  private watchRegistration(registration: ServiceWorkerRegistration): void {
    if (this.watchedRegistration === registration) return;
    this.watchedRegistration = registration;

    if (registration.waiting && this.hadController) {
      this.updateAvailable.set(true);
    }

    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && this.hadController) {
          this.updateAvailable.set(true);
        }
      });
    });
  }

  private scheduleUpdateChecks(): void {
    if (this.updateTimer !== null) return;

    const check = () => {
      void this.registration?.update().catch(() => undefined);
    };

    // Check periodically and whenever the app becomes visible again, so the
    // toast can appear without waiting for a full reload.
    this.updateTimer = window.setInterval(check, 15 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        check();
      }
    });
  }
}
