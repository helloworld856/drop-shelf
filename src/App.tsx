import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Ellipsis,
  FileText,
  Loader2,
  Moon,
  PanelLeft,
  PanelRight,
  Pin,
  Plus,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type {
  ImageCompressionPreset,
  ImageOutputFormat,
  ShelfItem,
  ShelfPreference,
  ShelfState,
} from './types/shelf';
import { FileCard } from './components/FileCard';
import { QuickLookModal } from './components/QuickLookModal';
import { emptyList, shelfReducer } from './utils/shelfList';
import { RenameSheet } from './components/RenameSheet';
import { ShelfMenu } from './components/ShelfMenu';
import { useRowReorder } from './hooks/useRowReorder';
import { formatBytes } from './utils/format';
import {
  convertImageBytes,
  IMAGE_PRESET_CONFIG,
  isProcessableImage,
  OUTPUT_LABEL_BY_FORMAT,
} from './utils/imageProcessor';

const ADDED_AT_KEY = 'dropshelf-added-at';
const STAGED_STORAGE_KEY = 'dropshelf-staged-paths';
const THEME_STORAGE_KEY = 'dropshelf-theme';
const CLEAR_AFTER_ZIP_KEY = 'dropshelf-clear-after-zip';
const AUTO_REMOVE_DRAG_KEY = 'dropshelf-auto-remove-drag';
const COLLAPSE_UNMOUNT_DELAY_MS = 320;

interface ToastMessage {
  text: string;
  isWarning?: boolean;
  undo?: boolean;
  capture?: boolean;
}

function pathKey(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase();
}

function hasFilesPayload(e: React.DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return Boolean(types && Array.from(types).includes('Files'));
}

function readBoolStorage(key: string, fallback = false): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === '1' || val === 'true') return true;
    if (val === '0' || val === 'false') return false;
  } catch {
    // Ignore storage read errors
  }
  return fallback;
}

export const App: React.FC = () => {
  const [shelfState, setShelfState] = useState<ShelfState>({
    dockSide: 'right',
    isPinned: false,
    isExpanded: false,
    shakeToWake: true,
    hotkey: 'Alt+S',
    captureHotkey: 'Alt+V',
    captureEnabled: false,
    loginAvailable: false,
    openAtLogin: false,
    showEdgeHandle: false,
    sensorsPaused: false,
  });
  const [keepMountedDuringCollapse, setKeepMountedDuringCollapse] = useState(false);
  const [slideOpen, setSlideOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // Ignore storage access errors
    }
    return false;
  });
  const [{ items, selectedIds, anchor, history }, dispatch] = useReducer(shelfReducer, emptyList);
  const [hasHydratedItems, setHasHydratedItems] = useState(false);
  const undoPending = useRef(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isPacking, setIsPacking] = useState(false);
  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [processingLabel, setProcessingLabel] = useState('');
  const [customZipName, setCustomZipName] = useState('');
  const [clearAfterZip, setClearAfterZip] = useState<boolean>(() =>
    readBoolStorage(CLEAR_AFTER_ZIP_KEY, false)
  );
  const [autoRemoveOnDragOut, setAutoRemoveOnDragOut] = useState<boolean>(() =>
    readBoolStorage(AUTO_REMOVE_DRAG_KEY, false)
  );
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showImageTools, setShowImageTools] = useState(false);
  const [imageFormat, setImageFormat] = useState<ImageOutputFormat>('jpeg');
  const [imagePreset, setImagePreset] = useState<ImageCompressionPreset>('balanced');
  const [quickLookItem, setQuickLookItem] = useState<ShelfItem | null>(null);
  const [renameTargets, setRenameTargets] = useState<ShelfItem[] | null>(null);
  const [renameProgress, setRenameProgress] = useState(0);
  const isRenamingCopy = renameProgress > 0;
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const imageToolsRef = useRef<HTMLDivElement>(null);
  const { listRef, startReorder, cancelReorder, reordering } = useRowReorder(dispatch);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isOutboundDragRef = useRef(false);
  const outboundTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPastingRef = useRef(false);
  const dragDepthRef = useRef(0);
  const lastPersistedJsonRef = useRef<string | null>(null);

  // Unmount the heavy sheet DOM (images, SVGs, layout tree) 320ms after collapsing into the background,
  // and wake cleanly off-screen before triggering the slide-in transition.
  useEffect(() => {
    if (shelfState.isExpanded) {
      setKeepMountedDuringCollapse(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setSlideOpen(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }

    setSlideOpen(false);
    const timer = setTimeout(() => {
      setKeepMountedDuringCollapse(false);
    }, COLLAPSE_UNMOUNT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [shelfState.isExpanded]);

  const isSheetMounted = shelfState.isExpanded || keepMountedDuringCollapse;
  const isTransitioning = shelfState.isExpanded !== slideOpen;

  const targetItemsForAction = useMemo(() => {
    if (selectedIds.size > 0) {
      return items.filter((i) => selectedIds.has(i.id));
    }
    return items;
  }, [items, selectedIds]);

  const totalTargetSize = useMemo(
    () => targetItemsForAction.reduce((acc, cur) => acc + cur.size, 0),
    [targetItemsForAction]
  );

  const allTargetsAreImages = useMemo(
    () =>
      targetItemsForAction.length > 0 &&
      targetItemsForAction.every(isProcessableImage),
    [targetItemsForAction]
  );

  useEffect(() => {
    if (!allTargetsAreImages && showImageTools) {
      setShowImageTools(false);
    }
  }, [allTargetsAreImages, showImageTools]);

  useEffect(() => {
    if (quickLookItem && !items.some((i) => i.id === quickLookItem.id)) {
      setQuickLookItem(null);
    }
  }, [items, quickLookItem]);

  // Suspend automatic collapse only while a sheet or a pointer gesture needs it.
  const holdingOpen = Boolean(renameTargets || quickLookItem || showMoreMenu || showImageTools || reordering);
  useEffect(() => {
    window.dropShelf?.setInteractionActive(holdingOpen);
    return () => { if (holdingOpen) window.dropShelf?.setInteractionActive(false); };
  }, [holdingOpen]);

  const current = {
    items, selectedIds, anchor, targetItemsForAction, lastRemoval: history[0],
    isPinned: shelfState.isPinned, showMoreMenu, showImageTools, quickLookItem,
    renameTargets, isRenamingCopy, reordering, autoRemoveOnDragOut,
  };
  const latestRef = useRef(current);
  latestRef.current = current;

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleToggleClearAfterZip = () => {
    setClearAfterZip((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(CLEAR_AFTER_ZIP_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleToggleAutoRemoveOnDrag = () => {
    setAutoRemoveOnDragOut((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTO_REMOVE_DRAG_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleToggleShakeToWake = () => {
    if (!window.dropShelf) return;
    void window.dropShelf
      .setShakeToWake(!shelfState.shakeToWake)
      .then(setShelfState);
  };

  const showToast = useCallback((
    text: string, isWarning = false, options: Pick<ToastMessage, 'undo' | 'capture'> = {}
  ) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ text, isWarning, ...options });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, options.undo ? 4800 : 2400);
  }, []);

  const updatePreference = async (key: ShelfPreference, enabled: boolean) => {
    try {
      const result = await window.dropShelf.setPreference(key, enabled);
      if (!result.ok) showToast(result.error || '设置失败', true);
    } catch {
      showToast('无法保存设置', true);
    }
  };

  const removeRows = useCallback((ids: Set<string>, message?: string) => {
    if (!ids.size) return;
    dispatch({ type: 'remove', ids });
    showToast(message || `已移出 ${ids.size} 项`, false, { undo: true });
  }, [showToast]);

  const undoRemoval = useCallback(async () => {
    const removal = latestRef.current.lastRemoval;
    if (!removal || undoPending.current) return;
    undoPending.current = true;
    try {
      const inspected = await window.dropShelf.inspectFiles(removal.rows.map((i) => i.path));
      if (latestRef.current.lastRemoval !== removal) return;
      dispatch({ type: 'undo', removal, inspected });
      const missing = removal.rows.length - inspected.length;
      showToast(missing
        ? `已恢复 ${inspected.length} 项，跳过 ${missing} 个失效项目`
        : `已恢复 ${inspected.length} 项`, missing > 0);
    } catch {
      showToast('恢复失败，请重试', true, { undo: true });
    } finally {
      undoPending.current = false;
    }
  }, [showToast]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (outboundTimerRef.current) clearTimeout(outboundTimerRef.current);
    };
  }, []);

  const clearOutboundDragLock = useCallback(() => {
    isOutboundDragRef.current = false;
    if (outboundTimerRef.current) {
      clearTimeout(outboundTimerRef.current);
      outboundTimerRef.current = null;
    }
  }, []);

  const resetIncomingDragState = useCallback(() => {
    dragDepthRef.current = 0;
    setIsDragOver(false);
  }, []);

  const mergeIncomingItems = useCallback(
    (
      incoming: ShelfItem[],
      options?: { customToast?: string; notifyDuplicate?: boolean; capture?: boolean }
    ): number => {
      if (incoming.length === 0) return 0;
      const existingIds = new Set(latestRef.current.items.map((i) => i.id));
      const newUnique: ShelfItem[] = [];
      for (const item of incoming) {
        if (!existingIds.has(item.id)) {
          existingIds.add(item.id);
          newUnique.push(item);
        }
      }

      if (newUnique.length > 0) {
        dispatch({ type: 'add', items: newUnique, time: Date.now() });
        showToast(options?.customToast || `已暂存 ${newUnique.length} 个项目`, false, { capture: options?.capture });
        return newUnique.length;
      }

      if (options?.notifyDuplicate) {
        showToast('该项目已在暂存架中', false, { capture: options.capture });
      }
      return 0;
    },
    [showToast]
  );

  const handlePasteFromMain = useCallback(async (capture = false) => {
    if (!window.dropShelf || isPastingRef.current) return;
    isPastingRef.current = true;
    try {
      const res = await window.dropShelf.pasteClipboard();
      if (!res.ok || res.items.length === 0) {
        showToast(res.error || '剪贴板中暂无可暂存内容', true, { capture });
        return;
      }
      const label =
        res.kind === 'image'
          ? '已暂存剪贴板截图'
          : res.kind === 'text'
            ? '已暂存剪贴板文本'
            : `已从剪贴板暂存 ${res.items.length} 个项目`;

      mergeIncomingItems(res.items, {
        customToast: label,
        capture,
        notifyDuplicate: true,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取剪贴板失败', true, { capture });
    } finally {
      isPastingRef.current = false;
    }
  }, [mergeIncomingItems, showToast]);

  const handleTriggerPasteClick = useCallback(() => {
    if (window.dropShelf?.triggerPaste) {
      window.dropShelf.triggerPaste();
    } else {
      void handlePasteFromMain();
    }
  }, [handlePasteFromMain]);

  const handleCopyPaths = useCallback(
    async (paths: string[]) => {
      if (!window.dropShelf || paths.length === 0) return;
      try {
        const res = await window.dropShelf.copyFiles(paths);
        if (res.ok && res.count > 0) {
          showToast(
            res.count === 1
              ? '已复制到剪贴板，可直接粘贴发送'
              : `已复制 ${res.count} 个项目到剪贴板`
          );
        } else if (res.error) {
          showToast(res.error, true);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '复制失败', true);
      }
    },
    [showToast]
  );

  const handleCopySingle = useCallback(
    (filePath: string) => {
      void handleCopyPaths([filePath]);
    },
    [handleCopyPaths]
  );

  // Sync window state, cursor-leave events, missing-file notifications, drag-out completion, and rehydrate staged items
  useEffect(() => {
    if (!window.dropShelf) return;

    window.dropShelf.getState().then(setShelfState);

    const unsubState = window.dropShelf.onStateChanged((next) => {
      setShelfState(next);
      if (!next.isExpanded) {
        resetIncomingDragState();
        setShowMoreMenu(false);
        setShowImageTools(false);
        setQuickLookItem(null);
        setRenameTargets(null);
        cancelReorder();
      }
    });

    const unsubCursorLeft = window.dropShelf.onCursorLeftWindow(() => {
      resetIncomingDragState();
      clearOutboundDragLock();
    });

    const unsubCapture = window.dropShelf.onCaptureClipboard(() => {
      void handlePasteFromMain(true);
    });

    const unsubMissing = window.dropShelf.onFilesMissing((missingPaths) => {
      if (!missingPaths?.length) return;
      const missing = new Set(missingPaths.map(pathKey));
      const ids = new Set(latestRef.current.items.filter((i) => missing.has(pathKey(i.path))).map((i) => i.id));
      dispatch({ type: 'remove', ids, missing: true });
      showToast('原文件已被移动或删除，已从暂存架移除', true);
    });

    const unsubDragOutDone = window.dropShelf.onDragOutCompleted((draggedPaths) => {
      clearOutboundDragLock();
      if (!latestRef.current.autoRemoveOnDragOut || !draggedPaths?.length) return;
      const paths = new Set(draggedPaths.map(pathKey));
      const ids = new Set(latestRef.current.items.filter((i) => paths.has(pathKey(i.path))).map((i) => i.id));
      removeRows(ids, `已拖出并移出 ${ids.size} 项`);
    });

    // Restore the old path-only format too. Missing timestamps preserve the stored order.
    let cancelled = false;
    (async () => {
      try {
        const raw = localStorage.getItem(STAGED_STORAGE_KEY);
        if (!raw) return;
        const savedPaths = JSON.parse(raw);
        if (!Array.isArray(savedPaths) || !savedPaths.length) return;
        const restored = await window.dropShelf.inspectFiles(savedPaths);
        if (cancelled) return;
        let times: Record<string, number> = {};
        try {
          times = JSON.parse(localStorage.getItem(ADDED_AT_KEY) || '{}') ?? {};
        } catch {
          // The path list is usable even if optional sort metadata is corrupt.
        }
        dispatch({
          type: 'hydrate',
          items: restored.map((item, i) => ({
            ...item, addedAt: Number.isFinite(times[item.id]) ? times[item.id] : -i,
          })),
        });
      } catch {
        // Ignore corrupt localStorage entries
      } finally {
        if (!cancelled) setHasHydratedItems(true);
      }
    })();

    const handleWindowBlurOrDragEnd = (event: Event) => {
      resetIncomingDragState();
      clearOutboundDragLock();
      if (event.type === 'blur') {
        setShowMoreMenu(false);
        setShowImageTools(false);
      }
    };

    window.addEventListener('dragend', handleWindowBlurOrDragEnd);
    window.addEventListener('blur', handleWindowBlurOrDragEnd);

    return () => {
      cancelled = true;
      unsubCapture();
      unsubState();
      unsubCursorLeft();
      unsubMissing();
      unsubDragOutDone();
      window.removeEventListener('dragend', handleWindowBlurOrDragEnd);
      window.removeEventListener('blur', handleWindowBlurOrDragEnd);
    };
  }, [cancelReorder, clearOutboundDragLock, handlePasteFromMain, removeRows, resetIncomingDragState, showToast]);

  // Persist staged item paths only when serialized list actually changes
  useEffect(() => {
    if (!hasHydratedItems) return;
    try {
      const serialized = JSON.stringify(items.map((i) => i.path));
      if (serialized !== lastPersistedJsonRef.current) {
        localStorage.setItem(STAGED_STORAGE_KEY, serialized);
        localStorage.setItem(ADDED_AT_KEY, JSON.stringify(Object.fromEntries(
          items.map((i) => [i.id, i.addedAt])
        )));
        lastPersistedJsonRef.current = serialized;
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [items, hasHydratedItems]);

  // Close popover menus when clicking outside
  useEffect(() => {
    if (!showMoreMenu && !showImageTools) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showMoreMenu && menuRef.current && !menuRef.current.contains(target)) {
        setShowMoreMenu(false);
      }
      if (
        showImageTools &&
        imageToolsRef.current &&
        !imageToolsRef.current.contains(target)
      ) {
        setShowImageTools(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [showMoreMenu, showImageTools]);

  // Native DOM paste listener (0ms C++ fast-path for Explorer/Finder copied files, main fallback for images/text)
  useEffect(() => {
    if (!window.dropShelf) return;

    const handleWindowPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      ) {
        return;
      }

      e.preventDefault();
      if (isPastingRef.current) return;

      const fileList = Array.from(e.clipboardData?.files || []);
      const nativePaths = fileList
        .map((f) => window.dropShelf.getPathForFile(f))
        .filter(Boolean);

      if (nativePaths.length > 0) {
        isPastingRef.current = true;
        try {
          const inspected = await window.dropShelf.inspectFiles(nativePaths);
          mergeIncomingItems(inspected, {
            customToast: `已从剪贴板暂存 ${inspected.length} 个项目`,
            notifyDuplicate: true,
          });
        } finally {
          isPastingRef.current = false;
        }
        return;
      }

      void handlePasteFromMain();
    };

    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [handlePasteFromMain, mergeIncomingItems]);

  // Stable global keyboard listener: Cmd/Ctrl+A (Select All), Cmd/Ctrl+C (Copy Files), Delete/Backspace (Remove), Escape (Dismiss/Collapse)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        Boolean(target?.isContentEditable);
      const current = latestRef.current;

      if (e.key === 'Escape') {
        resetIncomingDragState();
        clearOutboundDragLock();
        if (cancelReorder()) {
          e.preventDefault();
        } else if (current.renameTargets) {
          e.preventDefault();
          if (!current.isRenamingCopy) setRenameTargets(null);
        } else if (current.quickLookItem) {
          e.preventDefault();
          setQuickLookItem(null);
        } else if (current.showImageTools) {
          setShowImageTools(false);
        } else if (current.showMoreMenu) {
          setShowMoreMenu(false);
        } else if (current.selectedIds.size > 0) {
          dispatch({ type: 'select', ids: new Set() });
        } else if (!current.isPinned && window.dropShelf) {
          window.dropShelf.setExpanded(false);
        }
        return;
      }

      if (isInputFocused || current.renameTargets || current.reordering || e.isComposing) return;

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (!e.repeat) void undoRemoval();
        return;
      }

      // Space: macOS Quick Look toggle on selected item
      if (
        (e.code === 'Space' || e.key === ' ') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        if (current.quickLookItem) {
          e.preventDefault();
          setQuickLookItem(null);
          return;
        }
        if (current.selectedIds.size > 0 && current.items.length > 0) {
          const anchor = current.anchor && current.selectedIds.has(current.anchor)
            ? current.items.find((i) => i.id === current.anchor)
            : null;
          const targetItem =
            anchor ||
            current.items.find((i) => current.selectedIds.has(i.id)) ||
            null;
          if (targetItem) {
            e.preventDefault();
            setShowMoreMenu(false);
            setShowImageTools(false);
            setQuickLookItem(targetItem);
            return;
          }
        }
      }

      // ArrowUp / ArrowDown: step through items (and live-switch Quick Look when open)
      if (
        (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        current.items.length > 0 &&
        (current.quickLookItem || current.selectedIds.size > 0)
      ) {
        e.preventDefault();
        const activeId =
          current.quickLookItem?.id ||
          (current.anchor && current.selectedIds.has(current.anchor)
            ? current.anchor
            : current.items.find((i) => current.selectedIds.has(i.id))?.id) ||
          current.items[0].id;

        const curIdx = current.items.findIndex((i) => i.id === activeId);
        const nextIdx =
          curIdx === -1
            ? 0
            : e.key === 'ArrowUp'
              ? Math.max(0, curIdx - 1)
              : Math.min(current.items.length - 1, curIdx + 1);
        const nextItem = current.items[nextIdx];
        if (nextItem) {
          dispatch({ type: 'select', ids: new Set([nextItem.id]), anchor: nextItem.id });
          if (current.quickLookItem) {
            setQuickLookItem(nextItem);
          }
        }
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'a'
      ) {
        if (!current.quickLookItem && current.items.length > 0) {
          e.preventDefault();
          dispatch({ type: 'select', ids: new Set(current.items.map((i) => i.id)) });
        }
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'c'
      ) {
        const hasTextSelection = Boolean(window.getSelection()?.toString());
        if (!hasTextSelection && current.targetItemsForAction.length > 0) {
          e.preventDefault();
          void handleCopyPaths(current.targetItemsForAction.map((i) => i.path));
        }
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && current.selectedIds.size > 0) {
        e.preventDefault();
        removeRows(current.selectedIds);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cancelReorder, clearOutboundDragLock, handleCopyPaths, removeRows, resetIncomingDragState, undoRemoval]);

  const handleDragEnter = (e: React.DragEvent) => {
    if (isOutboundDragRef.current || !hasFilesPayload(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (isOutboundDragRef.current || !hasFilesPayload(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (isOutboundDragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    if (dragDepthRef.current > 0) {
      dragDepthRef.current -= 1;
    }
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resetIncomingDragState();

    if (isOutboundDragRef.current) {
      clearOutboundDragLock();
      return;
    }

    const fileList = Array.from(e.dataTransfer.files || []);
    if (fileList.length === 0) return;

    const rawPaths = fileList
      .map((f) => window.dropShelf.getPathForFile(f))
      .filter(Boolean);

    if (rawPaths.length === 0) return;

    const inspected = await window.dropShelf.inspectFiles(rawPaths);
    mergeIncomingItems(inspected);
  };

  const handlePickFiles = useCallback(async () => {
    const picked = await window.dropShelf.pickFiles();
    mergeIncomingItems(picked);
  }, [mergeIncomingItems]);

  const handlePickFolders = useCallback(async () => {
    const picked = await window.dropShelf.pickFolders();
    mergeIncomingItems(picked);
  }, [mergeIncomingItems]);

  const toggleSelect = useCallback((id: string, shift = false) => {
    dispatch({ type: 'toggle', id, shift });
  }, []);

  const toggleSelectAll = () => {
    dispatch({ type: 'select', ids: selectedIds.size === items.length
      ? new Set() : new Set(items.map((i) => i.id)) });
  };

  const removeItem = useCallback((id: string) => removeRows(new Set([id])), [removeRows]);

  const clearAll = () => {
    removeRows(new Set(items.map((i) => i.id)), '已清空暂存架');
    setShowMoreMenu(false);
  };

  const nudgeRow = useCallback((id: string, direction: number) => {
    const rows = latestRef.current.items;
    const index = rows.findIndex((i) => i.id === id);
    const neighbor = rows[index + direction];
    if (neighbor) dispatch({ type: 'move', id, target: neighbor.id, after: direction > 0 });
  }, []);

  const handleNativeDragOut = useCallback(
    (e: React.DragEvent, clickedItem?: ShelfItem) => {
      e.preventDefault();
      const { items: curItems, selectedIds: curSelected, targetItemsForAction: curTargets } =
        latestRef.current;

      let pathsToDrag: string[] = [];
      if (clickedItem) {
        if (curSelected.has(clickedItem.id) && curSelected.size > 1) {
          pathsToDrag = curItems
            .filter((i) => curSelected.has(i.id))
            .map((i) => i.path);
        } else {
          pathsToDrag = [clickedItem.path];
        }
      } else {
        pathsToDrag = curTargets.map((i) => i.path);
      }

      if (pathsToDrag.length > 0) {
        isOutboundDragRef.current = true;
        resetIncomingDragState();
        if (outboundTimerRef.current) clearTimeout(outboundTimerRef.current);
        outboundTimerRef.current = setTimeout(() => {
          isOutboundDragRef.current = false;
        }, 4000);

        window.dropShelf.startDrag(pathsToDrag);
      }
    },
    [resetIncomingDragState]
  );

  const handlePackZip = async () => {
    if (targetItemsForAction.length === 0 || isPacking || isProcessingImages) return;
    setIsPacking(true);
    setShowMoreMenu(false);
    setShowImageTools(false);
    try {
      const sourcePaths = targetItemsForAction.map((i) => i.path);
      const sourceIds = new Set(targetItemsForAction.map((i) => i.id));
      const zipItem = await window.dropShelf.packZip(
        sourcePaths,
        customZipName.trim() || undefined
      );

      dispatch({
        type: 'add', items: [zipItem], select: true, time: Date.now(),
        replace: clearAfterZip ? sourceIds : undefined,
      });
      setCustomZipName('');
      showToast(`已归档为 ${zipItem.name}`, false, { undo: clearAfterZip });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '归档失败';
      showToast(msg, true);
    } finally {
      setIsPacking(false);
    }
  };

  const handleConvertImages = async () => {
    if (!allTargetsAreImages || isProcessingImages || isPacking) return;
    const targets = targetItemsForAction;
    if (targets.length === 0) return;

    setIsProcessingImages(true);
    setShowImageTools(false);
    setShowMoreMenu(false);

    const presetMeta = IMAGE_PRESET_CONFIG[imagePreset];
    const formatLabel = OUTPUT_LABEL_BY_FORMAT[imageFormat];
    const createdItems: ShelfItem[] = [];
    let totalInputBytes = 0;
    let totalOutputBytes = 0;
    let failedCount = 0;
    let lastError = '';

    try {
      for (let idx = 0; idx < targets.length; idx++) {
        const source = targets[idx];
        setProcessingLabel(
          targets.length > 1
            ? `正在转换 ${idx + 1}/${targets.length}…`
            : '正在转换图片…'
        );

        try {
          const bufRes = await window.dropShelf.readImageBuffer(source.path);
          if (!bufRes.ok || !bufRes.bytes || !bufRes.mimeType) {
            failedCount++;
            lastError = bufRes.error || '读取图片失败';
            continue;
          }

          const outBytes = await convertImageBytes(
            bufRes.bytes,
            bufRes.mimeType,
            imageFormat,
            imagePreset
          );

          const savedItem = await window.dropShelf.saveConvertedImage({
            sourcePath: source.path,
            format: imageFormat,
            bytes: outBytes,
            suffix: presetMeta.suffix,
          });

          createdItems.push(savedItem);
          totalInputBytes += source.size;
          totalOutputBytes += savedItem.size;
        } catch (err) {
          failedCount++;
          lastError = err instanceof Error ? err.message : '图片转换失败';
        }
      }

      if (createdItems.length > 0) {
        dispatch({ type: 'add', items: createdItems, select: true, time: Date.now() });

        if (totalInputBytes > 0 && totalOutputBytes < totalInputBytes) {
          const savedPct = Math.max(
            1,
            Math.round(((totalInputBytes - totalOutputBytes) / totalInputBytes) * 100)
          );
          showToast(
            `已转为 ${formatLabel}（${formatBytes(totalInputBytes)} → ${formatBytes(totalOutputBytes)}，瘦身 ${savedPct}%）`
          );
        } else {
          showToast(
            createdItems.length === 1
              ? `已转换为 ${createdItems[0].name}`
              : `已转换 ${createdItems.length} 张图片为 ${formatLabel}`
          );
        }
      } else {
        showToast(lastError || '图片转换失败', true);
      }

      if (createdItems.length > 0 && failedCount > 0) {
        showToast(`已转换 ${createdItems.length} 张，${failedCount} 张失败`, true);
      }
    } finally {
      setIsProcessingImages(false);
      setProcessingLabel('');
    }
  };

  const handleMergePdf = async () => {
    if (!allTargetsAreImages || isProcessingImages || isPacking) return;
    const targets = targetItemsForAction;
    if (targets.length === 0) return;

    setIsProcessingImages(true);
    setProcessingLabel('正在合并 PDF…');
    setShowImageTools(false);
    setShowMoreMenu(false);

    try {
      const pdfItem = await window.dropShelf.mergeImagesToPdf(
        targets.map((i) => i.path)
      );
      dispatch({ type: 'add', items: [pdfItem], select: true, time: Date.now() });
      showToast(`已生成 ${pdfItem.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '合并 PDF 失败';
      showToast(msg, true);
    } finally {
      setIsProcessingImages(false);
      setProcessingLabel('');
    }
  };

  const handleReveal = useCallback(
    async (filePath: string) => {
      const res = await window.dropShelf.revealInFolder(filePath);
      if (!res.ok && res.error && !res.missing) {
        showToast(res.error, true);
      }
    },
    [showToast]
  );

  const handleOpen = useCallback(
    async (filePath: string) => {
      const res = await window.dropShelf.openFile(filePath);
      if (!res.ok && res.error && !res.missing) {
        showToast(`无法打开：${res.error}`, true);
      }
    },
    [showToast]
  );

  const handleSaveAs = useCallback(
    async (item: ShelfItem) => {
      const res = await window.dropShelf.saveAs(item.path, item.name);
      if (res.ok) {
        showToast('已存储到文件夹');
      } else if (res.error && !res.missing) {
        showToast(res.error, true);
      }
    },
    [showToast]
  );

  const openRenameCopySheet = useCallback((targets: ShelfItem[]) => {
    if (!targets.length || targets.some((i) => i.isDirectory) || latestRef.current.isRenamingCopy) return;
    setShowMoreMenu(false);
    setShowImageTools(false);
    setQuickLookItem(null);
    setRenameTargets(targets);
  }, []);

  const handleSubmitRenameCopy = async (names: string[]) => {
    if (!renameTargets || isRenamingCopy) return;
    const created: ShelfItem[] = [];
    let lastError = '';
    let nextProgressUpdate = 0;
    try {
      // Bound disk and thumbnail work to one copy at a time; keep original numbering on failure.
      for (const [index, source] of renameTargets.entries()) {
        const now = performance.now();
        if (now >= nextProgressUpdate || index === renameTargets.length - 1) {
          setRenameProgress(index + 1);
          nextProgressUpdate = now + 100;
        }
        try {
          created.push(await window.dropShelf.createRenamedCopy(source.path, names[index]));
        } catch (err) {
          lastError = err instanceof Error ? err.message.replace(/^.*?Error: /, '') : '生成副本失败';
        }
      }
      if (!created.length) {
        showToast(lastError || '生成副本失败', true);
        return;
      }
      dispatch({ type: 'add', items: created, select: true, time: Date.now() });
      setRenameTargets(null);
      const failed = renameTargets.length - created.length;
      if (failed) showToast(`已生成 ${created.length} 个副本，${failed} 项失败`, true);
      else showToast(created.length === 1 ? `已生成副本 ${created[0].name}` : `已生成 ${created.length} 个副本`);
    } finally {
      setRenameProgress(0);
    }
  };

  const handleItemContextMenu = useCallback(
    async (item: ShelfItem) => {
      if (!window.dropShelf) return;
      const cur = latestRef.current;
      let activeSelectionIds = cur.selectedIds;

      if (!activeSelectionIds.has(item.id)) {
        activeSelectionIds = new Set([item.id]);
        dispatch({ type: 'select', ids: activeSelectionIds, anchor: item.id });
      }

      setShowMoreMenu(false);
      setShowImageTools(false);

      const targets = cur.items.filter((i) => activeSelectionIds.has(i.id));
      const action = await window.dropShelf.showItemContextMenu({
        id: item.id,
        path: item.path,
        name: item.name,
        isDirectory: item.isDirectory,
        isTempArtifact: Boolean(item.isZipResult || item.tempKind),
        selectedCount: targets.length,
        canBatchRename: targets.every((i) => !i.isDirectory),
      });

      if (!action) return;

      if (action === 'quick-look') {
        setQuickLookItem(item);
      } else if (action === 'open') {
        void handleOpen(item.path);
      } else if (action === 'reveal') {
        void handleReveal(item.path);
      } else if (action === 'rename-copy') {
        openRenameCopySheet([item]);
      } else if (action === 'batch-rename') {
        openRenameCopySheet(targets);
      } else if (action === 'save-as') {
        void handleSaveAs(item);
      } else if (action === 'copy') {
        void handleCopyPaths(targets.map((i) => i.path));
      } else if (action === 'remove') {
        removeRows(activeSelectionIds);
      }
    },
    [
      handleCopyPaths,
      handleOpen,
      handleReveal,
      handleSaveAs,
      openRenameCopySheet,
      removeRows,
    ]
  );

  const isRight = shelfState.dockSide === 'right';
  const animateCardEntrance = items.length <= 24;

  const headerBtnBase = isDark
    ? 'text-[#98989D] hover:text-white hover:bg-white/10'
    : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.06]';

  const dividerColor = isDark ? 'border-white/[0.08]' : 'border-black/[0.06]';

  return (
    <div
      className={`relative w-full h-full flex items-center ${
        isRight ? 'justify-end' : 'justify-start'
      }`}
    >
      {/* iPadOS Slide-Over style minimal frosted edge handle when collapsed */}
      <div
        className={`absolute top-1/2 -translate-y-1/2 z-20 transition-[transform,opacity] duration-300 apple-spring ${
          isRight ? 'right-1' : 'left-1'
        } ${
          (shelfState.isExpanded || !shelfState.showEdgeHandle)
            ? 'opacity-0 scale-95 pointer-events-none'
            : 'opacity-100 scale-100'
        }`}
      >
        <div
          className={`flex flex-col items-center justify-center w-[6px] h-28 rounded-full transition-colors ${
            isDark
              ? 'bg-white/40 shadow-[0_2px_10px_rgba(0,0,0,0.45),0_0_0_0.5px_rgba(0,0,0,0.5)]'
              : 'bg-black/30 shadow-[0_2px_10px_rgba(0,0,0,0.18),0_0_0_0.5px_rgba(255,255,255,0.7)]'
          }`}
        >
          {items.length > 0 && (
            <span className="w-4 h-4 -mx-1 rounded-full bg-[#007AFF] text-white text-[10px] font-semibold flex items-center justify-center shadow-sm tabular-nums">
              {items.length}
            </span>
          )}
        </div>
      </div>

      {!shelfState.isExpanded && toast?.capture && (
        <div className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${isRight ? 'right-6' : 'left-6'}`}>
          <div role="status" className="apple-item-enter flex items-center gap-1.5 max-w-[284px] rounded-full bg-[#1D1D1F]/[0.94] px-3 py-1.5 text-white text-[11.5px] shadow-md">
            {toast.isWarning ? <AlertCircle className="h-3.5 w-3.5 text-[#FF9500] shrink-0" /> : <Check className="h-3.5 w-3.5 text-[#34C759] shrink-0" />}
            <span className="truncate">{toast.text}</span>
          </div>
        </div>
      )}

      {/* Main Apple Floating Sheet (completely unmounted from DOM while collapsed in background) */}
      {isSheetMounted && (
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`relative w-[332px] h-[516px] flex flex-col rounded-[22px] overflow-hidden transition-[transform,opacity] duration-300 apple-spring ${
            isTransitioning ? 'will-change-transform' : ''
          } ${
            isDark
              ? 'apple-glass-dark text-[#F5F5F7]'
              : 'apple-glass-light text-[#1D1D1F]'
          } ${isRight ? 'mr-3.5' : 'ml-3.5'} ${
            isDragOver && slideOpen
              ? 'scale-[1.012] ring-2 ring-[#007AFF]/70'
              : 'scale-100'
          } ${
            slideOpen
              ? 'translate-x-0 opacity-100'
              : isRight
                ? 'translate-x-[360px] opacity-0 pointer-events-none'
                : '-translate-x-[360px] opacity-0 pointer-events-none'
          }`}
        >
          {/* Dynamic-Island style subtle top capsule toast */}
          <div
            className={`pointer-events-none absolute top-3 inset-x-0 z-50 flex justify-center transition-[transform,opacity] duration-250 apple-spring ${
              toast
                ? 'opacity-100 translate-y-0 scale-100'
                : 'opacity-0 -translate-y-2 scale-95'
            }`}
          >
            <div role="status" className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1D1D1F]/[0.94] text-white text-[11.5px] font-medium shadow-[0_6px_20px_rgba(0,0,0,0.25)] max-w-[300px]">
              {toast?.isWarning ? (
                <span className="w-3.5 h-3.5 rounded-full bg-[#FF9500] text-white flex items-center justify-center shrink-0">
                  <AlertCircle className="w-2.5 h-2.5 stroke-[2.8]" />
                </span>
              ) : (
                <span className="w-3.5 h-3.5 rounded-full bg-[#34C759] text-white flex items-center justify-center shrink-0">
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
              )}
              <span className="truncate">{toast?.text}</span>
              {toast?.undo && history.length > 0 && (
                <button
                  type="button" onClick={undoRemoval}
                  className="pointer-events-auto shrink-0 pl-2 border-l border-white/25 text-[#78BEFF] font-semibold hover:text-white"
                >撤销</button>
              )}
            </div>
          </div>

          {/* macOS Quick Look Preview Overlay (Space) */}
          {quickLookItem && (
            <QuickLookModal
              item={quickLookItem}
              isDark={isDark}
              onClose={() => setQuickLookItem(null)}
              onOpenExternal={handleOpen}
            />
          )}

          {/* Rename Copy Sheet (creates clean-named staging copy without touching original file) */}
          {renameTargets && (
            <RenameSheet
              items={renameTargets}
              isDark={isDark}
              progress={renameProgress}
              onClose={() => setRenameTargets(null)}
              onSubmit={handleSubmitRenameCopy}
            />
          )}

          {/* Gentle Apple AirDrop-style Drop Overlay */}
          {isDragOver && (
            <div
              className={`pointer-events-none absolute inset-2.5 z-40 rounded-[15px] flex flex-col items-center justify-center gap-2 ${
                isDark
                  ? 'bg-[#1C1C1E]/92 ring-1 ring-inset ring-[#0A84FF]/60'
                  : 'bg-white/92 ring-1 ring-inset ring-[#007AFF]/45'
              }`}
            >
              <div className="w-11 h-11 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center">
                <Plus className="w-5 h-5 stroke-[2.2]" />
              </div>
              <p className="text-[13px] font-semibold tracking-[-0.01em] text-[#007AFF]">
                松手放入暂存架
              </p>
            </div>
          )}

          {/* Minimalist macOS Top Bar */}
          <header
            className={`flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b ${dividerColor}`}
          >
            <div className="flex items-center gap-2">
              <span className="text-[13.5px] font-semibold tracking-[-0.015em]">
                暂存架
              </span>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  title="点击全选或取消选择 (Ctrl+A)"
                  className={`text-[11px] px-1.5 py-0.5 rounded-full tabular-nums transition-colors ${
                    selectedIds.size > 0
                      ? 'bg-[#007AFF] text-white font-medium'
                      : isDark
                        ? 'bg-white/10 text-[#98989D] hover:text-white'
                        : 'bg-black/[0.06] text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {selectedIds.size > 0
                    ? `已选 ${selectedIds.size}`
                    : items.length}
                </button>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              {!items.length && (
                <button
                  type="button" title="偏好设置" aria-expanded={showMoreMenu}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => setShowMoreMenu((v) => !v)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${headerBtnBase}`}
                ><Ellipsis className="w-4 h-4" /></button>
              )}
              <button
                type="button"
                title={isDark ? '切换为浅色磨砂玻璃' : '切换为深空灰毛玻璃'}
                onClick={toggleTheme}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${headerBtnBase}`}
              >
                {isDark ? (
                  <Sun className="w-3.5 h-3.5 stroke-[1.9]" />
                ) : (
                  <Moon className="w-3.5 h-3.5 stroke-[1.9]" />
                )}
              </button>

              <button
                type="button"
                title={isRight ? '移至屏幕左侧' : '移至屏幕右侧'}
                onClick={() =>
                  window.dropShelf.setDockSide(isRight ? 'left' : 'right')
                }
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${headerBtnBase}`}
              >
                {isRight ? (
                  <PanelLeft className="w-3.5 h-3.5 stroke-[1.9]" />
                ) : (
                  <PanelRight className="w-3.5 h-3.5 stroke-[1.9]" />
                )}
              </button>

              <button
                type="button"
                title={shelfState.isPinned ? '取消固定' : '固定展开'}
                onClick={() => window.dropShelf.setPinned(!shelfState.isPinned)}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                  shelfState.isPinned
                    ? 'bg-[#007AFF] text-white shadow-sm'
                    : headerBtnBase
                }`}
              >
                <Pin className="w-3.5 h-3.5 stroke-[2]" />
              </button>

              <button
                type="button"
                title={`收起 (${shelfState.hotkey})`}
                onClick={() => window.dropShelf.setExpanded(false)}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${headerBtnBase}`}
              >
                {isRight ? (
                  <ChevronRight className="w-4 h-4 stroke-[2]" />
                ) : (
                  <ChevronLeft className="w-4 h-4 stroke-[2]" />
                )}
              </button>
            </div>
          </header>

          {/* Main Content Canvas */}
          <main ref={listRef} className="flex-1 overflow-y-auto px-2.5 py-2 space-y-0.5">
            {items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6">
                <div
                  className={`w-16 h-16 rounded-[18px] flex items-center justify-center mb-4 border border-dashed transition-colors ${
                    isDark
                      ? 'border-white/18 bg-white/[0.03] text-[#98989D]'
                      : 'border-black/15 bg-black/[0.025] text-[#86868B]'
                  }`}
                >
                  <Plus className="w-6 h-6 stroke-[1.6]" />
                </div>

                <p
                  className={`text-[14px] font-semibold tracking-[-0.015em] ${
                    isDark ? 'text-[#F5F5F7]' : 'text-[#1D1D1F]'
                  }`}
                >
                  拖入文件至此处暂存
                </p>
                <p
                  className={`text-[12px] mt-1.5 leading-[1.55] ${
                    isDark ? 'text-[#98989D]' : 'text-[#86868B]'
                  }`}
                >
                  跨窗口收集零散文件与剪贴板截图，随时批量拖出，或一键归档为 ZIP。
                </p>

                <div className="mt-5 flex items-center justify-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handlePickFiles}
                    className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-[background-color,transform] active:scale-[0.97] ${
                      isDark
                        ? 'bg-white/10 hover:bg-white/15 text-white'
                        : 'bg-black/[0.06] hover:bg-black/[0.1] text-[#1D1D1F]'
                    }`}
                  >
                    选择文件…
                  </button>
                  <button
                    type="button"
                    onClick={handlePickFolders}
                    className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-[background-color,color,transform] active:scale-[0.97] ${
                      isDark
                        ? 'bg-white/[0.06] hover:bg-white/12 text-[#98989D] hover:text-white'
                        : 'bg-black/[0.04] hover:bg-black/[0.08] text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    选择文件夹…
                  </button>
                  <button
                    type="button"
                    title="粘贴剪贴板中的截图、文本或已复制文件 (Ctrl+V)"
                    onClick={handleTriggerPasteClick}
                    className={`px-3 py-1.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1 transition-[background-color,color,transform] active:scale-[0.97] ${
                      isDark
                        ? 'bg-white/[0.06] hover:bg-white/12 text-[#98989D] hover:text-white'
                        : 'bg-black/[0.04] hover:bg-black/[0.08] text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    <ClipboardPaste className="w-3 h-3 stroke-[2]" />
                    <span>粘贴</span>
                  </button>
                </div>

                {history.length > 0 && (
                  <button type="button" onClick={undoRemoval} className="mt-3 text-[12px] font-medium text-[#007AFF] hover:opacity-80">
                    撤销上次移出（{history[0].rows.length} 项）
                  </button>
                )}
                <span
                  className={`mt-6 text-[11px] ${
                    isDark ? 'text-[#636366]' : 'text-[#AEAEB2]'
                  }`}
                >
                  {shelfState.shakeToWake && !shelfState.sensorsPaused ? '晃动鼠标或 ' : ''}
                  {shelfState.hotkey} 呼出 · Ctrl+V 粘贴截图与文本
                </span>
              </div>
            ) : (
              items.map((item) => (
                <FileCard
                  key={item.id}
                  item={item}
                  selected={selectedIds.has(item.id)}
                  isDark={isDark}
                  animateEntrance={animateCardEntrance}
                  onToggleSelect={toggleSelect}
                  onRemove={removeItem}
                  onDragStartItem={handleNativeDragOut}
                  onReorder={items.length > 1 ? startReorder : undefined}
                  onNudge={nudgeRow}
                  onCopy={handleCopySingle}
                  onReveal={handleReveal}
                  onOpen={handleOpen}
                  onSaveAs={handleSaveAs}
                  onContextMenuItem={handleItemContextMenu}
                />
              ))
            )}
          </main>

          {showMoreMenu && (
            <div ref={menuRef} className={`absolute inset-x-3 z-30 ${items.length ? 'bottom-[54px]' : 'top-[50px]'}`}>
              <ShelfMenu
                isDark={isDark} shelf={shelfState} empty={!items.length}
                autoRemove={autoRemoveOnDragOut} clearAfterZip={clearAfterZip}
                onToggleAutoRemove={handleToggleAutoRemoveOnDrag}
                onToggleClearAfterZip={handleToggleClearAfterZip}
                onToggleShake={handleToggleShakeToWake}
                onPreference={updatePreference}
              >
                <label className="block text-[11px] font-medium">
                  归档名称
                  <input
                    type="text" value={customZipName} onChange={(e) => setCustomZipName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) handlePackZip(); }}
                    placeholder="自动命名 (DropShelf-时间.zip)"
                    className={`mt-1 w-full px-2.5 py-1.5 rounded-[9px] text-[12px] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/55 ${
                      isDark ? 'bg-black/35 text-white placeholder:text-[#636366]' : 'bg-black/[0.05] text-[#1D1D1F] placeholder:text-[#AEAEB2]'
                    }`}
                  />
                </label>
                {items.length > 1 && (
                  <div className="space-y-1.5 py-1">
                    <div className="text-[11px] font-medium">列表排序</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['name', 'size', 'recent'] as const).map((order, i) => (
                        <button
                          key={order} type="button"
                          onClick={() => {
                            dispatch({ type: 'sort', order });
                            setShowMoreMenu(false);
                            listRef.current?.scrollTo(0, 0);
                          }}
                          className={`text-[11.5px] h-7 rounded-[8px] font-medium transition-colors ${
                            isDark ? 'bg-white/[0.08] hover:bg-white/15' : 'bg-black/[0.045] hover:bg-black/10'
                          }`}
                        >{['名称 ↑', '大小 ↓', '最近添加'][i]}</button>
                      ))}
                    </div>
                    <p className={`text-[10.5px] ${isDark ? 'text-[#98989D]' : 'text-[#6E6E73]'}`}>
                      拖动行左侧手柄可调整顺序，合并 PDF 时按此排序
                    </p>
                  </div>
                )}
                {targetItemsForAction.length > 1 && targetItemsForAction.every((i) => !i.isDirectory) && (
                  <button
                    type="button" disabled={isRenamingCopy} onClick={() => openRenameCopySheet(targetItemsForAction)}
                    className="block text-[12px] text-[#007AFF] font-medium hover:opacity-80"
                  >批量重命名副本…（{targetItemsForAction.length} 项）</button>
                )}
                {history.length > 0 && (
                  <button
                    type="button" className="block text-[12px] text-[#007AFF] font-medium hover:opacity-80"
                    onClick={() => { setShowMoreMenu(false); void undoRemoval(); }}
                  >撤销上次移出（{history[0].rows.length} 项）</button>
                )}
                <div className={`pt-2 border-t ${dividerColor} flex items-center justify-between text-[12px] font-medium text-[#007AFF]`}>
                  <button type="button" onClick={() => { setShowMoreMenu(false); handleTriggerPasteClick(); }}>粘贴</button>
                  <button type="button" onClick={() => { setShowMoreMenu(false); void handlePickFiles(); }}>添加文件…</button>
                  <button type="button" onClick={() => { setShowMoreMenu(false); void handlePickFolders(); }}>添加文件夹…</button>
                  <button type="button" onClick={clearAll} className="text-[#FF3B30]">清空暂存架</button>
                </div>
              </ShelfMenu>
            </div>
          )}

          {/* Clean Apple Control-Bar Footer (only visible when items exist) */}
          {items.length > 0 && (
            <footer className={`relative px-3 py-2.5 border-t ${dividerColor}`}>
              {showImageTools && allTargetsAreImages && (
                <div
                  ref={imageToolsRef}
                  className={`apple-item-enter absolute bottom-[54px] right-3 left-3 z-30 p-3 rounded-[16px] shadow-[0_12px_32px_rgba(0,0,0,0.22)] border ${
                    isDark
                      ? 'bg-[#2C2C2E]/[0.98] border-white/12 text-[#F5F5F7]'
                      : 'bg-white/[0.98] border-black/[0.08] text-[#1D1D1F]'
                  } space-y-2.5`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold tracking-[-0.01em]">
                      图片轻加工
                    </span>
                    <span
                      className={`text-[11px] tabular-nums ${
                        isDark ? 'text-[#98989D]' : 'text-[#86868B]'
                      }`}
                    >
                      {targetItemsForAction.length} 张 · {formatBytes(totalTargetSize)}
                    </span>
                  </div>

                  {/* Format Segmented Control */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`text-[11px] font-medium ${
                          isDark ? 'text-[#98989D]' : 'text-[#86868B]'
                        }`}
                      >
                        输出格式
                      </span>
                    </div>
                    <div
                      className={`grid grid-cols-3 p-0.5 rounded-[9px] ${
                        isDark ? 'bg-black/35' : 'bg-black/[0.06]'
                      }`}
                    >
                      {(['jpeg', 'png', 'webp'] as ImageOutputFormat[]).map((fmt) => {
                        const active = imageFormat === fmt;
                        return (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => setImageFormat(fmt)}
                            className={`h-6 rounded-[7px] text-[11.5px] font-medium transition-colors ${
                              active
                                ? isDark
                                  ? 'bg-[#48484A] text-white shadow-sm'
                                  : 'bg-white text-[#1D1D1F] shadow-sm'
                                : isDark
                                  ? 'text-[#98989D] hover:text-white'
                                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                            }`}
                          >
                            {OUTPUT_LABEL_BY_FORMAT[fmt]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quality / Resize Preset Segmented Control */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`text-[11px] font-medium ${
                          isDark ? 'text-[#98989D]' : 'text-[#86868B]'
                        }`}
                      >
                        体积压缩
                      </span>
                      <span
                        className={`text-[10.5px] tabular-nums ${
                          isDark ? 'text-[#8E8E93]' : 'text-[#86868B]'
                        }`}
                      >
                        {imageFormat === 'png' && imagePreset === 'high'
                          ? '无损原尺寸 · 保留透明'
                          : IMAGE_PRESET_CONFIG[imagePreset].hint}
                      </span>
                    </div>
                    <div
                      className={`grid grid-cols-3 p-0.5 rounded-[9px] ${
                        isDark ? 'bg-black/35' : 'bg-black/[0.06]'
                      }`}
                    >
                      {(['high', 'balanced', 'compact'] as ImageCompressionPreset[]).map(
                        (preset) => {
                          const active = imagePreset === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setImagePreset(preset)}
                              className={`h-6 rounded-[7px] text-[11.5px] font-medium transition-colors ${
                                active
                                  ? isDark
                                    ? 'bg-[#48484A] text-white shadow-sm'
                                    : 'bg-white text-[#1D1D1F] shadow-sm'
                                  : isDark
                                    ? 'text-[#98989D] hover:text-white'
                                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                              }`}
                            >
                              {IMAGE_PRESET_CONFIG[preset].label}
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  {/* Primary Convert Action */}
                  <button
                    type="button"
                    disabled={isProcessingImages || isPacking}
                    onClick={handleConvertImages}
                    className="w-full h-8 px-3 rounded-full bg-[#007AFF] hover:bg-[#0071EB] active:scale-[0.985] disabled:opacity-50 text-white text-[12px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_1px_0_rgba(255,255,255,0.22)] flex items-center justify-center gap-1.5 transition-[background-color,transform,opacity] tabular-nums"
                  >
                    <span>
                      {imagePreset === 'high'
                        ? `转为 ${OUTPUT_LABEL_BY_FORMAT[imageFormat]} (${targetItemsForAction.length} 张)`
                        : `转为 ${OUTPUT_LABEL_BY_FORMAT[imageFormat]} 并压缩 (${targetItemsForAction.length} 张)`}
                    </span>
                  </button>

                  {/* Divider + Merge to PDF Action */}
                  <div className={`pt-2 border-t ${dividerColor}`}>
                    <button
                      type="button"
                      disabled={isProcessingImages || isPacking}
                      onClick={handleMergePdf}
                      className={`w-full h-8 px-3 rounded-full text-[12px] font-medium flex items-center justify-center gap-1.5 active:scale-[0.985] disabled:opacity-50 transition-[background-color,transform,opacity] tabular-nums ${
                        isDark
                          ? 'bg-white/10 hover:bg-white/15 text-[#F5F5F7]'
                          : 'bg-black/[0.06] hover:bg-black/[0.1] text-[#1D1D1F]'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5 stroke-[1.9] text-[#007AFF]" />
                      <span>
                        {targetItemsForAction.length === 1
                          ? '导出为 A4 PDF'
                          : `合并为单个 PDF (${targetItemsForAction.length} 页)`}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-1.5">
                {/* Tactile Draggable Stack Pill */}
                <div
                  draggable
                  onDragStart={(e) => handleNativeDragOut(e)}
                  title="按住直接将文件批量拖入聊天窗口或文件夹"
                  className={`h-8 px-3 rounded-full flex items-center gap-1 text-[12px] font-medium cursor-grab active:cursor-grabbing active:scale-[0.98] transition-[background-color,transform] shrink-0 ${
                    isDark
                      ? 'bg-white/10 hover:bg-white/15 text-[#F5F5F7]'
                      : 'bg-black/[0.06] hover:bg-black/[0.1] text-[#1D1D1F]'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.1]" />
                  <span>拖出</span>
                </div>

                {/* Signature Apple Blue Primary Capsule */}
                <button
                  type="button"
                  disabled={isPacking || isProcessingImages}
                  onClick={handlePackZip}
                  className="flex-1 min-w-0 h-8 px-3 rounded-full bg-[#007AFF] hover:bg-[#0071EB] active:scale-[0.985] disabled:opacity-50 text-white text-[12px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_1px_0_rgba(255,255,255,0.22)] flex items-center justify-center gap-1.5 transition-[background-color,transform,opacity] tabular-nums"
                >
                  {isPacking ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span className="truncate">正在归档…</span>
                    </>
                  ) : isProcessingImages ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span className="truncate">{processingLabel || '正在处理…'}</span>
                    </>
                  ) : (
                    <span className="truncate">
                      {allTargetsAreImages
                        ? `归档 ZIP (${targetItemsForAction.length}·${formatBytes(totalTargetSize)})`
                        : `归档为 ZIP (${targetItemsForAction.length} 项 · ${formatBytes(totalTargetSize)})`}
                    </span>
                  )}
                </button>

                {/* Contextual Image Light-Processing Button (only when all targets are images) */}
                {allTargetsAreImages && (
                  <button
                    type="button"
                    disabled={isProcessingImages || isPacking}
                    title="图片轻加工：格式互转、压缩瘦身、合并 PDF"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowImageTools((v) => !v);
                    }}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 disabled:opacity-50 ${
                      showImageTools
                        ? 'bg-[#007AFF]/15 text-[#007AFF]'
                        : isDark
                          ? 'bg-white/10 hover:bg-white/15 text-[#F5F5F7]'
                          : 'bg-black/[0.06] hover:bg-black/[0.1] text-[#1D1D1F]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 stroke-[2]" />
                  </button>
                )}

                {/* More Options Circle Button */}
                <button
                  type="button"
                  title="更多操作与偏好设置" aria-expanded={showMoreMenu}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    setShowImageTools(false);
                    setShowMoreMenu((v) => !v);
                  }}
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                    showMoreMenu
                      ? 'bg-[#007AFF]/15 text-[#007AFF]'
                      : isDark
                        ? 'bg-white/10 hover:bg-white/15 text-[#F5F5F7]'
                        : 'bg-black/[0.06] hover:bg-black/[0.1] text-[#1D1D1F]'
                  }`}
                >
                  <Ellipsis className="w-4 h-4" />
                </button>
              </div>
            </footer>
          )}
        </div>
      )}
    </div>
  );
};
