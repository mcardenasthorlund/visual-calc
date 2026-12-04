import { Injectable, signal } from '@angular/core';

export type NodeEditorMode = 'add' | 'edit' | 'root';

export interface NodeEditorState {
  mode: NodeEditorMode;
  /** Target node for edit/root, or the parent when adding a branch. */
  nodeId: string;
  /** True when the root node was created just to be configured; cancel removes it. */
  created?: boolean;
}

@Injectable({ providedIn: 'root' })
export class UiStore {
  readonly drawerOpen = signal(false);
  readonly welcomeOpen = signal(false);
  readonly installGuideOpen = signal(false);
  readonly editor = signal<NodeEditorState | null>(null);

  openDrawer(): void {
    this.drawerOpen.set(true);
  }

  closeDrawer(): void {
    this.drawerOpen.set(false);
  }

  openEditor(
    mode: NodeEditorMode,
    nodeId: string,
    options: { created?: boolean } = {},
  ): void {
    this.editor.set({ mode, nodeId, created: options.created });
  }

  closeEditor(): void {
    this.editor.set(null);
  }
}
