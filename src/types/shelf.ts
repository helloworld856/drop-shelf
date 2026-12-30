export type DockSide = 'left' | 'right';

export type TempArtifactKind =
  | 'zip'
  | 'clipboard-image'
  | 'clipboard-text'
  | 'converted-image'
  | 'merged-pdf'
  | 'renamed-copy';

export type ImageOutputFormat = 'jpeg' | 'png' | 'webp';

export type ImageCompressionPreset = 'high' | 'balanced' | 'compact';

export interface ImageBufferResult {
  ok: boolean;
  bytes?: Uint8Array;
  mimeType?: string;
  missing?: boolean;
  error?: string;
}

export interface SaveConvertedImagePayload {
  sourcePath: string;
  format: ImageOutputFormat;
  bytes: Uint8Array;
  suffix?: string;
}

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
  shakeToWake: boolean;
  hotkey: string;
  openAtLogin: boolean;
  loginAvailable: boolean;
  captureEnabled: boolean;
  captureHotkey: string;
  captureError?: string;
  showEdgeHandle: boolean;
  sensorsPaused: boolean;
}

export type ShelfPreference = 'openAtLogin' | 'captureEnabled' | 'showEdgeHandle' | 'sensorsPaused';

export type QuickLookKind = 'image' | 'text' | 'info';

export interface QuickLookData {
  ok: boolean;
  kind: QuickLookKind;
  name: string;
  path: string;
  ext: string;
  size: number;
  mtimeMs: number;
  isDirectory: boolean;
  childCount?: number;
  mimeType?: string;
  imageBytes?: Uint8Array;
  textContent?: string;
  truncated?: boolean;
  missing?: boolean;
  error?: string;
}

export interface ItemContextMenuPayload {
  id: string;
  path: string;
  name: string;
  isDirectory: boolean;
  isTempArtifact: boolean;
  selectedCount: number;
  canBatchRename: boolean;
}

export type ItemContextMenuAction =
  | 'quick-look'
  | 'open'
  | 'reveal'
  | 'rename-copy'
  | 'batch-rename'
  | 'save-as'
  | 'copy'
  | 'remove'
  | null;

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
  readImageBuffer: (filePath: string) => Promise<ImageBufferResult>;
  saveConvertedImage: (payload: SaveConvertedImagePayload) => Promise<ShelfItem>;
  mergeImagesToPdf: (paths: string[], customName?: string) => Promise<ShelfItem>;
  previewFile: (filePath: string) => Promise<QuickLookData>;
  createRenamedCopy: (sourcePath: string, newName: string) => Promise<ShelfItem>;
  showItemContextMenu: (
    payload: ItemContextMenuPayload
  ) => Promise<ItemContextMenuAction>;
  triggerPaste: () => void;
  pasteClipboard: () => Promise<ClipboardPasteResult>;
  copyFiles: (paths: string[]) => Promise<ClipboardCopyResult>;
  saveAs: (sourcePath: string, defaultName: string) => Promise<FileActionResult>;
  revealInFolder: (filePath: string) => Promise<FileActionResult>;
  openFile: (filePath: string) => Promise<FileActionResult>;
  getState: () => Promise<ShelfState>;
  setPinned: (pinned: boolean) => Promise<ShelfState>;
  setDockSide: (side: DockSide) => Promise<ShelfState>;
  setShakeToWake: (enabled: boolean) => Promise<ShelfState>;
  setPreference: (key: ShelfPreference, enabled: boolean) => Promise<FileActionResult>;
  setInteractionActive: (active: boolean) => void;
  setExpanded: (expanded: boolean) => Promise<ShelfState>;
  quitApp: () => void;
  onStateChanged: (callback: (state: ShelfState) => void) => () => void;
  onCursorLeftWindow: (callback: () => void) => () => void;
  onCaptureClipboard: (callback: () => void) => () => void;
  onFilesMissing: (callback: (missingPaths: string[]) => void) => () => void;
  onDragOutCompleted: (callback: (draggedPaths: string[]) => void) => () => void;
}

declare global {
  interface Window {
    dropShelf: DropShelfAPI;
  }
}
