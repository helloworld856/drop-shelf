import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';
import type {
  DockSide,
  DropShelfAPI,
  ItemContextMenuPayload,
  SaveConvertedImagePayload,
  ShelfState,
} from '../src/types/shelf';

// Automatically purge Blink's decoded image/font/resource cache when main process signals idle sleep
ipcRenderer.on('shelf:trim-memory', () => {
  try {
    webFrame.clearCache();
  } catch {
    // Ignore cache clear errors
  }
});

const api: DropShelfAPI = {
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  inspectFiles: (paths: string[]) => ipcRenderer.invoke('shelf:inspect-files', paths),
  pickFiles: () => ipcRenderer.invoke('shelf:pick-files'),
  pickFolders: () => ipcRenderer.invoke('shelf:pick-folders'),
  startDrag: (paths: string[]) => ipcRenderer.send('shelf:start-drag', paths),
  packZip: (paths: string[], customName?: string) =>
    ipcRenderer.invoke('shelf:pack-zip', paths, customName),
  readImageBuffer: (filePath: string) =>
    ipcRenderer.invoke('shelf:read-image-buffer', filePath),
  saveConvertedImage: (payload: SaveConvertedImagePayload) =>
    ipcRenderer.invoke('shelf:save-converted-image', payload),
  mergeImagesToPdf: (paths: string[], customName?: string) =>
    ipcRenderer.invoke('shelf:merge-images-to-pdf', paths, customName),
  previewFile: (filePath: string) =>
    ipcRenderer.invoke('shelf:preview-file', filePath),
  createRenamedCopy: (sourcePath: string, newName: string) =>
    ipcRenderer.invoke('shelf:create-renamed-copy', sourcePath, newName),
  showItemContextMenu: (payload: ItemContextMenuPayload) =>
    ipcRenderer.invoke('shelf:show-item-context-menu', payload),
  triggerPaste: () => ipcRenderer.send('shelf:trigger-paste'),
  pasteClipboard: () => ipcRenderer.invoke('shelf:paste-clipboard'),
  copyFiles: (paths: string[]) => ipcRenderer.invoke('shelf:copy-files', paths),
  saveAs: (sourcePath: string, defaultName: string) =>
    ipcRenderer.invoke('shelf:save-as', sourcePath, defaultName),
  revealInFolder: (filePath: string) => ipcRenderer.invoke('shelf:reveal-in-folder', filePath),
  openFile: (filePath: string) => ipcRenderer.invoke('shelf:open-file', filePath),
  getState: () => ipcRenderer.invoke('shelf:get-state'),
  setPinned: (pinned: boolean) => ipcRenderer.invoke('shelf:set-pinned', pinned),
  setDockSide: (side: DockSide) => ipcRenderer.invoke('shelf:set-dock-side', side),
  setShakeToWake: (enabled: boolean) =>
    ipcRenderer.invoke('shelf:set-shake-to-wake', enabled),
  setPreference: (key, enabled) => ipcRenderer.invoke('shelf:set-preference', key, enabled),
  setInteractionActive: (active) => ipcRenderer.send('shelf:interaction-active', active),
  setExpanded: (expanded: boolean) => ipcRenderer.invoke('shelf:set-expanded', expanded),
  quitApp: () => ipcRenderer.send('shelf:quit'),
  onStateChanged: (callback: (state: ShelfState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: ShelfState) => callback(state);
    ipcRenderer.on('shelf:state-changed', handler);
    return () => {
      ipcRenderer.removeListener('shelf:state-changed', handler);
    };
  },
  onCursorLeftWindow: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('shelf:cursor-left', handler);
    return () => {
      ipcRenderer.removeListener('shelf:cursor-left', handler);
    };
  },
  onCaptureClipboard: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('shelf:capture-clipboard', handler);
    return () => ipcRenderer.removeListener('shelf:capture-clipboard', handler);
  },
  onFilesMissing: (callback: (missingPaths: string[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, paths: string[]) => callback(paths);
    ipcRenderer.on('shelf:files-missing', handler);
    return () => {
      ipcRenderer.removeListener('shelf:files-missing', handler);
    };
  },
  onDragOutCompleted: (callback: (draggedPaths: string[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, paths: string[]) => callback(paths);
    ipcRenderer.on('shelf:drag-out-completed', handler);
    return () => {
      ipcRenderer.removeListener('shelf:drag-out-completed', handler);
    };
  },
};

contextBridge.exposeInMainWorld('dropShelf', api);
