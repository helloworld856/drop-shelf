import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, X } from 'lucide-react';
import type { QuickLookData, ShelfItem } from '../types/shelf';
import { formatBytes, middleTruncate } from '../utils/format';
import { AppleFileMiniature } from './AppleIcons';

interface QuickLookModalProps {
  item: ShelfItem;
  isDark: boolean;
  onClose: () => void;
  onOpenExternal: (filePath: string) => void;
}

function formatModifiedTime(mtimeMs: number): string {
  if (!mtimeMs || mtimeMs <= 0) return '';
  const d = new Date(mtimeMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export const QuickLookModal: React.FC<QuickLookModalProps> = ({
  item,
  isDark,
  onClose,
  onOpenExternal,
}) => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<QuickLookData | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageDims, setImageDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdObjectUrl: string | null = null;

    setLoading(true);
    setData(null);
    setImageUrl(null);
    setImageDims(null);

    (async () => {
      try {
        const res = await window.dropShelf.previewFile(item.path);
        if (cancelled) return;

        if (res.ok && res.kind === 'image' && res.imageBytes && res.mimeType) {
          const copied = new ArrayBuffer(res.imageBytes.byteLength);
          new Uint8Array(copied).set(res.imageBytes);
          const blob = new Blob([copied], { type: res.mimeType });
          createdObjectUrl = URL.createObjectURL(blob);
          setImageUrl(createdObjectUrl);
        }

        setData(res);
      } catch {
        if (!cancelled) {
          setData({
            ok: false,
            kind: 'info',
            name: item.name,
            path: item.path,
            ext: item.ext,
            size: item.size,
            mtimeMs: 0,
            isDirectory: item.isDirectory,
            error: '读取预览失败',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [item.path, item.name, item.ext, item.size, item.isDirectory]);

  const dividerColor = isDark ? 'border-white/[0.09]' : 'border-black/[0.07]';
  const metaColor = isDark ? 'text-[#98989D]' : 'text-[#86868B]';
  const iconBtnBase = isDark
    ? 'text-[#98989D] hover:text-white hover:bg-white/12'
    : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.07]';

  const displaySize = formatBytes(data?.size ?? item.size);
  let subtitle = displaySize;
  if (data?.isDirectory || item.isDirectory) {
    subtitle =
      typeof data?.childCount === 'number'
        ? `文件夹 · ${data.childCount} 项 · ${displaySize}`
        : `文件夹 · ${displaySize}`;
  } else if (data?.kind === 'image') {
    subtitle = imageDims
      ? `${displaySize} · ${imageDims.w} × ${imageDims.h}`
      : displaySize;
  } else if (data?.kind === 'text') {
    subtitle = data.truncated
      ? `${displaySize} · 仅预览前 32 KB`
      : `${displaySize} · 文本快览`;
  } else if (item.ext) {
    subtitle = `${item.ext.slice(1).toUpperCase()} · ${displaySize}`;
  }

  return (
    <div
      className={`apple-item-enter absolute inset-2 z-30 rounded-[18px] flex flex-col overflow-hidden border shadow-[0_16px_40px_rgba(0,0,0,0.3)] ${
        isDark
          ? 'bg-[#1C1C1E]/[0.98] border-white/14 text-[#F5F5F7]'
          : 'bg-[#F9F9FB]/[0.98] border-black/[0.09] text-[#1D1D1F]'
      }`}
    >
      {/* Quick Look Title Bar */}
      <div
        className={`flex items-center justify-between gap-2 px-3 py-2 border-b ${dividerColor}`}
      >
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-semibold leading-tight tracking-[-0.01em] truncate">
            {middleTruncate(item.name, 26)}
          </div>
          <div className={`text-[10.5px] mt-0.5 tabular-nums truncate ${metaColor}`}>
            {subtitle}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="用默认应用打开"
            onClick={() => onOpenExternal(item.path)}
            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${iconBtnBase}`}
          >
            <ExternalLink className="w-3.5 h-3.5 stroke-[1.9]" />
          </button>
          <button
            type="button"
            title="关闭快速预览 (Space / Esc)"
            onClick={onClose}
            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${iconBtnBase}`}
          >
            <X className="w-3.5 h-3.5 stroke-[2.1]" />
          </button>
        </div>
      </div>

      {/* Quick Look Stage */}
      <div className="flex-1 min-h-0 flex flex-col">
        {loading ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className={`w-5 h-5 animate-spin ${metaColor}`} />
          </div>
        ) : data?.kind === 'image' && imageUrl ? (
          <div className="flex-1 min-h-0 p-2.5 flex items-center justify-center overflow-hidden">
            <img
              src={imageUrl}
              alt={item.name}
              draggable={false}
              onLoad={(e) => {
                const { naturalWidth, naturalHeight } = e.currentTarget;
                if (naturalWidth > 0 && naturalHeight > 0) {
                  setImageDims({ w: naturalWidth, h: naturalHeight });
                }
              }}
              className="max-w-full max-h-full object-contain rounded-[9px] shadow-[0_2px_12px_rgba(0,0,0,0.16)]"
            />
          </div>
        ) : data?.kind === 'text' ? (
          <div
            className={`flex-1 min-h-0 mx-2.5 my-2 px-3 py-2.5 rounded-[11px] overflow-y-auto select-text font-mono text-[11px] leading-[1.55] whitespace-pre-wrap break-words ${
              isDark
                ? 'bg-black/35 text-[#E5E5EA]'
                : 'bg-black/[0.04] text-[#1D1D1F]'
            }`}
          >
            {data.textContent && data.textContent.length > 0 ? (
              data.textContent
            ) : (
              <span className={metaColor}>（空文件）</span>
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 px-5 flex flex-col items-center justify-center text-center">
            <div className="scale-125 mb-3.5">
              <AppleFileMiniature item={item} />
            </div>
            <p className="text-[13px] font-semibold leading-snug break-all line-clamp-3">
              {item.name}
            </p>
            <p className={`text-[11.5px] mt-1 tabular-nums ${metaColor}`}>
              {subtitle}
            </p>
            {data?.mtimeMs ? (
              <p className={`text-[11px] mt-0.5 tabular-nums ${metaColor}`}>
                修改于 {formatModifiedTime(data.mtimeMs)}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => onOpenExternal(item.path)}
              className="mt-4 h-7 px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0071EB] active:scale-[0.98] text-white text-[11.5px] font-medium shadow-sm transition-[background-color,transform]"
            >
              {item.isDirectory ? '在文件夹中打开' : '用默认应用打开'}
            </button>
          </div>
        )}
      </div>

      {/* Subtle Keyboard Shortcut Hint Bar */}
      <div
        className={`px-3 py-1.5 border-t ${dividerColor} flex items-center justify-between text-[10.5px] ${metaColor}`}
      >
        <span>↑↓ 切换项目</span>
        <span>Space / Esc 关闭</span>
      </div>
    </div>
  );
};
