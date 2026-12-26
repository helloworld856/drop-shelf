import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import archiver from 'archiver';
import { app, nativeImage, NativeImage } from 'electron';
import type { ShelfItem } from '../src/types/shelf';
import { createShelfIcon } from './iconHelper';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico']);
const WIN_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin';
const STALE_TEMP_ZIP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const INSPECT_CONCURRENCY = 6;

let cachedSingleDragIcon: NativeImage | null = null;
let cachedMultiDragIcon: NativeImage | null = null;

export function normalizePathKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return CASE_INSENSITIVE_FS ? resolved.toLowerCase() : resolved;
}

function resolveCanonicalPath(rawPath: string): string {
  const resolved = path.resolve(rawPath);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

async function computeDirectorySizeBounded(dirPath: string, maxEntries = 400): Promise<number> {
  let total = 0;
  let count = 0;
  const queue = [dirPath];

  while (queue.length > 0 && count < maxEntries) {
    const current = queue.shift()!;
    try {
      const entries = await fsp.readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        count++;
        if (count > maxEntries) break;
        // Skip symlinks to prevent circular directory traversal loops
        if (entry.isSymbolicLink()) continue;

        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== '.git') {
            queue.push(full);
          }
        } else if (entry.isFile()) {
          const st = await fsp.lstat(full);
          total += st.size;
        }
      }
    } catch {
      // Ignore permission errors on restricted subfolders
    }
  }
  return total;
}

async function inspectSinglePath(rawPath: string): Promise<ShelfItem | null> {
  try {
    const canonical = resolveCanonicalPath(rawPath);
    const stat = await fsp.stat(canonical);
    const isDirectory = stat.isDirectory();
    const name = path.basename(canonical) || canonical;
    const ext = isDirectory ? '' : path.extname(canonical).toLowerCase();
    const size = isDirectory
      ? await computeDirectorySizeBounded(canonical)
      : stat.size;

    let previewDataUrl: string | undefined;
    if (!isDirectory && IMAGE_EXTS.has(ext) && stat.size > 0 && stat.size <= 15 * 1024 * 1024) {
      try {
        const img = nativeImage.createFromPath(canonical);
        if (!img.isEmpty()) {
          const thumb = img.resize({ width: 96, quality: 'good' });
          previewDataUrl = thumb.toDataURL();
        }
      } catch {
        // Fallback to vector document icon
      }
    }

    const stableKey = normalizePathKey(canonical);
    return {
      id: crypto.createHash('md5').update(stableKey).digest('hex').slice(0, 12),
      name,
      path: canonical,
      size,
      isDirectory,
      ext,
      previewDataUrl,
      addedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

export async function inspectFilePaths(filePaths: string[]): Promise<ShelfItem[]> {
  const seenKeys = new Set<string>();
  const uniqueRawPaths: string[] = [];

  for (const p of filePaths) {
    if (!p || typeof p !== 'string') continue;
    const key = normalizePathKey(p);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueRawPaths.push(p);
    }
  }

  const orderedResults: Array<ShelfItem | null> = new Array(uniqueRawPaths.length).fill(null);
  let cursor = 0;

  async function worker() {
    while (cursor < uniqueRawPaths.length) {
      const idx = cursor++;
      orderedResults[idx] = await inspectSinglePath(uniqueRawPaths[idx]);
    }
  }

  const workerCount = Math.min(INSPECT_CONCURRENCY, uniqueRawPaths.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return orderedResults.filter((item): item is ShelfItem => item !== null);
}

export function getDragIconForPaths(filePaths: string[]): NativeImage {
  if (filePaths.length === 1) {
    const ext = path.extname(filePaths[0]).toLowerCase();
    if (IMAGE_EXTS.has(ext)) {
      try {
        const img = nativeImage.createFromPath(filePaths[0]);
        if (!img.isEmpty()) {
          return img.resize({ width: 64, quality: 'good' });
        }
      } catch {
        // Ignore and use default icon
      }
    }
    if (!cachedSingleDragIcon) {
      cachedSingleDragIcon = createShelfIcon(64, false);
    }
    return cachedSingleDragIcon;
  }

  if (!cachedMultiDragIcon) {
    cachedMultiDragIcon = createShelfIcon(64, true);
  }
  return cachedMultiDragIcon;
}

function getStagingDir(): string {
  const dir = path.join(app.getPath('temp'), 'DropShelf');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * Cleans up temporary ZIP archives older than 24 hours from %TEMP%/DropShelf.
 */
export async function cleanupStaleStagingArchives(): Promise<void> {
  try {
    const dir = path.join(app.getPath('temp'), 'DropShelf');
    if (!fs.existsSync(dir)) return;
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    const cutoff = Date.now() - STALE_TEMP_ZIP_MAX_AGE_MS;

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.zip')) continue;
      const fullPath = path.join(dir, entry.name);
      try {
        const st = await fsp.stat(fullPath);
        if (st.mtimeMs < cutoff) {
          await fsp.unlink(fullPath);
        }
      } catch {
        // Ignore locked or deleted files
      }
    }
  } catch {
    // Ignore temp cleanup errors
  }
}

function deduplicateEntryName(baseName: string, usedNames: Set<string>): string {
  const lower = baseName.toLowerCase();
  if (!usedNames.has(lower)) {
    usedNames.add(lower);
    return baseName;
  }
  const ext = path.extname(baseName);
  const stem = ext ? baseName.slice(0, baseName.length - ext.length) : baseName;
  let counter = 2;
  while (usedNames.has(`${stem} (${counter})${ext}`.toLowerCase())) {
    counter++;
  }
  const candidate = `${stem} (${counter})${ext}`;
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function sanitizeArchiveBaseName(rawName: string): string {
  let cleaned = rawName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/[. ]+$/g, '');

  if (cleaned.toLowerCase().endsWith('.zip')) {
    cleaned = cleaned.slice(0, -4).replace(/[. ]+$/g, '');
  }
  if (WIN_RESERVED_NAMES.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }
  return cleaned;
}

export async function packPathsToZip(
  filePaths: string[],
  customName?: string
): Promise<ShelfItem> {
  const existingInputs: Array<{ path: string; isDirectory: boolean }> = [];
  const seen = new Set<string>();

  for (const p of filePaths) {
    if (!p) continue;
    const key = normalizePathKey(p);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const st = await fsp.stat(p);
      existingInputs.push({ path: resolveCanonicalPath(p), isDirectory: st.isDirectory() });
    } catch {
      // Skip missing files
    }
  }

  if (existingInputs.length === 0) {
    throw new Error('所选原文件已被移动或删除，无法归档');
  }

  const stagingDir = getStagingDir();
  const now = new Date();
  const timestamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');

  let cleanBase = sanitizeArchiveBaseName(customName || '');
  if (!cleanBase) {
    if (existingInputs.length === 1) {
      const single = existingInputs[0];
      const rawBase = single.isDirectory
        ? path.basename(single.path)
        : path.basename(single.path, path.extname(single.path)) || path.basename(single.path);
      cleanBase = sanitizeArchiveBaseName(`${rawBase}-归档`) || `DropShelf-${timestamp}`;
    } else {
      cleanBase = `DropShelf-${timestamp}`;
    }
  }

  let outputZipPath = path.join(stagingDir, `${cleanBase}.zip`);
  const inputKeys = new Set(existingInputs.map((i) => normalizePathKey(i.path)));
  if (fs.existsSync(outputZipPath) || inputKeys.has(normalizePathKey(outputZipPath))) {
    outputZipPath = path.join(stagingDir, `${cleanBase}-${Date.now().toString().slice(-4)}.zip`);
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const output = fs.createWriteStream(outputZipPath);
      const archive = archiver('zip', { zlib: { level: 6 } });

      let settled = false;
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        archive.destroy();
        output.destroy();
        reject(err);
      };

      output.on('close', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });
      output.on('error', fail);
      archive.on('error', fail);

      archive.pipe(output);

      const usedNames = new Set<string>();
      for (const item of existingInputs) {
        if (normalizePathKey(item.path) === normalizePathKey(outputZipPath)) continue;
        const entryName = deduplicateEntryName(path.basename(item.path) || 'item', usedNames);

        if (item.isDirectory) {
          archive.directory(item.path, entryName);
        } else {
          archive.file(item.path, { name: entryName });
        }
      }

      archive.finalize();
    });
  } catch (err) {
    try {
      if (fs.existsSync(outputZipPath)) fs.unlinkSync(outputZipPath);
    } catch {
      // Ignore cleanup failure
    }
    throw err;
  }

  const [zipItem] = await inspectFilePaths([outputZipPath]);
  if (!zipItem) {
    throw new Error('生成 ZIP 归档失败');
  }

  return {
    ...zipItem,
    isZipResult: true,
  };
}
