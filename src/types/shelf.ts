export type DockSide = 'left' | 'right';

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
}

export interface ShelfState {
  dockSide: DockSide;
  isPinned: boolean;
  isExpanded: boolean;
  hotkey: string;
}

export interface DropShelfAPI {
  getPathForFile: (file: File) => string;
  inspectFiles: (paths: string[]) => Promise<ShelfItem[]>;
  pickFiles: () => Promise<ShelfItem[]>;
  startDrag: (paths: string[]) => void;
  packZip: (paths: string[], customName?: string) => Promise<ShelfItem>;
  saveAs: (sourcePath: string, defaultName: string) => Promise<boolean>;
  revealInFolder: (filePath: string) => Promise<void>;
  openFile: (filePath: string) => Promise<void>;
  getState: () => Promise<ShelfState>;
  setPinned: (pinned: boolean) => Promise<ShelfState>;
  setDockSide: (side: DockSide) => Promise<ShelfState>;
  setExpanded: (expanded: boolean) => Promise<ShelfState>;
  quitApp: () => void;
  onStateChanged: (callback: (state: ShelfState) => void) => () => void;
}

declare global {
  interface Window {
    dropShelf: DropShelfAPI;
  }
}
