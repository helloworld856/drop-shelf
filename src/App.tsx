import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Loader2,
  Moon,
  PanelLeft,
  PanelRight,
  Pin,
  Plus,
  Sun,
} from 'lucide-react';
import type { ShelfItem, ShelfState } from './types/shelf';
import { FileCard } from './components/FileCard';
import { formatBytes } from './utils/format';

export const App: React.FC = () => {
  const [shelfState, setShelfState] = useState<ShelfState>({
    dockSide: 'right',
    isPinned: false,
    isExpanded: true,
    hotkey: 'Alt+S',
  });
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('dropshelf-theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return false; // Signature Apple Frosted Milk-Glass default
  });
  const [items, setItems] = useState<ShelfItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isDragOver, setIsDragOver] = useState(false);
  const [isPacking, setIsPacking] = useState(false);
  const [customZipName, setCustomZipName] = useState('');
  const [clearAfterZip, setClearAfterZip] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      localStorage.setItem('dropshelf-theme', next ? 'dark' : 'light');
      return next;
    });
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  useEffect(() => {
    if (!window.dropShelf) return;
    window.dropShelf.getState().then(setShelfState);
    const unsub = window.dropShelf.onStateChanged((next) => {
      setShelfState(next);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!showMoreMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [showMoreMenu]);

  const mergeIncomingItems = useCallback(
    (incoming: ShelfItem[]) => {
      if (incoming.length === 0) return;
      setItems((prev) => {
        const existingMap = new Map(prev.map((i) => [i.path, i]));
        const nextList = [...prev];
        let addedCount = 0;
        for (const item of incoming) {
          if (!existingMap.has(item.path)) {
            nextList.unshift(item);
            existingMap.set(item.path, item);
            addedCount++;
          }
        }
        if (addedCount > 0) {
          showToast(`已暂存 ${addedCount} 个项目`);
        }
        return nextList;
      });
    },
    [showToast]
  );

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const fileList = Array.from(e.dataTransfer.files || []);
    if (fileList.length === 0) return;

    const rawPaths = fileList
      .map((f) => window.dropShelf.getPathForFile(f))
      .filter(Boolean);

    const inspected = await window.dropShelf.inspectFiles(rawPaths);
    mergeIncomingItems(inspected);
  };

  const handlePickFiles = async () => {
    const picked = await window.dropShelf.pickFiles();
    mergeIncomingItems(picked);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const clearAll = () => {
    setItems([]);
    setSelectedIds(new Set());
    setShowMoreMenu(false);
  };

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

  const handleNativeDragOut = (e: React.DragEvent, clickedItem?: ShelfItem) => {
    e.preventDefault();
    let pathsToDrag: string[] = [];

    if (clickedItem) {
      if (selectedIds.has(clickedItem.id) && selectedIds.size > 1) {
        pathsToDrag = items
          .filter((i) => selectedIds.has(i.id))
          .map((i) => i.path);
      } else {
        pathsToDrag = [clickedItem.path];
      }
    } else {
      pathsToDrag = targetItemsForAction.map((i) => i.path);
    }

    if (pathsToDrag.length > 0) {
      window.dropShelf.startDrag(pathsToDrag);
    }
  };

  const handlePackZip = async () => {
    if (targetItemsForAction.length === 0 || isPacking) return;
    setIsPacking(true);
    setShowMoreMenu(false);
    try {
      const sourcePaths = targetItemsForAction.map((i) => i.path);
      const sourceIds = new Set(targetItemsForAction.map((i) => i.id));
      const zipItem = await window.dropShelf.packZip(
        sourcePaths,
        customZipName.trim() || undefined
      );

      setItems((prev) => {
        const remaining = clearAfterZip
          ? prev.filter((i) => !sourceIds.has(i.id))
          : prev;
        return [zipItem, ...remaining.filter((i) => i.path !== zipItem.path)];
      });
      setSelectedIds(new Set([zipItem.id]));
      setCustomZipName('');
      showToast(`已归档为 ${zipItem.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '归档失败';
      showToast(msg);
    } finally {
      setIsPacking(false);
    }
  };

  const handleSaveAs = async (item: ShelfItem) => {
    const ok = await window.dropShelf.saveAs(item.path, item.name);
    if (ok) {
      showToast('已存储到文件夹');
    }
  };

  const isRight = shelfState.dockSide === 'right';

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
        className={`absolute top-1/2 -translate-y-1/2 z-20 transition-all duration-300 apple-spring ${
          isRight ? 'right-1' : 'left-1'
        } ${shelfState.isExpanded ? 'opacity-0 scale-95 pointer-events-none' : 'opacity-100 scale-100'}`}
      >
        <div
          className={`flex flex-col items-center justify-center w-[6px] h-28 rounded-full transition-all ${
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

      {/* Main Apple Floating Sheet */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative w-[332px] h-[516px] flex flex-col rounded-[22px] overflow-hidden transition-all duration-300 apple-spring ${
          isDark ? 'apple-glass-dark text-[#F5F5F7]' : 'apple-glass-light text-[#1D1D1F]'
        } ${isRight ? 'mr-3.5' : 'ml-3.5'} ${
          isDragOver ? 'scale-[1.012] ring-2 ring-[#007AFF]/70' : 'scale-100'
        } ${
          shelfState.isExpanded
            ? 'translate-x-0 opacity-100'
            : isRight
              ? 'translate-x-[368px] opacity-90'
              : '-translate-x-[368px] opacity-90'
        }`}
      >
        {/* Dynamic-Island style subtle top capsule toast */}
        <div
          className={`pointer-events-none absolute top-3 inset-x-0 z-40 flex justify-center transition-all duration-250 apple-spring ${
            toast ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 -translate-y-2 scale-95'
          }`}
        >
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1D1D1F]/92 text-white text-[11.5px] font-medium shadow-[0_6px_20px_rgba(0,0,0,0.25)]">
            <span className="w-3.5 h-3.5 rounded-full bg-[#34C759] text-white flex items-center justify-center">
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </span>
            <span>{toast}</span>
          </div>
        </div>

        {/* Gentle Apple AirDrop-style Drop Overlay */}
        {isDragOver && (
          <div
            className={`pointer-events-none absolute inset-2.5 z-30 rounded-[15px] flex flex-col items-center justify-center gap-2 transition-all ${
              isDark
                ? 'bg-[#1C1C1E]/88 ring-1 ring-inset ring-[#0A84FF]/60'
                : 'bg-white/88 ring-1 ring-inset ring-[#007AFF]/45'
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
        <header className={`flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b ${dividerColor}`}>
          <div className="flex items-center gap-2">
            <span className="text-[13.5px] font-semibold tracking-[-0.015em]">
              暂存架
            </span>
            {items.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                title="点击全选或取消选择"
                className={`text-[11px] px-1.5 py-0.5 rounded-full tabular-nums transition-colors ${
                  selectedIds.size > 0
                    ? 'bg-[#007AFF] text-white font-medium'
                    : isDark
                      ? 'bg-white/10 text-[#98989D] hover:text-white'
                      : 'bg-black/[0.06] text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {selectedIds.size > 0 ? `已选 ${selectedIds.size}` : items.length}
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5">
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
              onClick={() => window.dropShelf.setDockSide(isRight ? 'left' : 'right')}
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
        <main className="flex-1 overflow-y-auto px-2.5 py-2 space-y-0.5">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-7">
              {/* Concentric subtle Apple drop target */}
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
                跨窗口收集零散文件，随时批量拖出，或一键归档为 ZIP 压缩包。
              </p>

              <button
                type="button"
                onClick={handlePickFiles}
                className={`mt-5 px-4 py-1.5 rounded-full text-[12px] font-medium transition-all active:scale-[0.97] ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/15 text-white'
                    : 'bg-black/[0.06] hover:bg-black/[0.1] text-[#1D1D1F]'
                }`}
              >
                选择文件…
              </button>

              <span
                className={`mt-6 text-[11px] ${
                  isDark ? 'text-[#636366]' : 'text-[#AEAEB2]'
                }`}
              >
                快捷键 {shelfState.hotkey} 随时呼出
              </span>
            </div>
          ) : (
            items.map((item) => (
              <FileCard
                key={item.id}
                item={item}
                selected={selectedIds.has(item.id)}
                isDark={isDark}
                onToggleSelect={toggleSelect}
                onRemove={removeItem}
                onDragStartItem={handleNativeDragOut}
                onReveal={(p) => window.dropShelf.revealInFolder(p)}
                onOpen={(p) => window.dropShelf.openFile(p)}
                onSaveAs={handleSaveAs}
              />
            ))
          )}
        </main>

        {/* Clean Apple Control-Bar Footer (only visible when items exist) */}
        {items.length > 0 && (
          <footer className={`relative px-3 py-2.5 border-t ${dividerColor}`}>
            {/* iOS/macOS Popover Menu for secondary options */}
            {showMoreMenu && (
              <div
                ref={menuRef}
                className={`apple-item-enter absolute bottom-[54px] right-3 left-3 z-30 p-3 rounded-[16px] shadow-[0_12px_32px_rgba(0,0,0,0.22)] border ${
                  isDark
                    ? 'bg-[#2C2C2E]/96 border-white/12 text-[#F5F5F7]'
                    : 'bg-white/96 border-black/[0.08] text-[#1D1D1F]'
                } backdrop-blur-xl space-y-2.5`}
              >
                <div>
                  <label
                    className={`block text-[11px] font-medium mb-1 ${
                      isDark ? 'text-[#98989D]' : 'text-[#86868B]'
                    }`}
                  >
                    归档名称
                  </label>
                  <input
                    type="text"
                    value={customZipName}
                    onChange={(e) => setCustomZipName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handlePackZip();
                    }}
                    placeholder="自动命名 (DropShelf-时间.zip)"
                    className={`w-full px-2.5 py-1.5 rounded-[9px] text-[12px] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/50 ${
                      isDark
                        ? 'bg-black/35 text-white placeholder:text-[#636366]'
                        : 'bg-black/[0.05] text-[#1D1D1F] placeholder:text-[#AEAEB2]'
                    }`}
                  />
                </div>

                {/* iOS-style Toggle Switch */}
                <div className="flex items-center justify-between py-0.5">
                  <span className="text-[12px]">归档后收起原文件</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={clearAfterZip}
                    onClick={() => setClearAfterZip(!clearAfterZip)}
                    className={`relative w-9 h-5 rounded-full transition-colors duration-200 ${
                      clearAfterZip
                        ? 'bg-[#34C759]'
                        : isDark
                          ? 'bg-white/20'
                          : 'bg-black/15'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${
                        clearAfterZip ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className={`pt-2 border-t ${dividerColor} flex items-center justify-between`}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      handlePickFiles();
                    }}
                    className="text-[12px] font-medium text-[#007AFF] hover:opacity-80"
                  >
                    添加更多文件…
                  </button>
                  <button
                    type="button"
                    onClick={clearAll}
                    className="text-[12px] font-medium text-[#FF3B30] hover:opacity-80"
                  >
                    清空暂存架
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
                className={`h-8 px-3 rounded-full flex items-center gap-1 text-[12px] font-medium cursor-grab active:cursor-grabbing active:scale-[0.98] transition-all shrink-0 ${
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
                disabled={isPacking}
                onClick={handlePackZip}
                className="flex-1 h-8 px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0071EB] active:scale-[0.985] disabled:opacity-50 text-white text-[12px] font-medium shadow-[0_1px_2px_rgba(0,122,255,0.28),inset_0_1px_0_rgba(255,255,255,0.22)] flex items-center justify-center gap-1.5 transition-all tabular-nums"
              >
                {isPacking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>正在归档…</span>
                  </>
                ) : (
                  <span>
                    归档为 ZIP ({targetItemsForAction.length} 项 · {formatBytes(totalTargetSize)})
                  </span>
                )}
              </button>

              {/* More Options Circle Button */}
              <button
                type="button"
                title="归档选项与清空"
                onClick={() => setShowMoreMenu((v) => !v)}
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
    </div>
  );
};
