import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import { CalcStore } from '../../../core/services/calc-store';
import { ViewportService } from '../../../core/services/viewport.service';
import {
  branchColor,
  layoutSession,
  TreeLayout,
  TreeOrientation,
} from '../../../core/math/layout-engine';
import { CalcNodeCard } from '../calc-node-card/calc-node-card';

const EMPTY_LAYOUT: TreeLayout = { nodes: [], edges: [], width: 0, height: 0 };

@Component({
  selector: 'app-tree-canvas',
  imports: [CalcNodeCard],
  templateUrl: './tree-canvas.html',
})
export class TreeCanvas implements OnDestroy {
  readonly store = inject(CalcStore);
  private readonly viewportService = inject(ViewportService);

  private readonly viewport = viewChild<ElementRef<HTMLDivElement>>('viewport');

  readonly zoom = signal(1);
  readonly pan = signal({ x: 0, y: 0 });
  readonly dragging = signal(false);

  readonly orientation = computed<TreeOrientation>(() =>
    this.viewportService.isDesktop() ? 'horizontal' : 'vertical',
  );

  readonly layout = computed<TreeLayout>(() => {
    const session = this.store.session();
    if (!session) return EMPTY_LAYOUT;
    return layoutSession(session, {
      orientation: this.orientation(),
      collapsed: session.collapsed,
    });
  });

  readonly transform = computed(
    () => `translate(${this.pan().x}px, ${this.pan().y}px) scale(${this.zoom()})`,
  );

  private readonly fitKey = signal('');
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number; pan: { x: number; y: number } } | null = null;
  private pinchStart: {
    distance: number;
    zoom: number;
    pan: { x: number; y: number };
    center: { x: number; y: number };
  } | null = null;
  private observer: ResizeObserver | null = null;
  private wheelElement: HTMLElement | null = null;

  constructor() {
    afterNextRender(() => {
      const element = this.viewport()?.nativeElement;
      if (!element) return;
      this.wheelElement = element;
      element.addEventListener('wheel', this.onWheel, { passive: false });
      this.observer = new ResizeObserver(() => {
        if (this.fitKey() === '') {
          this.fit();
        }
      });
      this.observer.observe(element);
      this.fit();
    });

    effect(() => {
      const session = this.store.session();
      const orientation = this.orientation();
      if (!session) return;
      const key = `${session.id}:${orientation}`;
      if (this.fitKey() === key) return;
      this.fitKey.set(key);
      queueMicrotask(() => this.fit());
    });
  }

  ngOnDestroy(): void {
    this.wheelElement?.removeEventListener('wheel', this.onWheel);
    this.observer?.disconnect();
  }

  colorFor(index: number): string {
    return branchColor(index);
  }

  fit(): void {
    const element = this.viewport()?.nativeElement;
    const layout = this.layout();
    if (!element || layout.nodes.length === 0) return;
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (width === 0 || height === 0) return;
    const padding = 32;
    const scale = Math.min(
      1,
      (width - padding * 2) / layout.width,
      (height - padding * 2) / layout.height,
    );
    const zoom = Math.max(0.3, Math.min(1.15, scale));
    const x = (width - layout.width * zoom) / 2;
    const y = layout.height * zoom <= height - padding * 2 ? (height - layout.height * zoom) / 2 : 16;
    this.zoom.set(zoom);
    this.pan.set({ x, y });
  }

  zoomIn(): void {
    this.zoomBy(1.2);
  }

  zoomOut(): void {
    this.zoomBy(1 / 1.2);
  }

  resetZoom(): void {
    const element = this.viewport()?.nativeElement;
    if (!element) return;
    this.zoomAt(element.clientWidth / 2, element.clientHeight / 2, 1 / this.zoom());
  }

  onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-node],button,input,select,a,textarea')) return;
    const element = this.viewport()?.nativeElement;
    if (!element) return;

    element.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (this.pointers.size === 1) {
      this.dragging.set(true);
      this.dragStart = {
        x: event.clientX,
        y: event.clientY,
        pan: { ...this.pan() },
      };
    } else if (this.pointers.size === 2) {
      this.dragStart = null;
      this.pinchStart = {
        distance: this.pointerDistance(),
        zoom: this.zoom(),
        pan: { ...this.pan() },
        center: this.pointerCenter(),
      };
    }
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (this.pointers.size === 1 && this.dragStart) {
      const dx = event.clientX - this.dragStart.x;
      const dy = event.clientY - this.dragStart.y;
      this.pan.set({
        x: this.dragStart.pan.x + dx,
        y: this.dragStart.pan.y + dy,
      });
      return;
    }

    if (this.pointers.size === 2 && this.pinchStart) {
      const element = this.viewport()?.nativeElement;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const distance = this.pointerDistance();
      if (this.pinchStart.distance === 0) return;
      const nextZoom = this.clampZoom(this.pinchStart.zoom * (distance / this.pinchStart.distance));
      const centerX = this.pinchStart.center.x - rect.left;
      const centerY = this.pinchStart.center.y - rect.top;
      const ratio = nextZoom / this.pinchStart.zoom;
      this.pan.set({
        x: centerX - (centerX - this.pinchStart.pan.x) * ratio,
        y: centerY - (centerY - this.pinchStart.pan.y) * ratio,
      });
      this.zoom.set(nextZoom);
    }
  }

  onPointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size === 0) {
      this.dragStart = null;
      this.dragging.set(false);
    }
    if (this.pointers.size < 2) {
      this.pinchStart = null;
    }
  }

  onPointerCancel(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    this.dragStart = null;
    this.pinchStart = null;
    this.dragging.set(false);
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const element = this.viewport()?.nativeElement;
    if (!element) return;

    if (event.ctrlKey || event.metaKey) {
      const rect = element.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      this.zoomAt(event.clientX - rect.left, event.clientY - rect.top, factor);
      return;
    }

    this.pan.update((pan) => ({
      x: pan.x - event.deltaX,
      y: pan.y - event.deltaY,
    }));
  };

  private zoomBy(factor: number): void {
    const element = this.viewport()?.nativeElement;
    if (!element) return;
    this.zoomAt(element.clientWidth / 2, element.clientHeight / 2, factor);
  }

  private zoomAt(x: number, y: number, factor: number): void {
    const previous = this.zoom();
    const next = this.clampZoom(previous * factor);
    const pan = this.pan();
    const ratio = next / previous;
    this.pan.set({
      x: x - (x - pan.x) * ratio,
      y: y - (y - pan.y) * ratio,
    });
    this.zoom.set(next);
  }

  private clampZoom(value: number): number {
    return Math.max(0.3, Math.min(2.5, value));
  }

  private pointerDistance(): number {
    const [first, second] = [...this.pointers.values()];
    if (!first || !second) return 0;
    return Math.hypot(second.x - first.x, second.y - first.y);
  }

  private pointerCenter(): { x: number; y: number } {
    const points = [...this.pointers.values()];
    const total = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), {
      x: 0,
      y: 0,
    });
    return { x: total.x / points.length, y: total.y / points.length };
  }
}
