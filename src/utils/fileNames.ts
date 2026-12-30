import type { ShelfItem } from '../types/shelf';

const WIN_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

// Shared by the preview and the file service, including Windows filename rules.
export function sanitizeFileBaseName(rawName: string, stripExt?: string): string {
  let cleaned = rawName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '');

  if (stripExt && cleaned.toLowerCase().endsWith(stripExt.toLowerCase())) {
    cleaned = cleaned.slice(0, -stripExt.length).replace(/[. ]+$/g, '');
  }
  if (WIN_RESERVED_NAMES.test(cleaned)) cleaned = '_' + cleaned;
  return cleaned;
}

export function originalExtension(item: ShelfItem): string {
  return item.ext ? item.name.slice(-item.ext.length) : '';
}

export function numberedName(
  item: ShelfItem, prefix: string, separator: string, start: string, index: number
): string {
  const sequence = String(Number(start) + index).padStart(start.length, '0');
  return sanitizeFileBaseName(prefix.trim() + separator + sequence) + originalExtension(item);
}
