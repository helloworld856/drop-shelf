import path from 'node:path';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  type Display,
  globalShortcut,
  ipcMain,
  Menu,
  powerMonitor,
  type Rectangle,
  screen,
  shell,
  Tray,
} from 'electron';
import type {
  ClipboardCopyResult,
  DockSide,
  FileActionResult,
  ShelfState,
} from '../src/types/shelf';
import { createShelfIcon } from './iconHelper';
import {
  cleanupStaleStagingArchives,
  copyFilesToClipboard,
  getDragIconForPaths,
  inspectFilePaths,
  packPathsToZip,
  pasteFromClipboard,
} from './fileService';
import { loadPreferences, savePreferences } from './store';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const WINDOW_WIDTH = 372;
const WINDOW_HEIGHT = 588;
const CARD_WIDTH = 332;
const CARD_HEIGHT = 516;
const CARD_EDGE_GAP = 14;
const EDGE_TRIGGER_PX = 5;
const EDGE_OUTER_SLOP_PX = 2;
const EDGE_APPROACH_PX = 240;
const EDGE_HOVER_DWELL_MS = 115;
const EDGE_HANDLE_VERTICAL_PADDING = 60;
const COLLAPSE_MARGIN_PX = 32;
const AUTO_COLLAPSE_DELAY_MS = 520;
const NEAR_POLL_MS = 60;
const FAR_POLL_MS = 160;
const IDLE_PINNED_POLL_MS = 260;

// DropShelf is 100% local-first; bypass system HTTP proxies so 127.0.0.1 dev server never gets hijacked
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('proxy-bypass-list', '<-loopback>');

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let edgeTimer: NodeJS.Timeout | null = null;
let macDragCompleteTimer: NodeJS.Timeout | null = null;
let currentPollIntervalMs = NEAR_POLL_MS;
let isSystemSuspended = false;
let isCursorNearEdgeZone = true;
let activeDisplayId: number | null = null;
let cachedWindowBounds: Rectangle | null = null;
let cachedWorkArea: Rectangle | null = null;

let dockSide: DockSide = 'right';
let isPinned = false;
let isExpanded = true;
let activeHotkey = 'Alt+S';
let isModalOpen = false;
let hasPointerEnteredSinceExpand = false;
let wasCursorInsideWindow = false;
let graceUntil = Date.now() + 3000;
let outsideSince: number | null = null;
let edgeHoverSince: number | null = null;

function getCurrentState(): ShelfState {
  return {
    dockSide,
    isPinned,
    isExpanded,
    hotkey: activeHotkey,
  };
}

function persistCurrentPrefs() {
  savePreferences({ dockSide, isPinned });
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shelf:state-changed', getCurrentState());
  }
  updateTrayMenu();
  adjustSensorPollingRate();
}

function notifyMissingFiles(missingPaths: string[]) {
  if (missingPaths.length === 0) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shelf:files-missing', missingPaths);
  }
}

function notifyDragOutCompleted(draggedPaths: string[]) {
  if (draggedPaths.length === 0) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shelf:drag-out-completed', draggedPaths);
  }
}

function getActiveDisplay(preferCursor = false): Display {
  if (preferCursor || activeDisplayId === null) {
    const cursorDisp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    activeDisplayId = cursorDisp.id;
    return cursorDisp;
  }

  const matched = screen.getAllDisplays().find((d) => d.id === activeDisplayId);
  if (matched) return matched;

  const fallback =
    screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) ||
    screen.getPrimaryDisplay();
  activeDisplayId = fallback.id;
  return fallback;
}

function syncWindowMetrics() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  cachedWorkArea = getActiveDisplay(false).workArea;
  cachedWindowBounds = mainWindow.getBounds();
}

function positionWindowOnEdge(preferCursorDisplay = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const targetDisplay = getActiveDisplay(preferCursorDisplay);
  const workArea = targetDisplay.workArea;
  const { x, y, width, height } = workArea;

  const clampedHeight = Math.min(WINDOW_HEIGHT, height);
  const targetX = dockSide === 'right' ? x + width - WINDOW_WIDTH : x;
  const targetY = Math.max(y, Math.round(y + (height - clampedHeight) / 2));

  const nextBounds: Rectangle = {
    x: targetX,
    y: targetY,
    width: WINDOW_WIDTH,
    height: clampedHeight,
  };
  mainWindow.setBounds(nextBounds);
  cachedWorkArea = workArea;
  cachedWindowBounds = nextBounds;
}

function snapToCursorDisplayBeforeExpand() {
  const cursorDisp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  if (cursorDisp.id !== activeDisplayId) {
    activeDisplayId = cursorDisp.id;
    positionWindowOnEdge(false);
  }
}

function getInteractiveCardBounds(windowBounds: Rectangle): Rectangle {
  const cardHeight = Math.min(CARD_HEIGHT, windowBounds.height);
  const cardY = windowBounds.y + Math.round((windowBounds.height - cardHeight) / 2);
  const cardX =
    dockSide === 'right'
      ? windowBounds.x + windowBounds.width - CARD_EDGE_GAP - CARD_WIDTH
      : windowBounds.x + CARD_EDGE_GAP;

  return {
    x: cardX,
    y: cardY,
    width: CARD_WIDTH,
    height: cardHeight,
  };
}

function isPointInsideRect(pt: { x: number; y: number }, rect: Rectangle): boolean {
  return (
    pt.x >= rect.x &&
    pt.x <= rect.x + rect.width &&
    pt.y >= rect.y &&
    pt.y <= rect.y + rect.height
  );
}

function setExpanded(
  nextExpanded: boolean,
  withGraceMs = 0,
  requireEnterToAutoHide = false
) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (nextExpanded && !isExpanded) {
    snapToCursorDisplayBeforeExpand();
  }
  if (nextExpanded && withGraceMs > 0) {
    graceUntil = Math.max(graceUntil, Date.now() + withGraceMs);
  }
  if (nextExpanded && requireEnterToAutoHide) {
    hasPointerEnteredSinceExpand = false;
  }
  if (isExpanded === nextExpanded) {
    if (nextExpanded) {
      mainWindow.setIgnoreMouseEvents(false);
      if (!mainWindow.isVisible()) {
        mainWindow.showInactive();
      }
    }
    return;
  }

  isExpanded = nextExpanded;
  outsideSince = null;
  edgeHoverSince = null;

  if (isExpanded) {
    isCursorNearEdgeZone = true;
    hasPointerEnteredSinceExpand = !requireEnterToAutoHide;
    mainWindow.setIgnoreMouseEvents(false);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.showInactive();
  } else {
    wasCursorInsideWindow = false;
    // Pure OS-level click-through without { forward: true } avoids Electron's continuous mouse-hook timer
    mainWindow.setIgnoreMouseEvents(true);
  }

  broadcastState();
}

function runEdgeSensorTick() {
  if (isSystemSuspended || !mainWindow || mainWindow.isDestroyed()) return;

  const now = Date.now();
  const cursor = screen.getCursorScreenPoint();

  // While collapsed, seamlessly follow the monitor where the cursor is currently working
  if (!isExpanded) {
    const cursorDisp = screen.getDisplayNearestPoint(cursor);
    if (cursorDisp.id !== activeDisplayId) {
      activeDisplayId = cursorDisp.id;
      positionWindowOnEdge(false);
    }
  }

  if (!cachedWindowBounds || !cachedWorkArea) {
    syncWindowMetrics();
    if (!cachedWindowBounds || !cachedWorkArea) return;
  }

  const bounds = cachedWindowBounds;
  const workArea = cachedWorkArea;
  const cardBounds = getInteractiveCardBounds(bounds);

  const strictlyInsideCard = isPointInsideRect(cursor, cardBounds);

  if (wasCursorInsideWindow && !strictlyInsideCard) {
    wasCursorInsideWindow = false;
    mainWindow.webContents.send('shelf:cursor-left');
  } else if (strictlyInsideCard) {
    wasCursorInsideWindow = true;
  }

  if (!isExpanded) {
    const rightEdge = workArea.x + workArea.width;
    const leftEdge = workArea.x;

    const distFromEdge =
      dockSide === 'right'
        ? Math.abs(rightEdge - cursor.x)
        : Math.abs(cursor.x - leftEdge);

    const nextNearZone =
      distFromEdge <= EDGE_APPROACH_PX &&
      cursor.y >= bounds.y - 40 &&
      cursor.y <= bounds.y + bounds.height + 40;

    if (nextNearZone !== isCursorNearEdgeZone) {
      isCursorNearEdgeZone = nextNearZone;
      adjustSensorPollingRate();
    }

    const inVerticalBand =
      cursor.y >= bounds.y + EDGE_HANDLE_VERTICAL_PADDING &&
      cursor.y <= bounds.y + bounds.height - EDGE_HANDLE_VERTICAL_PADDING;

    // Bound outer side by EDGE_OUTER_SLOP_PX so adjacent secondary monitors never false-trigger
    const nearEdge =
      dockSide === 'right'
        ? cursor.x >= rightEdge - EDGE_TRIGGER_PX && cursor.x <= rightEdge + EDGE_OUTER_SLOP_PX
        : cursor.x >= leftEdge - EDGE_OUTER_SLOP_PX && cursor.x <= leftEdge + EDGE_TRIGGER_PX;

    if (inVerticalBand && nearEdge) {
      if (edgeHoverSince === null) {
        edgeHoverSince =
          currentPollIntervalMs === FAR_POLL_MS ? now - 35 : now;
        if (currentPollIntervalMs !== NEAR_POLL_MS) {
          isCursorNearEdgeZone = true;
          adjustSensorPollingRate();
        }
      } else if (now - edgeHoverSince >= EDGE_HOVER_DWELL_MS) {
        edgeHoverSince = null;
        setExpanded(true, 1200, false);
      }
    } else {
      edgeHoverSince = null;
    }
    return;
  }

  if (strictlyInsideCard) {
    hasPointerEnteredSinceExpand = true;
  }

  if (isPinned || isModalOpen || !hasPointerEnteredSinceExpand || now < graceUntil) {
    outsideSince = null;
    return;
  }

  const minX =
    dockSide === 'right'
      ? cardBounds.x - COLLAPSE_MARGIN_PX
      : workArea.x - EDGE_OUTER_SLOP_PX;
  const maxX =
    dockSide === 'right'
      ? workArea.x + workArea.width + EDGE_OUTER_SLOP_PX
      : cardBounds.x + cardBounds.width + COLLAPSE_MARGIN_PX;

  const insideWithMargin =
    cursor.x >= minX &&
    cursor.x <= maxX &&
    cursor.y >= cardBounds.y - COLLAPSE_MARGIN_PX &&
    cursor.y <= cardBounds.y + cardBounds.height + COLLAPSE_MARGIN_PX;

  if (insideWithMargin) {
    outsideSince = null;
  } else if (outsideSince === null) {
    outsideSince = now;
  } else if (now - outsideSince >= AUTO_COLLAPSE_DELAY_MS) {
    setExpanded(false);
  }
}

function adjustSensorPollingRate() {
  if (isSystemSuspended) {
    if (edgeTimer) {
      clearInterval(edgeTimer);
      edgeTimer = null;
    }
    return;
  }

  let desiredMs: number;
  if (isExpanded) {
    desiredMs = isPinned ? IDLE_PINNED_POLL_MS : NEAR_POLL_MS;
  } else {
    desiredMs = isCursorNearEdgeZone ? NEAR_POLL_MS : FAR_POLL_MS;
  }

  if (edgeTimer && currentPollIntervalMs === desiredMs) return;
  currentPollIntervalMs = desiredMs;
  if (edgeTimer) clearInterval(edgeTimer);
  edgeTimer = setInterval(runEdgeSensorTick, currentPollIntervalMs);
}

function updateTrayMenu() {
  if (!tray) return;
  const contextMenu = Menu.buildFromTemplate([
    {
      label: isExpanded ? '收起暂存架' : `呼出暂存架 (${activeHotkey})`,
      click: () => {
        if (isExpanded) {
          if (isPinned) {
            isPinned = false;
            persistCurrentPrefs();
          }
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
        persistCurrentPrefs();
        if (isPinned) {
          setExpanded(true, 1000);
        }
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
        persistCurrentPrefs();
        positionWindowOnEdge(false);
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
        persistCurrentPrefs();
        positionWindowOnEdge(false);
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
  const iconSize = process.platform === 'darwin' ? 22 : 32;
  const icon = createShelfIcon(iconSize, false);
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
          persistCurrentPrefs();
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

async function openPickerDialog(pickDirectories: boolean) {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  isModalOpen = true;
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: pickDirectories ? '添加文件夹到暂存架' : '添加文件到暂存架',
      properties: [
        pickDirectories ? 'openDirectory' : 'openFile',
        'multiSelections',
      ],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return [];
    }
    return inspectFilePaths(result.filePaths);
  } finally {
    isModalOpen = false;
    graceUntil = Date.now() + 2000;
  }
}

function buildSaveDialogFilters(defaultName: string): Electron.FileFilter[] {
  const ext = path.extname(defaultName).toLowerCase();
  if (ext === '.zip') return [{ name: 'ZIP 归档', extensions: ['zip'] }];
  if (ext === '.png') return [{ name: 'PNG 图片', extensions: ['png'] }];
  if (ext === '.txt') return [{ name: '文本文件', extensions: ['txt'] }];
  if (ext.length > 1) {
    const clean = ext.slice(1);
    return [{ name: `${clean.toUpperCase()} 文件`, extensions: [clean] }];
  }
  return [{ name: '所有文件', extensions: ['*'] }];
}

function setupIpcHandlers() {
  ipcMain.handle('shelf:get-state', () => getCurrentState());

  ipcMain.handle('shelf:set-pinned', (_event, pinned: boolean) => {
    isPinned = Boolean(pinned);
    persistCurrentPrefs();
    if (isPinned) {
      setExpanded(true, 1000);
    }
    broadcastState();
    return getCurrentState();
  });

  ipcMain.handle('shelf:set-dock-side', (_event, side: DockSide) => {
    dockSide = side === 'left' ? 'left' : 'right';
    persistCurrentPrefs();
    positionWindowOnEdge(false);
    setExpanded(true, 2500);
    broadcastState();
    return getCurrentState();
  });

  ipcMain.handle('shelf:set-expanded', (_event, expanded: boolean) => {
    const next = Boolean(expanded);
    const prevExpanded = isExpanded;
    let pinChanged = false;
    if (!next && isPinned) {
      isPinned = false;
      pinChanged = true;
      persistCurrentPrefs();
    }
    setExpanded(next, next ? 3500 : 0);
    if (pinChanged && prevExpanded === next) {
      broadcastState();
    }
    return getCurrentState();
  });

  ipcMain.handle('shelf:inspect-files', async (_event, paths: string[]) => {
    return inspectFilePaths(Array.isArray(paths) ? paths : []);
  });

  ipcMain.handle('shelf:pick-files', () => openPickerDialog(false));
  ipcMain.handle('shelf:pick-folders', () => openPickerDialog(true));

  ipcMain.handle('shelf:paste-clipboard', async () => {
    graceUntil = Math.max(graceUntil, Date.now() + 2500);
    return pasteFromClipboard();
  });

  ipcMain.handle(
    'shelf:copy-files',
    async (_event, paths: string[]): Promise<ClipboardCopyResult> => {
      graceUntil = Math.max(graceUntil, Date.now() + 2000);
      const res = await copyFilesToClipboard(paths);
      if (res.missingPaths.length > 0) {
        notifyMissingFiles(res.missingPaths);
      }
      return {
        ok: res.ok,
        count: res.count,
        error: res.error,
      };
    }
  );

  ipcMain.on('shelf:start-drag', (event, rawPaths: string[]) => {
    const requested = (Array.isArray(rawPaths) ? rawPaths : []).filter(Boolean);
    if (requested.length === 0) return;

    const existing: string[] = [];
    const missing: string[] = [];
    for (const p of requested) {
      if (fsSync.existsSync(p)) {
        existing.push(p);
      } else {
        missing.push(p);
      }
    }

    if (missing.length > 0) {
      notifyMissingFiles(missing);
    }
    if (existing.length === 0) return;

    graceUntil = Date.now() + 2500;
    const dragStartMs = Date.now();

    try {
      const icon = getDragIconForPaths(existing);
      if (existing.length === 1) {
        event.sender.startDrag({
          file: existing[0],
          icon,
        });
      } else {
        event.sender.startDrag({
          file: existing[0],
          files: existing,
          icon,
        });
      }

      if (process.platform === 'win32') {
        // On Windows, startDrag blocks inside Win32 DoDragDrop until drop or cancel
        const elapsed = Date.now() - dragStartMs;
        const dropCursor = screen.getCursorScreenPoint();
        const cardRect = cachedWindowBounds
          ? getInteractiveCardBounds(cachedWindowBounds)
          : null;
        const droppedOutsideCard =
          !cardRect || !isPointInsideRect(dropCursor, cardRect);

        if (droppedOutsideCard && elapsed >= 80) {
          setTimeout(() => {
            notifyDragOutCompleted(existing);
          }, 180);
        }
      } else {
        // On macOS, startDrag initiates an async Cocoa drag session
        if (macDragCompleteTimer) clearTimeout(macDragCompleteTimer);
        macDragCompleteTimer = setTimeout(() => {
          macDragCompleteTimer = null;
          const endCursor = screen.getCursorScreenPoint();
          const cardRect = cachedWindowBounds
            ? getInteractiveCardBounds(cachedWindowBounds)
            : null;
          if (!cardRect || !isPointInsideRect(endCursor, cardRect)) {
            notifyDragOutCompleted(existing);
          }
        }, 900);
      }
    } catch {
      // Prevent uncaught Win32 OLE drag exceptions from crashing main process
    }
  });

  ipcMain.handle(
    'shelf:pack-zip',
    async (_event, paths: string[], customName?: string) => {
      graceUntil = Date.now() + 3000;
      const requested = (Array.isArray(paths) ? paths : []).filter(Boolean);
      const missing = requested.filter((p) => !fsSync.existsSync(p));
      if (missing.length > 0) {
        notifyMissingFiles(missing);
      }
      return packPathsToZip(requested, customName);
    }
  );

  ipcMain.handle(
    'shelf:save-as',
    async (_event, sourcePath: string, defaultName: string): Promise<FileActionResult> => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return { ok: false, error: '窗口未就绪' };
      }
      if (!sourcePath || !fsSync.existsSync(sourcePath)) {
        if (sourcePath) notifyMissingFiles([sourcePath]);
        return { ok: false, missing: true, error: '原临时文件已不存在' };
      }

      isModalOpen = true;
      try {
        const res = await dialog.showSaveDialog(mainWindow, {
          title: '存储文件',
          defaultPath: defaultName,
          filters: buildSaveDialogFilters(defaultName),
        });
        if (res.canceled || !res.filePath) return { ok: false };
        await fs.copyFile(sourcePath, res.filePath);
        shell.showItemInFolder(res.filePath);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : '存储文件失败',
        };
      } finally {
        isModalOpen = false;
        graceUntil = Date.now() + 2000;
      }
    }
  );

  ipcMain.handle(
    'shelf:reveal-in-folder',
    (_event, filePath: string): FileActionResult => {
      if (!filePath || !fsSync.existsSync(filePath)) {
        if (filePath) notifyMissingFiles([filePath]);
        return { ok: false, missing: true, error: '原文件已被移动或删除' };
      }
      shell.showItemInFolder(filePath);
      return { ok: true };
    }
  );

  ipcMain.handle(
    'shelf:open-file',
    async (_event, filePath: string): Promise<FileActionResult> => {
      if (!filePath || !fsSync.existsSync(filePath)) {
        if (filePath) notifyMissingFiles([filePath]);
        return { ok: false, missing: true, error: '原文件已被移动或删除' };
      }
      const errMessage = await shell.openPath(filePath);
      if (errMessage) {
        return { ok: false, error: errMessage };
      }
      return { ok: true };
    }
  );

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

  // Prevent accidental file drops outside React handlers from navigating Chromium away from the app
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  positionWindowOnEdge(true);
  mainWindow.on('moved', syncWindowMetrics);
  mainWindow.on('resized', syncWindowMetrics);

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

  const handleDisplayChange = () => positionWindowOnEdge(false);
  screen.on('display-metrics-changed', handleDisplayChange);
  screen.on('display-added', handleDisplayChange);
  screen.on('display-removed', handleDisplayChange);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    setExpanded(true, 4500, true);
  });

  app.whenReady().then(() => {
    const prefs = loadPreferences();
    dockSide = prefs.dockSide;
    isPinned = prefs.isPinned;

    setupIpcHandlers();
    registerShortcuts();
    createWindow();
    setupTray();
    adjustSensorPollingRate();

    const pauseSensor = () => {
      isSystemSuspended = true;
      edgeHoverSince = null;
      adjustSensorPollingRate();
    };
    const resumeSensor = () => {
      isSystemSuspended = false;
      syncWindowMetrics();
      adjustSensorPollingRate();
    };
    powerMonitor.on('suspend', pauseSensor);
    powerMonitor.on('lock-screen', pauseSensor);
    powerMonitor.on('resume', resumeSensor);
    powerMonitor.on('unlock-screen', resumeSensor);

    // Asynchronously prune temporary artifacts older than 24h without delaying startup
    setTimeout(() => {
      cleanupStaleStagingArchives();
    }, 5000);
  });
}

app.on('activate', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  } else {
    setExpanded(true, 4500, true);
  }
});

app.on('will-quit', () => {
  if (edgeTimer) clearInterval(edgeTimer);
  if (macDragCompleteTimer) clearTimeout(macDragCompleteTimer);
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
