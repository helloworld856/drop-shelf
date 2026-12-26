import path from 'node:path';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  screen,
  shell,
  Tray,
} from 'electron';
import type { DockSide, ShelfState } from '../src/types/shelf';
import { createShelfIcon } from './iconHelper';
import {
  getDragIconForPaths,
  inspectFilePaths,
  packPathsToZip,
} from './fileService';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const WINDOW_WIDTH = 396;
const WINDOW_HEIGHT = 596;
const EDGE_TRIGGER_PX = 14;
const EDGE_HANDLE_VERTICAL_PADDING = 60;
const COLLAPSE_MARGIN_PX = 40;
const AUTO_COLLAPSE_DELAY_MS = 550;

// DropShelf is 100% local-first; bypass system HTTP proxies so localhost/127.0.0.1 dev server never gets hijacked
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('proxy-bypass-list', '<-loopback>');

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let edgeTimer: NodeJS.Timeout | null = null;

let dockSide: DockSide = 'right';
let isPinned = false;
let isExpanded = true;
let activeHotkey = 'Alt+S';
let isModalOpen = false;
let hasPointerEnteredSinceExpand = false;
let graceUntil = Date.now() + 3000;
let outsideSince: number | null = null;
let edgeHoverTicks = 0;

function getCurrentState(): ShelfState {
  return {
    dockSide,
    isPinned,
    isExpanded,
    hotkey: activeHotkey,
  };
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shelf:state-changed', getCurrentState());
  }
  updateTrayMenu();
}

function positionWindowOnEdge() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const primary = screen.getPrimaryDisplay();
  const { x, y, width, height } = primary.workArea;

  const targetX =
    dockSide === 'right' ? x + width - WINDOW_WIDTH : x;
  const targetY = Math.round(y + (height - WINDOW_HEIGHT) / 2);

  mainWindow.setBounds({
    x: targetX,
    y: targetY,
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
  });
}

function setExpanded(nextExpanded: boolean, withGraceMs = 0, requireEnterToAutoHide = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (nextExpanded && withGraceMs > 0) {
    graceUntil = Math.max(graceUntil, Date.now() + withGraceMs);
  }
  if (nextExpanded && requireEnterToAutoHide) {
    hasPointerEnteredSinceExpand = false;
  }
  if (isExpanded === nextExpanded) {
    if (nextExpanded) {
      mainWindow.setIgnoreMouseEvents(false);
      mainWindow.showInactive();
    }
    return;
  }

  isExpanded = nextExpanded;
  outsideSince = null;

  if (isExpanded) {
    hasPointerEnteredSinceExpand = !requireEnterToAutoHide;
    mainWindow.setIgnoreMouseEvents(false);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.showInactive();
  } else {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  }

  broadcastState();
}

function startEdgeSensor() {
  if (edgeTimer) clearInterval(edgeTimer);

  edgeTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;

    const cursor = screen.getCursorScreenPoint();
    const bounds = mainWindow.getBounds();
    const primary = screen.getPrimaryDisplay();
    const workArea = primary.workArea;

    if (!isExpanded) {
      // Check if cursor is near the vertical handle band on the docked screen edge
      const inVerticalBand =
        cursor.y >= bounds.y + EDGE_HANDLE_VERTICAL_PADDING &&
        cursor.y <= bounds.y + bounds.height - EDGE_HANDLE_VERTICAL_PADDING;

      const nearEdge =
        dockSide === 'right'
          ? cursor.x >= workArea.x + workArea.width - EDGE_TRIGGER_PX
          : cursor.x <= workArea.x + EDGE_TRIGGER_PX;

      if (inVerticalBand && nearEdge) {
        edgeHoverTicks++;
        if (edgeHoverTicks >= 1) {
          edgeHoverTicks = 0;
          setExpanded(true, 1200, false);
        }
      } else {
        edgeHoverTicks = 0;
      }
      return;
    }

    const strictlyInsideWindow =
      cursor.x >= bounds.x &&
      cursor.x <= bounds.x + bounds.width &&
      cursor.y >= bounds.y &&
      cursor.y <= bounds.y + bounds.height;

    if (strictlyInsideWindow) {
      hasPointerEnteredSinceExpand = true;
    }

    // Currently expanded: wait until user has entered at least once (when summoned via startup/hotkey/tray)
    if (isPinned || isModalOpen || !hasPointerEnteredSinceExpand || Date.now() < graceUntil) {
      outsideSince = null;
      return;
    }

    const insideWithMargin =
      cursor.x >= bounds.x - COLLAPSE_MARGIN_PX &&
      cursor.x <= bounds.x + bounds.width + COLLAPSE_MARGIN_PX &&
      cursor.y >= bounds.y - COLLAPSE_MARGIN_PX &&
      cursor.y <= bounds.y + bounds.height + COLLAPSE_MARGIN_PX;

    if (insideWithMargin) {
      outsideSince = null;
    } else {
      if (outsideSince === null) {
        outsideSince = Date.now();
      } else if (Date.now() - outsideSince >= AUTO_COLLAPSE_DELAY_MS) {
        setExpanded(false);
      }
    }
  }, 70);
}

function updateTrayMenu() {
  if (!tray) return;
  const contextMenu = Menu.buildFromTemplate([
    {
      label: isExpanded ? '收起暂存架' : `呼出暂存架 (${activeHotkey})`,
      click: () => {
        if (isExpanded) {
          isPinned = false;
          setExpanded(false);
        } else {
          setExpanded(true, 4500, true);
        }
      },
    },
    {
      label: '固定展开 (不自动收起)',
      type: 'checkbox',
      checked: isPinned,
      click: (item) => {
        isPinned = item.checked;
        if (isPinned) setExpanded(true, 1000);
        broadcastState();
      },
    },
    { type: 'separator' },
    {
      label: '停靠在屏幕右侧',
      type: 'radio',
      checked: dockSide === 'right',
      click: () => {
        dockSide = 'right';
        positionWindowOnEdge();
        setExpanded(true, 3000);
        broadcastState();
      },
    },
    {
      label: '停靠在屏幕左侧',
      type: 'radio',
      checked: dockSide === 'left',
      click: () => {
        dockSide = 'left';
        positionWindowOnEdge();
        setExpanded(true, 3000);
        broadcastState();
      },
    },
    { type: 'separator' },
    {
      label: '退出 DropShelf',
      click: () => {
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
}

function setupTray() {
  const icon = createShelfIcon(32, false);
  tray = new Tray(icon);
  tray.setToolTip(`DropShelf 磁吸暂存架 (${activeHotkey})`);
  tray.on('click', () => {
    if (isExpanded && !isPinned) {
      setExpanded(false);
    } else {
      setExpanded(true, 4500, true);
    }
  });
  updateTrayMenu();
}

function registerShortcuts() {
  const candidates = ['Alt+S', 'CommandOrControl+Shift+S'];
  for (const shortcut of candidates) {
    const ok = globalShortcut.register(shortcut, () => {
      if (isExpanded) {
        if (isPinned) {
          isPinned = false;
        }
        setExpanded(false);
      } else {
        setExpanded(true, 4500, true);
      }
    });
    if (ok) {
      activeHotkey = shortcut;
      break;
    }
  }
}

function setupIpcHandlers() {
  ipcMain.handle('shelf:get-state', () => getCurrentState());

  ipcMain.handle('shelf:set-pinned', (_event, pinned: boolean) => {
    isPinned = Boolean(pinned);
    if (isPinned) {
      setExpanded(true, 1000);
    }
    broadcastState();
    return getCurrentState();
  });

  ipcMain.handle('shelf:set-dock-side', (_event, side: DockSide) => {
    dockSide = side === 'left' ? 'left' : 'right';
    positionWindowOnEdge();
    setExpanded(true, 2500);
    broadcastState();
    return getCurrentState();
  });

  ipcMain.handle('shelf:set-expanded', (_event, expanded: boolean) => {
    if (!expanded && isPinned) {
      isPinned = false;
    }
    setExpanded(Boolean(expanded), expanded ? 3500 : 0);
    broadcastState();
    return getCurrentState();
  });

  ipcMain.handle('shelf:inspect-files', async (_event, paths: string[]) => {
    return inspectFilePaths(paths);
  });

  ipcMain.handle('shelf:pick-files', async () => {
    if (!mainWindow) return [];
    isModalOpen = true;
    try {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: '添加文件到 DropShelf 暂存架',
        properties: ['openFile', 'multiSelections'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return [];
      }
      return inspectFilePaths(result.filePaths);
    } finally {
      isModalOpen = false;
      graceUntil = Date.now() + 2000;
    }
  });

  ipcMain.on('shelf:start-drag', (event, rawPaths: string[]) => {
    const validPaths = (rawPaths || []).filter(Boolean);
    if (validPaths.length === 0) return;

    graceUntil = Date.now() + 2500;
    const icon = getDragIconForPaths(validPaths);
    if (validPaths.length === 1) {
      event.sender.startDrag({
        file: validPaths[0],
        icon,
      });
    } else {
      event.sender.startDrag({
        file: validPaths[0],
        files: validPaths,
        icon,
      });
    }
  });

  ipcMain.handle(
    'shelf:pack-zip',
    async (_event, paths: string[], customName?: string) => {
      graceUntil = Date.now() + 3000;
      return packPathsToZip(paths, customName);
    }
  );

  ipcMain.handle(
    'shelf:save-as',
    async (_event, sourcePath: string, defaultName: string) => {
      if (!mainWindow) return false;
      isModalOpen = true;
      try {
        const res = await dialog.showSaveDialog(mainWindow, {
          title: '保存文件',
          defaultPath: defaultName,
          filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
        });
        if (res.canceled || !res.filePath) return false;
        await fs.copyFile(sourcePath, res.filePath);
        shell.showItemInFolder(res.filePath);
        return true;
      } finally {
        isModalOpen = false;
        graceUntil = Date.now() + 2000;
      }
    }
  );

  ipcMain.handle('shelf:reveal-in-folder', (_event, filePath: string) => {
    shell.showItemInFolder(filePath);
  });

  ipcMain.handle('shelf:open-file', async (_event, filePath: string) => {
    await shell.openPath(filePath);
  });

  ipcMain.on('shelf:quit', () => {
    app.quit();
  });
}

function createWindow() {
  const appIcon = createShelfIcon(64, false);

  const preloadMjs = path.join(__dirname, 'preload.mjs');
  const preloadPath = fsSync.existsSync(preloadMjs)
    ? preloadMjs
    : path.join(__dirname, 'preload.js');

  mainWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    icon: appIcon,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  positionWindowOnEdge();

  mainWindow.webContents.session.setProxy({ mode: 'direct' }).then(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (process.env.VITE_DEV_SERVER_URL) {
      const safeDevUrl = process.env.VITE_DEV_SERVER_URL.replace(
        '://localhost:',
        '://127.0.0.1:'
      );
      mainWindow.loadURL(safeDevUrl);
    } else {
      mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }
  });

  screen.on('display-metrics-changed', () => {
    positionWindowOnEdge();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    setExpanded(true, 4500, true);
  });

  app.whenReady().then(() => {
    setupIpcHandlers();
    registerShortcuts();
    createWindow();
    setupTray();
    startEdgeSensor();
  });
}

app.on('will-quit', () => {
  if (edgeTimer) clearInterval(edgeTimer);
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
