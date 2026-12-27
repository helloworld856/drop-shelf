import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import archiver from 'archiver';
import { app, nativeImage, type NativeImage } from 'electron';
import type { ShelfItem } from '../src/types/shelf';
import { createShelfIcon } from './iconHelper';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico']);
const OPAQUE_PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.bmp']);
const ALREADY_COMPRESSED_EXTS = new Set([
  '.zip',
  '.7z',
  '.rar',
  '.gz',
  '.bz2',
  '.xz',
  '.tgz',
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.mp3',
  '.flac',
  '.m4a',
  '.aac',
  '.ogg',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
  '.docx',
  '.xlsx',
  '.pptx',
]);
const WIN_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin';
const STALE_TEMP_ZIP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const INSPECT_CONCURRENCY = 6;
const STAT_BATCH_SIZE = 32;
const THUMB_SIZE = 96;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const PREVIEW_CACHE_LIMIT = 160;

let cachedSingleDragIcon: NativeImage | null = null;
let cachedMultiDragIcon: NativeImage | null = null;

const previewCache = new Map<string, string>();
const protectedStagingKeys = new Set<string>();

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

function getStagingDirPath(): string {
  return path.join(app.getPath('temp'), 'DropShelf');
}

function ensureStagingDir(): string {
  const dir = getStagingDirPath();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function isInsideStagingDir(canonicalPath: string): boolean {
  const stagingKey = normalizePathKey(getStagingDirPath());
  const targetKey = normalizePathKey(canonicalPath);
  const prefix = stagingKey.endsWith(path.sep) ? stagingKey : `${stagingKey}${path.sep}`;
  return targetKey.startsWith(prefix);
}

function cropAndResizeSquare(img: NativeImage, targetSize: number): NativeImage {
  const { width, height } = img.getSize();
  if (width <= 0 || height <= 0) return img;
  const side = Math.min(width, height);
  const square =
    width === height
      ? img
      : img.crop({
          x: Math.floor((width - side) / 2),
          y: Math.floor((height - side) / 2),
          width: side,
          height: side,
        });

  return side > targetSize
    ? square.resize({ width: targetSize, height: targetSize, quality: 'good' })
    : square;
}

async function generateImagePreview(
  canonicalPath: string,
  ext: string,
  cacheKey: string
): Promise<string | undefined> {
  const cached = previewCache.get(cacheKey);
  if (cached) {
    previewCache.delete(cacheKey);
    previewCache.set(cacheKey, cached);
    return cached;
  }

  let thumb: NativeImage | null = null;

  // Prefer OS-native async thumbnail extraction off the main thread on Windows & macOS
  if ((process.platform === 'win32' || process.platform === 'darwin') && ext !== '.ico') {
    try {
      const osThumb = await nativeImage.createThumbnailFromPath(canonicalPath, {
        width: THUMB_SIZE * 2,
        height: THUMB_SIZE * 2,
      });
      if (!osThumb.isEmpty()) {
        const { width, height } = osThumb.getSize();
        // Fall back to full buffer crop for ultra-tall/wide panoramic screenshots
        if (Math.min(width, height) >= 48) {
          thumb = cropAndResizeSquare(osThumb, THUMB_SIZE);
        }
      }
    } catch {
      // Fallback to async buffer decoding below
    }
  }

  if (!thumb || thumb.isEmpty()) {
    try {
      const buf = await fsp.readFile(canonicalPath);
      const decoded = nativeImage.createFromBuffer(buf);
      if (!decoded.isEmpty()) {
        thumb = cropAndResizeSquare(decoded, THUMB_SIZE);
      }
    } catch {
      return undefined;
    }
  }

  if (!thumb || thumb.isEmpty()) return undefined;

  let dataUrl: string;
  if (OPAQUE_PHOTO_EXTS.has(ext)) {
    const jpegBuf = thumb.toJPEG(82);
    dataUrl = `data:image/jpeg;base64,${jpegBuf.toString('base64')}`;
  } else {
    dataUrl = thumb.toDataURL();
  }

  if (previewCache.size >= PREVIEW_CACHE_LIMIT) {
    const oldestKey = previewCache.keys().next().value;
    if (oldestKey !== undefined) {
      previewCache.delete(oldestKey);
    }
  }
  previewCache.set(cacheKey, dataUrl);
  return dataUrl;
}

async function computeDirectorySizeBounded(dirPath: string, maxEntries = 400): Promise<number> {
  let total = 0;
  let count = 0;
  const queue = [dirPath];

  while (queue.length > 0 && count < maxEntries) {
    const current = queue.shift()!;
    try {
      const entries = await fsp.readdir(current, { withFileTypes: true });
      const filesToStat: string[] = [];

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
          filesToStat.push(full);
        }
      }

      for (let i = 0; i < filesToStat.length; i += STAT_BATCH_SIZE) {
        const batch = filesToStat.slice(i, i + STAT_BATCH_SIZE);
        const sizes = await Promise.all(
          batch.map((filePath) =>
            fsp
              .lstat(filePath)
              .then((st) => st.size)
              .catch(() => 0)
          )
        );
        for (const s of sizes) {
          total += s;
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
    const stableKey = normalizePathKey(canonical);

    const isStagedTempArchive = !isDirectory && ext === '.zip' && isInsideStagingDir(canonical);
    if (isStagedTempArchive) {
      protectedStagingKeys.add(stableKey);
      const now = new Date();
      fsp.utimes(canonical, now, now).catch(() => {});
    }

    const size = isDirectory
      ? await computeDirectorySizeBounded(canonical)
      : stat.size;

    let previewDataUrl: string | undefined;
    if (!isDirectory && IMAGE_EXTS.has(ext) && stat.size > 0 && stat.size <= MAX_IMAGE_BYTES) {
      const cacheKey = `${stableKey}|${stat.size}|${Math.trunc(stat.mtimeMs)}`;
      previewDataUrl = await generateImagePreview(canonical, ext, cacheKey);
    }

    return {
      id: crypto.createHash('md5').update(stableKey).digest('hex').slice(0, 12),
      name,
      path: canonical,
      size,
      isDirectory,
      ext,
      previewDataUrl,
      addedAt: Date.now(),
      ...(isStagedTempArchive ? { isZipResult: true } : {}),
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

  const seenCanonicalIds = new Set<string>();
  const deduplicated: ShelfItem[] = [];
  for (const item of orderedResults) {
    if (item && !seenCanonicalIds.has(item.id)) {
      seenCanonicalIds.add(item.id);
      deduplicated.push(item);
    }
  }
  return deduplicated;
}

export function getDragIconForPaths(filePaths: string[]): NativeImage {
  if (filePaths.length === 1) {
    const ext = path.extname(filePaths[0]).toLowerCase();
    if (IMAGE_EXTS.has(ext)) {
      try {
        const img = nativeImage.createFromPath(filePaths[0]);
        if (!img.isEmpty()) {
          return cropAndResizeSquare(img, 64);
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

/**
 * Cleans up temporary ZIP archives older than 24 hours from %TEMP%/DropShelf,
 * skipping any archive currently staged on the user's shelf.
 */
export async function cleanupStaleStagingArchives(): Promise<void> {
  try {
    const dir = getStagingDirPath();
    if (!fs.existsSync(dir)) return;
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    const cutoff = Date.now() - STALE_TEMP_ZIP_MAX_AGE_MS;

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.zip')) continue;
      const fullPath = path.join(dir, entry.name);
      if (protectedStagingKeys.has(normalizePathKey(fullPath))) continue;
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
      const canonical = resolveCanonicalPath(p);
      const canonicalKey = normalizePathKey(canonical);
      if (seen.has(canonicalKey)) continue;
      seen.add(canonicalKey);
      const st = await fsp.stat(canonical);
      existingInputs.push({ path: canonical, isDirectory: st.isDirectory() });
    } catch {
      // Skip missing files
    }
  }

  if (existingInputs.length === 0) {
    throw new Error('所选原文件已被移动或删除，无法归档');
  }

  const stagingDir = ensureStagingDir();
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

  const outputZipKey = normalizePathKey(outputZipPath);

  try {
    await new Promise<void>((resolve, reject) => {
      const output = fs.createWriteStream(outputZipPath);
      const archive = archiver('zip', {
        zlib: { level: 6 },
        statConcurrency: 8,
      });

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
      archive.on('warning', (err) => {
        if (err.code !== 'ENOENT') {
          fail(err);
        }
      });

      archive.pipe(output);

      const usedNames = new Set<string>();
      for (const item of existingInputs) {
        if (normalizePathKey(item.path) === outputZipKey) continue;
        const entryName = deduplicateEntryName(path.basename(item.path) || 'item', usedNames);

        if (item.isDirectory) {
          archive.directory(item.path, entryName, (entry) => {
            // Guard against recursive zip-bomb if item.path is an ancestor of outputZipPath
            const candidateSource = path.join(item.path, entry.name);
            if (normalizePathKey(candidateSource) === outputZipKey) {
              return false;
            }
            const ext = path.extname(entry.name).toLowerCase();
            if (ALREADY_COMPRESSED_EXTS.has(ext)) {
              const zipEntry: archiver.ZipEntryData = entry;
              zipEntry.store = true;
              return zipEntry;
            }
            return entry;
          });
        } else {
          const ext = path.extname(item.path).toLowerCase();
          const fileEntryData: archiver.ZipEntryData = {
            name: entryName,
            store: ALREADY_COMPRESSED_EXTS.has(ext),
          };
          archive.file(item.path, fileEntryData);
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

  protectedStagingKeys.add(outputZipKey);
  const [zipItem] = await inspectFilePaths([outputZipPath]);
  if (!zipItem) {
    throw new Error('生成 ZIP 归档失败');
  }

  return {
    ...zipItem,
    isZipResult: true,
  };
}
