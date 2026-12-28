export type DockSide = 'left' | 'right';

export type TempArtifactKind = 'zip' | 'clipboard-image' | 'clipboard-text';

export interface ShelfItem {
  id: string;
  name: string;
  path: string;
  size: number;
  isDirectory: boolean;
  ext: string;
  previewDataUrl?: string;
  addedAt: number;
  isZipResult?: boolean;
  tempKind?: TempArtifactKind;
}

export interface ShelfState {
  dockSide: DockSide;
  isPinned: boolean;
  isExpanded: boolean;
  hotkey: string;
}

export interface FileActionResult {
  ok: boolean;
  missing?: boolean;
  error?: string;
}

export interface ClipboardPasteResult {
  ok: boolean;
  items: ShelfItem[];
  kind?: 'files' | 'image' | 'text' | 'empty';
  error?: string;
}

export interface ClipboardCopyResult {
  ok: boolean;
  count: number;
  error?: string;
}

export interface DropShelfAPI {
  getPathForFile: (file: File) => string;
  inspectFiles: (paths: string[]) => Promise<ShelfItem[]>;
  pickFiles: () => Promise<ShelfItem[]>;
  pickFolders: () => Promise<ShelfItem[]>;
  startDrag: (paths: string[]) => void;
  packZip: (paths: string[], customName?: string) => Promise<ShelfItem>;
  triggerPaste: () => void;
  pasteClipboard: () => Promise<ClipboardPasteResult>;
  copyFiles: (paths: string[]) => Promise<ClipboardCopyResult>;
  saveAs: (sourcePath: string, defaultName: string) => Promise<FileActionResult>;
  revealInFolder: (filePath: string) => Promise<FileActionResult>;
  openFile: (filePath: string) => Promise<FileActionResult>;
  getState: () => Promise<ShelfState>;
  setPinned: (pinned: boolean) => Promise<ShelfState>;
  setDockSide: (side: DockSide) => Promise<ShelfState>;
  setExpanded: (expanded: boolean) => Promise<ShelfState>;
  quitApp: () => void;
  onStateChanged: (callback: (state: ShelfState) => void) => () => void;
  onCursorLeftWindow: (callback: () => void) => () => void;
  onFilesMissing: (callback: (missingPaths: string[]) => void) => () => void;
  onDragOutCompleted: (callback: (draggedPaths: string[]) => void) => () => void;
}

declare global {
  interface Window {
    dropShelf: DropShelfAPI;
  }
}
