import React, { useId } from 'react';
import type { ShelfItem } from '../types/shelf';

const ARCHIVE_EXTS = new Set(['.zip', '.rar', '.7z', '.tar', '.gz']);
const CODE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.py',
  '.rs',
  '.go',
  '.json',
  '.html',
  '.css',
  '.md',
  '.yml',
  '.yaml',
]);
const MEDIA_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.mp3', '.wav', '.flac', '.m4a']);

function getBadgeLabel(ext: string): { label: string; accent: string } {
  const clean = ext.replace('.', '').toUpperCase();
  if (ext === '.pdf') return { label: 'PDF', accent: '#FF3B30' };
  if (ext === '.doc' || ext === '.docx') return { label: 'DOC', accent: '#007AFF' };
  if (ext === '.xls' || ext === '.xlsx' || ext === '.csv')
    return { label: 'XLS', accent: '#34C759' };
  if (ext === '.ppt' || ext === '.pptx') return { label: 'PPT', accent: '#FF9500' };
  if (CODE_EXTS.has(ext)) return { label: clean.slice(0, 4) || 'CODE', accent: '#5856D6' };
  if (MEDIA_EXTS.has(ext)) return { label: clean.slice(0, 4) || 'MEDIA', accent: '#AF52DE' };
  return { label: clean.slice(0, 4) || 'FILE', accent: '#8E8E93' };
}

export const AppleFileMiniature: React.FC<{ item: ShelfItem }> = React.memo(({ item }) => {
  const rawId = useId();
  const uid = rawId.replace(/:/g, '');

  // 1. Framed Photo Preview (macOS Finder gallery miniature)
  if (item.previewDataUrl) {
    return (
      <div className="w-10 h-10 rounded-[9px] p-[2px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.16),0_0_0_0.5px_rgba(0,0,0,0.08)] shrink-0">
        <img
          src={item.previewDataUrl}
          alt={item.name}
          draggable={false}
          decoding="async"
          loading="lazy"
          className="w-full h-full rounded-[7px] object-cover block"
        />
      </div>
    );
  }

  // 2. macOS Iconic Satin Sky-Blue Folder (baked vector ground shadow, zero Skia CSS filter passes)
  if (item.isDirectory) {
    const backGradId = `macFolderBack-${uid}`;
    const frontGradId = `macFolderFront-${uid}`;
    return (
      <div className="w-10 h-10 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 40 40" className="w-9 h-9">
          <defs>
            <linearGradient id={backGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#66CCFF" />
              <stop offset="100%" stopColor="#2B95EA" />
            </linearGradient>
            <linearGradient id={frontGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#83D8FF" />
              <stop offset="100%" stopColor="#35A4F8" />
            </linearGradient>
          </defs>
          <rect x="4.5" y="14.5" width="31" height="19.8" rx="4" fill="rgba(0,90,190,0.18)" />
          <path
            d="M4 10.5C4 8.567 5.567 7 7.5 7H14.8C15.78 7 16.71 7.41 17.37 8.13L18.9 9.8H32.5C34.433 9.8 36 11.367 36 13.3V29.5C36 31.433 34.433 33 32.5 33H7.5C5.567 33 4 31.433 4 29.5V10.5Z"
            fill={`url(#${backGradId})`}
          />
          <rect
            x="4"
            y="13"
            width="32"
            height="20"
            rx="3.8"
            fill={`url(#${frontGradId})`}
          />
          <rect
            x="4.5"
            y="13.5"
            width="31"
            height="1"
            rx="0.5"
            fill="rgba(255,255,255,0.55)"
          />
        </svg>
      </div>
    );
  }

  // 3. macOS ZIP Archive Sheet with subtle metallic zipper track
  if (ARCHIVE_EXTS.has(item.ext)) {
    const zipGradId = `macDocSheet-${uid}`;
    return (
      <div className="w-10 h-10 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 40 40" className="w-9 h-9">
          <defs>
            <linearGradient id={zipGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#ECECF0" />
            </linearGradient>
          </defs>
          <rect x="8.2" y="6" width="23.6" height="31.3" rx="2.6" fill="rgba(0,0,0,0.10)" />
          <path
            d="M8 6.5C8 5.12 9.12 4 10.5 4H24.2L32 11.8V33.5C32 34.88 30.88 36 29.5 36H10.5C9.12 36 8 34.88 8 33.5V6.5Z"
            fill={`url(#${zipGradId})`}
            stroke="rgba(0,0,0,0.12)"
            strokeWidth="0.8"
          />
          <path
            d="M24 4V9.5C24 10.88 25.12 12 26.5 12H32"
            fill="#FFFFFF"
            stroke="rgba(0,0,0,0.1)"
            strokeWidth="0.8"
          />
          <rect x="15.5" y="7" width="2" height="1.6" rx="0.4" fill="#8E8E93" />
          <rect x="17.5" y="9.2" width="2" height="1.6" rx="0.4" fill="#8E8E93" />
          <rect x="15.5" y="11.4" width="2" height="1.6" rx="0.4" fill="#8E8E93" />
          <rect x="17.5" y="13.6" width="2" height="1.6" rx="0.4" fill="#8E8E93" />
          <rect x="15.5" y="16.2" width="4" height="4.4" rx="1.2" fill="#636366" />
          <text
            x="20"
            y="30.5"
            textAnchor="middle"
            fontSize="7"
            fontWeight="700"
            letterSpacing="0.4"
            fill={item.isZipResult ? '#007AFF' : '#636366'}
          >
            ZIP
          </text>
        </svg>
      </div>
    );
  }

  // 4. macOS Sculpted Paper Document Sheet
  const paperGradId = `macPaper-${uid}`;
  const { label, accent } = getBadgeLabel(item.ext);
  return (
    <div className="w-10 h-10 flex items-center justify-center shrink-0">
      <svg viewBox="0 0 40 40" className="w-9 h-9">
        <defs>
          <linearGradient id={paperGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#EFEFF4" />
          </linearGradient>
        </defs>
        <rect x="8.2" y="6" width="23.6" height="31.3" rx="2.6" fill="rgba(0,0,0,0.10)" />
        <path
          d="M8 6.5C8 5.12 9.12 4 10.5 4H24.2L32 11.8V33.5C32 34.88 30.88 36 29.5 36H10.5C9.12 36 8 34.88 8 33.5V6.5Z"
          fill={`url(#${paperGradId})`}
          stroke="rgba(0,0,0,0.11)"
          strokeWidth="0.8"
        />
        <path
          d="M24 4V9.5C24 10.88 25.12 12 26.5 12H32"
          fill="#FFFFFF"
          stroke="rgba(0,0,0,0.09)"
          strokeWidth="0.8"
        />
        <rect x="12.5" y="15.5" width="15" height="1.3" rx="0.65" fill="rgba(60,60,67,0.14)" />
        <rect x="12.5" y="19" width="11.5" height="1.3" rx="0.65" fill="rgba(60,60,67,0.14)" />
        <text
          x="20"
          y="30.5"
          textAnchor="middle"
          fontSize="6.8"
          fontWeight="700"
          letterSpacing="0.3"
          fill={accent}
        >
          {label}
        </text>
      </svg>
    </div>
  );
});
