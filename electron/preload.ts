import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { DockSide, DropShelfAPI, ShelfState } from '../src/types/shelf';

const api: DropShelfAPI = {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  inspectFiles: (paths: string[]) => ipcRenderer.invoke('shelf:inspect-files', paths),
  pickFiles: () => ipcRenderer.invoke('shelf:pick-files'),
  startDrag: (paths: string[]) => ipcRenderer.send('shelf:start-drag', paths),
  packZip: (paths: string[], customName?: string) =>
    ipcRenderer.invoke('shelf:pack-zip', paths, customName),
  saveAs: (sourcePath: string, defaultName: string) =>
    ipcRenderer.invoke('shelf:save-as', sourcePath, defaultName),
  revealInFolder: (filePath: string) => ipcRenderer.invoke('shelf:reveal-in-folder', filePath),
  openFile: (filePath: string) => ipcRenderer.invoke('shelf:open-file', filePath),
  getState: () => ipcRenderer.invoke('shelf:get-state'),
  setPinned: (pinned: boolean) => ipcRenderer.invoke('shelf:set-pinned', pinned),
  setDockSide: (side: DockSide) => ipcRenderer.invoke('shelf:set-dock-side', side),
  setExpanded: (expanded: boolean) => ipcRenderer.invoke('shelf:set-expanded', expanded),
  quitApp: () => ipcRenderer.send('shelf:quit'),
  onStateChanged: (callback: (state: ShelfState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: ShelfState) => callback(state);
    ipcRenderer.on('shelf:state-changed', handler);
    return () => {
      ipcRenderer.removeListener('shelf:state-changed', handler);
    };
  },
};

contextBridge.exposeInMainWorld('dropShelf', api);
