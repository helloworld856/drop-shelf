import React from 'react';
import { ArrowDownToLine, Copy, FolderSearch, X } from 'lucide-react';
import type { ShelfItem } from '../types/shelf';
import { formatBytes, middleTruncate } from '../utils/format';
import { AppleFileMiniature } from './AppleIcons';

interface FileCardProps {
  item: ShelfItem;
  selected: boolean;
  isDark: boolean;
  animateEntrance?: boolean;
  onToggleSelect: (id: string, shiftKey: boolean) => void;
  onRemove: (id: string) => void;
  onDragStartItem: (e: React.DragEvent, item: ShelfItem) => void;
  onReorder?: (e: React.PointerEvent<HTMLButtonElement>, id: string) => void;
  onNudge: (id: string, direction: number) => void;
  onCopy: (path: string) => void;
  onReveal: (path: string) => void;
  onOpen: (path: string) => void;
  onSaveAs: (item: ShelfItem) => void;
  onContextMenuItem: (item: ShelfItem) => void;
}

function getTempBadgeText(item: ShelfItem): string | null {
  if (item.tempKind === 'clipboard-image') return '剪贴板截图';
  if (item.tempKind === 'clipboard-text') return '剪贴板文本';
  if (item.tempKind === 'converted-image') return '已转换，可拖出';
  if (item.tempKind === 'merged-pdf') return '合并 PDF，可拖出';
  if (item.tempKind === 'renamed-copy') return '副本，可拖出';
  if (item.isZipResult || item.tempKind === 'zip') return '新归档，可拖出';
  return null;
}

export const FileCard: React.FC<FileCardProps> = React.memo(
  ({
    item,
    selected,
    isDark,
    animateEntrance = true,
    onToggleSelect,
    onRemove,
    onDragStartItem,
    onReorder,
    onNudge,
    onCopy,
    onReveal,
    onOpen,
    onSaveAs,
    onContextMenuItem,
  }) => {
    const rowClasses = selected
      ? isDark
        ? 'bg-[#0A84FF]/22 ring-1 ring-inset ring-[#0A84FF]/55'
        : 'bg-[#007AFF]/12 ring-1 ring-inset ring-[#007AFF]/35'
      : isDark
        ? 'hover:bg-white/[0.06] active:bg-white/[0.09]'
        : 'hover:bg-black/[0.045] active:bg-black/[0.075]';

    const titleColor = isDark ? 'text-[#F5F5F7]' : 'text-[#1D1D1F]';
    const metaColor = isDark ? 'text-[#98989D]' : 'text-[#86868B]';
    const actionBtnClasses = isDark
      ? 'text-[#98989D] hover:text-white hover:bg-white/12'
      : 'text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.07]';

    const tempBadge = getTempBadgeText(item);
    const isTempArtifact = Boolean(item.isZipResult || item.tempKind);

    return (
      <div
        data-shelf-id={item.id}
        draggable
        onDragStart={(e) => {
          if (e.currentTarget.dataset.moving) e.preventDefault();
          else onDragStartItem(e, item);
        }}
        onClick={(e) => onToggleSelect(item.id, e.shiftKey)}
        onDoubleClick={() => onOpen(item.path)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onContextMenuItem(item);
        }}
        title={`${item.name}\n按住直接拖出 · 单击选择 · 空格快速预览 · 右键菜单`}
        className={`shelf-row-virtual ${
          animateEntrance ? 'apple-item-enter' : ''
        } group relative flex items-center gap-2.5 px-2.5 py-2 rounded-[13px] transition-colors duration-150 cursor-grab active:cursor-grabbing ${rowClasses}`}
      >
        <AppleFileMiniature item={item} />
        {onReorder && (
          <button
            type="button" draggable={false}
            title="拖动调整顺序 · ↑↓ 移动"
            aria-label={`调整 ${item.name} 的顺序`}
            onPointerDown={(e) => onReorder(e, item.id)}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              e.stopPropagation();
              onNudge(item.id, e.key === 'ArrowUp' ? -1 : 1);
              const button = e.currentTarget;
              requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest' }));
            }}
            className={`shelf-grip absolute left-0.5 top-1/2 -translate-y-1/2 w-[18px] h-7 rounded-md shadow-sm flex items-center justify-center touch-none cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:text-[#007AFF] ${
              isDark ? 'bg-[#48484A] text-[#D1D1D6]' : 'bg-white text-[#6E6E73]'
            }`}
          />
        )}

        <div className="min-w-0 flex-1 pr-1">
          <div className="flex items-center gap-1.5">
            <span
              className={`text-[13px] font-medium leading-tight tracking-[-0.01em] truncate ${titleColor}`}
            >
              {middleTruncate(item.name, 28)}
            </span>
          </div>

          <div
            className={`flex items-center gap-1.5 mt-0.5 text-[11px] tabular-nums ${metaColor}`}
          >
            <span>
              {item.isDirectory
                ? `文件夹 · ${formatBytes(item.size)}`
                : formatBytes(item.size)}
            </span>
            {tempBadge && (
              <>
                <span>·</span>
                <span
                  className={
                    isDark
                      ? 'text-[#0A84FF] font-medium'
                      : 'text-[#007AFF] font-medium'
                  }
                >
                  {tempBadge}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Whisper-quiet hover circular actions */}
        <div className="hidden group-hover:flex focus-within:flex items-center gap-0.5 shrink-0">
          {isTempArtifact && (
            <button
              type="button"
              title="存储到…"
              onClick={(e) => {
                e.stopPropagation();
                onSaveAs(item);
              }}
              className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${actionBtnClasses}`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5 stroke-[2]" />
            </button>
          )}
          <button
            type="button"
            title="复制到剪贴板 (Ctrl+C)"
            onClick={(e) => {
              e.stopPropagation();
              onCopy(item.path);
            }}
            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${actionBtnClasses}`}
          >
            <Copy className="w-3.5 h-3.5 stroke-[1.9]" />
          </button>
          <button
            type="button"
            title="在文件夹中显示"
            onClick={(e) => {
              e.stopPropagation();
              onReveal(item.path);
            }}
            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${actionBtnClasses}`}
          >
            <FolderSearch className="w-3.5 h-3.5 stroke-[1.9]" />
          </button>
          <button
            type="button"
            title="移出暂存架"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(item.id);
            }}
            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${actionBtnClasses}`}
          >
            <X className="w-3.5 h-3.5 stroke-[2]" />
          </button>
        </div>
      </div>
    );
  }
);
