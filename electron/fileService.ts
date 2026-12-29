import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import archiver from 'archiver';
import { app, BrowserWindow, clipboard, nativeImage, type NativeImage } from 'electron';
import type {
  ClipboardPasteResult,
  ImageBufferResult,
  ImageOutputFormat,
  QuickLookData,
  SaveConvertedImagePayload,
  ShelfItem,
  TempArtifactKind,
} from '../src/types/shelf';
import { createShelfIcon } from './iconHelper';

const execFileAsync = promisify(execFile);

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico']);
const PROCESSABLE_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
};
const OUTPUT_EXT_BY_FORMAT: Record<ImageOutputFormat, string> = {
  jpeg: '.jpg',
  png: '.png',
  webp: '.webp',
};
const OPAQUE_PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.bmp']);
const STAGED_TEMP_EXTS = new Set(['.zip', '.png', '.jpg', '.jpeg', '.webp', '.pdf', '.txt']);
const MAX_PROCESSABLE_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_QUICK_LOOK_IMAGE_BYTES = 24 * 1024 * 1024;
const MAX_QUICK_LOOK_TEXT_BYTES = 32 * 1024;
const MAX_RENAMED_COPY_BYTES = 512 * 1024 * 1024;
const QUICK_LOOK_IMAGE_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};
const QUICK_LOOK_TEXT_EXTS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.jsonc',
  '.csv',
  '.tsv',
  '.log',
  '.xml',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.conf',
  '.cfg',
  '.env',
  '.gitignore',
  '.editorconfig',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.swift',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.less',
  '.vue',
  '.svelte',
  '.sql',
  '.sh',
  '.bash',
  '.zsh',
  '.bat',
  '.cmd',
  '.ps1',
]);
const QUICK_LOOK_TEXT_NAMES = new Set([
  'readme',
  'license',
  'dockerfile',
  'makefile',
  '.gitignore',
  '.env',
]);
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
const STALE_TEMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const INSPECT_CONCURRENCY = 6;
const STAT_BATCH_SIZE = 32;
const THUMB_SIZE = 96;
const DRAG_ICON_SIZE = 64;
const MAX_ASYNC_THUMB_BYTES = 25 * 1024 * 1024;
const MAX_SYNC_FALLBACK_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_SYNC_DRAG_DECODE_BYTES = 512 * 1024;
const PREVIEW_CACHE_LIMIT = 64;
const DRAG_ICON_CACHE_LIMIT = 32;

let cachedSingleDragIcon: NativeImage | null = null;
let cachedMultiDragIcon: NativeImage | null = null;

const previewCache = new Map<string, string>();
const dragIconCache = new Map<string, NativeImage>();
const protectedStagingKeys = new Set<string>();
const clipboardContentToPath = new Map<string, string>();

export function normalizePathKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return CASE_INSENSITIVE_FS ? resolved.toLowerCase() : resolved;
}

function resolveCanonicalPathSync(rawPath: string): string {
  const resolved = path.resolve(rawPath);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

async function resolveCanonicalPathAsync(rawPath: string): Promise<string> {
  const resolved = path.resolve(rawPath);
  try {
    return await fsp.realpath(resolved);
  } catch {
    return resolved;
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * Releases transient main-process thumbnail and drag-icon caches when DropShelf
 * sits collapsed in the background.
 */
export function trimFileServiceCaches(): void {
  previewCache.clear();
  dragIconCache.clear();

  for (const [key, filePath] of clipboardContentToPath.entries()) {
    if (!fs.existsSync(filePath)) {
      clipboardContentToPath.delete(key);
    }
  }
}

function rememberDragIcon(stableKey: string, thumb: NativeImage): void {
  try {
    if (dragIconCache.has(stableKey)) {
      dragIconCache.delete(stableKey);
    } else if (dragIconCache.size >= DRAG_ICON_CACHE_LIMIT) {
      const oldest = dragIconCache.keys().next().value;
      if (oldest !== undefined) dragIconCache.delete(oldest);
    }
    const icon =
      thumb.getSize().width > DRAG_ICON_SIZE
        ? thumb.resize({ width: DRAG_ICON_SIZE, height: DRAG_ICON_SIZE, quality: 'good' })
        : thumb;
    dragIconCache.set(stableKey, icon);
  } catch {
    // Ignore drag icon cache errors
  }
}

function getStagingDirPath(): string {
  return path.join(app.getPath('temp'), 'DropShelf');
}

async function ensureStagingDirAsync(): Promise<string> {
  const dir = getStagingDirPath();
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

function isInsideStagingDir(canonicalPath: string): boolean {
  const stagingKey = normalizePathKey(getStagingDirPath());
  const targetKey = normalizePathKey(canonicalPath);
  const prefix = stagingKey.endsWith(path.sep) ? stagingKey : `${stagingKey}${path.sep}`;
  return targetKey.startsWith(prefix);
}

function getRenamedCopiesDirPath(): string {
  return path.join(getStagingDirPath(), 'copies');
}

function isInsideRenamedCopiesDir(canonicalPath: string): boolean {
  const copiesKey = normalizePathKey(getRenamedCopiesDirPath());
  const targetKey = normalizePathKey(canonicalPath);
  const prefix = copiesKey.endsWith(path.sep) ? copiesKey : `${copiesKey}${path.sep}`;
  return targetKey.startsWith(prefix);
}

function detectTempArtifactKind(
  canonicalPath: string,
  ext: string
): TempArtifactKind | undefined {
  if (!isInsideStagingDir(canonicalPath)) {
    return undefined;
  }
  if (isInsideRenamedCopiesDir(canonicalPath)) {
    return 'renamed-copy';
  }
  if (!STAGED_TEMP_EXTS.has(ext)) {
    return undefined;
  }
  if (ext === '.zip') return 'zip';
  if (ext === '.pdf') return 'merged-pdf';
  if (ext === '.txt') return 'clipboard-text';
  if (ext === '.png') {
    const baseName = path.basename(canonicalPath);
    return baseName.startsWith('截图-') ? 'clipboard-image' : 'converted-image';
  }
  if (ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
    return 'converted-image';
  }
  return undefined;
}

function formatTimestamp(date = new Date()): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
    '-',
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0'),
  ].join('');
}

function sanitizeFileBaseName(rawName: string, stripExt?: string): string {
  let cleaned = rawName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '');

  if (stripExt && cleaned.toLowerCase().endsWith(stripExt.toLowerCase())) {
    cleaned = cleaned.slice(0, -stripExt.length).replace(/[. ]+$/g, '');
  }
  if (WIN_RESERVED_NAMES.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }
  return cleaned;
}

async function fileExistsAsync(targetPath: string): Promise<boolean> {
  try {
    await fsp.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function allocateUniqueStagingPathAsync(
  stagingDir: string,
  baseName: string,
  extWithDot: string
): Promise<string> {
  let candidate = path.join(stagingDir, `${baseName}${extWithDot}`);
  let counter = 2;
  while (await fileExistsAsync(candidate)) {
    candidate = path.join(stagingDir, `${baseName}-${counter}${extWithDot}`);
    counter++;
  }
  return candidate;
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
  stableKey: string,
  ext: string,
  fileSize: number,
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
        if (Math.min(width, height) >= 48) {
          thumb = cropAndResizeSquare(osThumb, THUMB_SIZE);
        }
      }
    } catch {
      // Fallback to bounded async buffer decoding below
    }
  }

  if ((!thumb || thumb.isEmpty()) && fileSize <= MAX_SYNC_FALLBACK_IMAGE_BYTES) {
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

  rememberDragIcon(stableKey, thumb);

  let dataUrl: string;
  if (OPAQUE_PHOTO_EXTS.has(ext)) {
    const jpegBuf = thumb.toJPEG(78);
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
    const canonical = await resolveCanonicalPathAsync(rawPath);
    const stat = await fsp.stat(canonical);
    const isDirectory = stat.isDirectory();
    const name = path.basename(canonical) || canonical;
    const ext = isDirectory ? '' : path.extname(canonical).toLowerCase();
    const stableKey = normalizePathKey(canonical);

    const tempKind = !isDirectory ? detectTempArtifactKind(canonical, ext) : undefined;
    if (tempKind) {
      protectedStagingKeys.add(stableKey);
      const now = new Date();
      fsp.utimes(canonical, now, now).catch(() => {});
    }

    const size = isDirectory
      ? await computeDirectorySizeBounded(canonical)
      : stat.size;

    let previewDataUrl: string | undefined;
    if (!isDirectory && IMAGE_EXTS.has(ext) && stat.size > 0 && stat.size <= MAX_ASYNC_THUMB_BYTES) {
      const cacheKey = `${stableKey}|${stat.size}|${Math.trunc(stat.mtimeMs)}`;
      previewDataUrl = await generateImagePreview(
        canonical,
        stableKey,
        ext,
        stat.size,
        cacheKey
      );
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
      ...(tempKind === 'zip' ? { isZipResult: true } : {}),
      ...(tempKind ? { tempKind } : {}),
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
    let processedByWorker = 0;
    while (cursor < uniqueRawPaths.length) {
      const idx = cursor++;
      orderedResults[idx] = await inspectSinglePath(uniqueRawPaths[idx]);
      processedByWorker++;
      // Periodically yield to keep sensor ticks & IPC responsive during 100+ file drops
      if (processedByWorker % 4 === 0) {
        await yieldToEventLoop();
      }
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

/**
 * Returns a drag badge icon in < 1ms without ever blocking the main thread
 * on synchronous multi-megabyte image decoding.
 */
export function getDragIconForPaths(filePaths: string[]): NativeImage {
  if (filePaths.length === 1) {
    const singlePath = filePaths[0];
    const ext = path.extname(singlePath).toLowerCase();
    if (IMAGE_EXTS.has(ext)) {
      const stableKey = normalizePathKey(singlePath);
      const cached = dragIconCache.get(stableKey);
      if (cached && !cached.isEmpty()) {
        return cached;
      }
      // Only decode synchronously on cache miss if the image file is tiny (<= 512 KB)
      try {
        const st = fs.statSync(singlePath);
        if (st.size > 0 && st.size <= MAX_SYNC_DRAG_DECODE_BYTES) {
          const img = nativeImage.createFromPath(singlePath);
          if (!img.isEmpty()) {
            const resized = cropAndResizeSquare(img, DRAG_ICON_SIZE);
            rememberDragIcon(stableKey, resized);
            return resized;
          }
        }
      } catch {
        // Fall through to default shelf drag icon
      }
    }
    if (!cachedSingleDragIcon) {
      cachedSingleDragIcon = createShelfIcon(DRAG_ICON_SIZE, false);
    }
    return cachedSingleDragIcon;
  }

  if (!cachedMultiDragIcon) {
    cachedMultiDragIcon = createShelfIcon(DRAG_ICON_SIZE, true);
  }
  return cachedMultiDragIcon;
}

/**
 * Cleans up temporary artifacts older than 24 hours from %TEMP%/DropShelf (and renamed copies),
 * skipping any artifact currently staged on the user's shelf.
 */
export async function cleanupStaleStagingArchives(): Promise<void> {
  try {
    const dir = getStagingDirPath();
    if (!(await fileExistsAsync(dir))) return;
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    const cutoff = Date.now() - STALE_TEMP_MAX_AGE_MS;

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!STAGED_TEMP_EXTS.has(ext)) continue;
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

    const copiesRoot = getRenamedCopiesDirPath();
    if (await fileExistsAsync(copiesRoot)) {
      const slotDirs = await fsp.readdir(copiesRoot, { withFileTypes: true });
      for (const slot of slotDirs) {
        if (!slot.isDirectory()) continue;
        const slotPath = path.join(copiesRoot, slot.name);
        try {
          const files = await fsp.readdir(slotPath, { withFileTypes: true });
          let remaining = 0;
          for (const f of files) {
            const fullPath = path.join(slotPath, f.name);
            if (!f.isFile()) {
              remaining++;
              continue;
            }
            if (protectedStagingKeys.has(normalizePathKey(fullPath))) {
              remaining++;
              continue;
            }
            const st = await fsp.stat(fullPath);
            if (st.mtimeMs < cutoff) {
              await fsp.unlink(fullPath);
            } else {
              remaining++;
            }
          }
          if (remaining === 0) {
            await fsp.rmdir(slotPath).catch(() => {});
          }
        } catch {
          // Ignore locked slot directories
        }
      }
    }
  } catch {
    // Ignore temp cleanup errors
  }
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function encodeXmlEntities(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function readClipboardFilePaths(): Promise<string[]> {
  const formats = clipboard.availableFormats();

  if (process.platform === 'darwin') {
    try {
      const plistBuf = clipboard.readBuffer('NSFilenamesPboardType');
      if (plistBuf && plistBuf.length > 0) {
        const xml = plistBuf.toString('utf8');
        const matches = Array.from(xml.matchAll(/<string>([^<]+)<\/string>/g));
        const extracted = matches
          .map((m) => decodeXmlEntities(m[1]).trim())
          .filter((p) => p && fs.existsSync(p));
        if (extracted.length > 0) return extracted;
      }
    } catch {
      // Fallback to public.file-url below
    }

    try {
      const rawUrl = clipboard.read('public.file-url').trim();
      if (rawUrl.startsWith('file://')) {
        const p = fileURLToPath(rawUrl);
        if (await fileExistsAsync(p)) return [p];
      }
    } catch {
      // Ignore malformed file URL
    }
  }

  if (process.platform === 'win32' && formats.includes('text/uri-list')) {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-STA',
          '-Command',
          'Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [System.Windows.Forms.Clipboard]::GetFileDropList() | ForEach-Object { $_ }',
        ],
        { timeout: 3000, windowsHide: true }
      );
      const paths = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((p) => p && fs.existsSync(p));
      if (paths.length > 0) return paths;
    } catch {
      // Fallback to FileNameW buffer below
    }

    try {
      const fnBuf = clipboard.readBuffer('FileNameW');
      if (fnBuf && fnBuf.length >= 2) {
        const decoded = fnBuf.toString('utf16le').split('\0')[0]?.trim();
        if (decoded && (await fileExistsAsync(decoded))) return [decoded];
      }
    } catch {
      // Ignore buffer read errors
    }
  }

  return [];
}

async function tryParseCopiedTextAsPathsAsync(trimmedText: string): Promise<string[]> {
  const lines = trimmedText
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^["']|["']$/g, '').trim())
    .filter(Boolean);

  if (lines.length === 0 || lines.length > 30) return [];

  const resolvedPaths: string[] = [];
  for (const candidate of lines) {
    if (candidate.startsWith('file://')) {
      try {
        const p = fileURLToPath(candidate);
        if (await fileExistsAsync(p)) {
          resolvedPaths.push(p);
          continue;
        }
      } catch {
        return [];
      }
    }
    if (path.isAbsolute(candidate) && (await fileExistsAsync(candidate))) {
      resolvedPaths.push(candidate);
    } else {
      return [];
    }
  }
  return resolvedPaths;
}

export async function pasteFromClipboard(): Promise<ClipboardPasteResult> {
  // 1. Copied files / folders from Explorer or Finder
  const filePaths = await readClipboardFilePaths();
  if (filePaths.length > 0) {
    const items = await inspectFilePaths(filePaths);
    if (items.length > 0) {
      return { ok: true, items, kind: 'files' };
    }
  }

  // 2. Screenshot / bitmap image on clipboard -> lossless PNG in staging directory
  try {
    const img = clipboard.readImage();
    if (!img.isEmpty()) {
      const pngBuf = img.toPNG();
      if (pngBuf.length > 0) {
        const digest = crypto.createHash('md5').update(pngBuf).digest('hex').slice(0, 12);
        const contentKey = `img:${digest}`;
        let targetPath = clipboardContentToPath.get(contentKey);

        if (!targetPath || !(await fileExistsAsync(targetPath))) {
          const stagingDir = await ensureStagingDirAsync();
          targetPath = await allocateUniqueStagingPathAsync(
            stagingDir,
            `截图-${formatTimestamp()}`,
            '.png'
          );
          await fsp.writeFile(targetPath, pngBuf);
          clipboardContentToPath.set(contentKey, targetPath);
        }

        protectedStagingKeys.add(normalizePathKey(targetPath));
        const [item] = await inspectFilePaths([targetPath]);
        if (item) {
          return {
            ok: true,
            items: [{ ...item, tempKind: 'clipboard-image' }],
            kind: 'image',
          };
        }
      }
    }
  } catch {
    // Fall through to text check
  }

  // 3. Text / code snippet (or copied "Copy as Path" file paths)
  const rawText = clipboard.readText();
  const trimmed = rawText.trim();
  if (trimmed.length > 0) {
    const copiedPaths = await tryParseCopiedTextAsPathsAsync(trimmed);
    if (copiedPaths.length > 0) {
      const items = await inspectFilePaths(copiedPaths);
      if (items.length > 0) {
        return { ok: true, items, kind: 'files' };
      }
    }

    const textBuf = Buffer.from(rawText, 'utf8');
    const digest = crypto.createHash('md5').update(textBuf).digest('hex').slice(0, 12);
    const contentKey = `txt:${digest}`;
    let targetPath = clipboardContentToPath.get(contentKey);

    if (!targetPath || !(await fileExistsAsync(targetPath))) {
      const stagingDir = await ensureStagingDirAsync();
      const firstLine =
        trimmed
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find(Boolean) || '';
      const rawPrefix = Array.from(firstLine).slice(0, 14).join('');
      const slug = sanitizeFileBaseName(rawPrefix);
      const baseName = slug ? `便签-${slug}` : `便签-${formatTimestamp()}`;

      targetPath = await allocateUniqueStagingPathAsync(stagingDir, baseName, '.txt');
      await fsp.writeFile(targetPath, textBuf);
      clipboardContentToPath.set(contentKey, targetPath);
    }

    protectedStagingKeys.add(normalizePathKey(targetPath));
    const [item] = await inspectFilePaths([targetPath]);
    if (item) {
      return {
        ok: true,
        items: [{ ...item, tempKind: 'clipboard-text' }],
        kind: 'text',
      };
    }
  }

  return {
    ok: false,
    items: [],
    kind: 'empty',
    error: '剪贴板为空，暂无可放入的文件、截图或文本',
  };
}

export async function copyFilesToClipboard(rawPaths: string[]): Promise<{
  ok: boolean;
  count: number;
  missingPaths: string[];
  error?: string;
}> {
  const requested = (Array.isArray(rawPaths) ? rawPaths : []).filter(Boolean);
  if (requested.length === 0) {
    return { ok: false, count: 0, missingPaths: [], error: '未选择任何文件' };
  }

  const existing: string[] = [];
  const missingPaths: string[] = [];
  const seen = new Set<string>();

  for (const p of requested) {
    if (!(await fileExistsAsync(p))) {
      missingPaths.push(p);
      continue;
    }
    const canonical = resolveCanonicalPathSync(p);
    const key = normalizePathKey(canonical);
    if (!seen.has(key)) {
      seen.add(key);
      existing.push(canonical);
    }
  }

  if (existing.length === 0) {
    return {
      ok: false,
      count: 0,
      missingPaths,
      error: '原文件已被移动或删除',
    };
  }

  try {
    const clipInternal = clipboard as Electron.Clipboard & {
      _writeFilesForTesting?: (files: string[]) => void;
    };

    if (typeof clipInternal._writeFilesForTesting === 'function') {
      clipInternal._writeFilesForTesting(existing);
      return { ok: true, count: existing.length, missingPaths };
    }

    if (process.platform === 'darwin') {
      const plistItems = existing
        .map((p) => `  <string>${encodeXmlEntities(p)}</string>`)
        .join('\n');
      const plist = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
        '<plist version="1.0">',
        '<array>',
        plistItems,
        '</array>',
        '</plist>',
      ].join('\n');
      clipboard.writeBuffer('NSFilenamesPboardType', Buffer.from(plist, 'utf8'));
      return { ok: true, count: existing.length, missingPaths };
    }

    if (process.platform === 'win32') {
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-STA',
          '-Command',
          'Add-Type -AssemblyName System.Windows.Forms; $list = New-Object System.Collections.Specialized.StringCollection; (ConvertFrom-Json $env:DROPSHELF_CLIP_PATHS) | ForEach-Object { [void]$list.Add($_) }; [System.Windows.Forms.Clipboard]::SetFileDropList($list)',
        ],
        {
          timeout: 3000,
          windowsHide: true,
          env: {
            ...process.env,
            DROPSHELF_CLIP_PATHS: JSON.stringify(existing),
          },
        }
      );
      return { ok: true, count: existing.length, missingPaths };
    }

    clipboard.writeText(existing.join('\n'));
    return { ok: true, count: existing.length, missingPaths };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      missingPaths,
      error: err instanceof Error ? err.message : '写入系统剪贴板失败',
    };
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

export async function packPathsToZip(
  filePaths: string[],
  customName?: string
): Promise<ShelfItem> {
  const existingInputs: Array<{ path: string; isDirectory: boolean }> = [];
  const seenRaw = new Set<string>();
  const seenCanonical = new Set<string>();

  for (const p of filePaths) {
    if (!p) continue;
    const rawKey = normalizePathKey(p);
    if (seenRaw.has(rawKey)) continue;
    seenRaw.add(rawKey);
    try {
      const canonical = await resolveCanonicalPathAsync(p);
      const canonicalKey = normalizePathKey(canonical);
      if (seenCanonical.has(canonicalKey)) continue;
      seenCanonical.add(canonicalKey);
      const st = await fsp.stat(canonical);
      existingInputs.push({ path: canonical, isDirectory: st.isDirectory() });
    } catch {
      // Skip missing files
    }
  }

  if (existingInputs.length === 0) {
    throw new Error('所选原文件已被移动或删除，无法归档');
  }

  const stagingDir = await ensureStagingDirAsync();
  const timestamp = formatTimestamp();

  let cleanBase = sanitizeFileBaseName(customName || '', '.zip');
  if (!cleanBase) {
    if (existingInputs.length === 1) {
      const single = existingInputs[0];
      const rawBase = single.isDirectory
        ? path.basename(single.path)
        : path.basename(single.path, path.extname(single.path)) || path.basename(single.path);
      cleanBase = sanitizeFileBaseName(`${rawBase}-归档`, '.zip') || `DropShelf-${timestamp}`;
    } else {
      cleanBase = `DropShelf-${timestamp}`;
    }
  }

  let outputZipPath = path.join(stagingDir, `${cleanBase}.zip`);
  const inputKeys = new Set(existingInputs.map((i) => normalizePathKey(i.path)));
  if (
    (await fileExistsAsync(outputZipPath)) ||
    inputKeys.has(normalizePathKey(outputZipPath))
  ) {
    outputZipPath = path.join(stagingDir, `${cleanBase}-${Date.now().toString().slice(-4)}.zip`);
  }

  const outputZipKey = normalizePathKey(outputZipPath);

  try {
    await new Promise<void>((resolve, reject) => {
      const output = fs.createWriteStream(outputZipPath, {
        highWaterMark: 256 * 1024,
      });
      const archive = archiver('zip', {
        // Level 4 runs ~2.5x faster than level 6 with <2% size difference while pre-compressed files use STORE
        zlib: { level: 4 },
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
    tempKind: 'zip',
  };
}

export async function readImageFileBuffer(rawPath: string): Promise<ImageBufferResult> {
  if (!rawPath || typeof rawPath !== 'string') {
    return { ok: false, error: '无效的图片路径' };
  }

  try {
    const canonical = await resolveCanonicalPathAsync(rawPath);
    const stat = await fsp.stat(canonical);
    if (!stat.isFile()) {
      return { ok: false, error: '所选项目不是图片文件' };
    }
    const ext = path.extname(canonical).toLowerCase();
    const mimeType = IMAGE_MIME_BY_EXT[ext];
    if (!PROCESSABLE_IMAGE_EXTS.has(ext) || !mimeType) {
      return { ok: false, error: `暂不支持转换 ${ext || '该'} 格式` };
    }
    if (stat.size <= 0) {
      return { ok: false, error: '图片文件为空' };
    }
    if (stat.size > MAX_PROCESSABLE_IMAGE_BYTES) {
      return { ok: false, error: '单张图片超过 50 MB 上限' };
    }

    const buf = await fsp.readFile(canonical);
    return {
      ok: true,
      bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      mimeType,
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return { ok: false, missing: true, error: '原图片已被移动或删除' };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : '读取图片失败',
    };
  }
}

export async function saveConvertedImageToStaging(
  payload: SaveConvertedImagePayload
): Promise<ShelfItem> {
  const extWithDot = OUTPUT_EXT_BY_FORMAT[payload.format];
  if (!extWithDot) {
    throw new Error('不支持的输出图片格式');
  }

  const rawBytes = payload.bytes instanceof Uint8Array
    ? payload.bytes
    : new Uint8Array(payload.bytes);
  if (rawBytes.byteLength === 0) {
    throw new Error('转换结果为空');
  }

  const stagingDir = await ensureStagingDirAsync();
  const origStem = path.basename(payload.sourcePath || '', path.extname(payload.sourcePath || ''));
  const cleanStem = sanitizeFileBaseName(origStem) || `图片-${formatTimestamp()}`;
  const cleanSuffix = payload.suffix ? sanitizeFileBaseName(payload.suffix) : '';
  const baseName = cleanSuffix ? `${cleanStem}${cleanSuffix}` : cleanStem;

  const outputPath = await allocateUniqueStagingPathAsync(stagingDir, baseName, extWithDot);
  await fsp.writeFile(outputPath, Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength));

  protectedStagingKeys.add(normalizePathKey(outputPath));
  const [item] = await inspectFilePaths([outputPath]);
  if (!item) {
    throw new Error('保存转换后的图片失败');
  }

  return {
    ...item,
    tempKind: 'converted-image',
  };
}

export async function mergeImagesToPdf(
  filePaths: string[],
  customName?: string
): Promise<ShelfItem> {
  const imagePaths: string[] = [];
  const seen = new Set<string>();

  for (const p of filePaths) {
    if (!p) continue;
    try {
      const canonical = await resolveCanonicalPathAsync(p);
      const key = normalizePathKey(canonical);
      if (seen.has(key)) continue;
      seen.add(key);

      const stat = await fsp.stat(canonical);
      if (!stat.isFile()) continue;
      const ext = path.extname(canonical).toLowerCase();
      if (!PROCESSABLE_IMAGE_EXTS.has(ext)) continue;
      imagePaths.push(canonical);
    } catch {
      // Skip missing or unreadable paths
    }
  }

  if (imagePaths.length === 0) {
    throw new Error('没有可用于合并的有效图片');
  }

  const stagingDir = await ensureStagingDirAsync();
  let cleanBase = sanitizeFileBaseName(customName || '', '.pdf');
  if (!cleanBase) {
    if (imagePaths.length === 1) {
      const stem = path.basename(imagePaths[0], path.extname(imagePaths[0]));
      cleanBase = sanitizeFileBaseName(stem, '.pdf') || `DropShelf-${formatTimestamp()}`;
    } else {
      cleanBase = `DropShelf-合并-${formatTimestamp()}`;
    }
  }

  const outputPdfPath = await allocateUniqueStagingPathAsync(stagingDir, cleanBase, '.pdf');
  const tempHtmlPath = path.join(stagingDir, `.pdf-build-${crypto.randomUUID()}.html`);

  const pageBlocks = imagePaths
    .map((imgPath) => {
      const fileUrl = encodeXmlEntities(pathToFileURL(imgPath).href);
      return `<div class="page"><img src="${fileUrl}" alt="" /></div>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
  }
  .page {
    width: 210mm;
    height: 297mm;
    padding: 10mm;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
  }
  .page:last-child {
    page-break-after: auto;
    break-after: auto;
  }
  .page img {
    max-width: 100%;
    max-height: 100%;
    width: auto;
    height: auto;
    object-fit: contain;
    display: block;
  }
</style>
</head>
<body>
${pageBlocks}
</body>
</html>`;

  let printWin: BrowserWindow | null = null;
  try {
    await fsp.writeFile(tempHtmlPath, html, 'utf8');

    printWin = new BrowserWindow({
      show: false,
      width: 794,
      height: 1123,
      backgroundColor: '#ffffff',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false,
      },
    });

    await printWin.loadFile(tempHtmlPath);

    const pdfBuffer = await printWin.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      preferCSSPageSize: true,
    });

    await fsp.writeFile(outputPdfPath, pdfBuffer);
  } catch (err) {
    try {
      if (fs.existsSync(outputPdfPath)) fs.unlinkSync(outputPdfPath);
    } catch {
      // Ignore cleanup errors
    }
    throw err instanceof Error ? err : new Error('合并 PDF 失败');
  } finally {
    if (printWin && !printWin.isDestroyed()) {
      printWin.destroy();
    }
    fsp.unlink(tempHtmlPath).catch(() => {});
  }

  protectedStagingKeys.add(normalizePathKey(outputPdfPath));
  const [pdfItem] = await inspectFilePaths([outputPdfPath]);
  if (!pdfItem) {
    throw new Error('生成 PDF 文档失败');
  }

  return {
    ...pdfItem,
    tempKind: 'merged-pdf',
  };
}

export async function createRenamedCopyInStaging(
  rawSourcePath: string,
  rawNewName: string
): Promise<ShelfItem> {
  if (!rawSourcePath || typeof rawSourcePath !== 'string') {
    throw new Error('无效的原文件路径');
  }

  const canonical = await resolveCanonicalPathAsync(rawSourcePath);
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(canonical);
  } catch {
    throw new Error('原文件已被移动或删除');
  }

  if (stat.isDirectory()) {
    throw new Error('文件夹暂不支持生成重命名副本，可先归档为 ZIP');
  }
  if (stat.size > MAX_RENAMED_COPY_BYTES) {
    throw new Error('文件超过 512 MB 上限，建议在文件夹中直接重命名');
  }

  const origExt = path.extname(canonical);
  const cleanStem = sanitizeFileBaseName(rawNewName || '', origExt);
  if (!cleanStem) {
    throw new Error('请输入有效的新名称');
  }

  const finalFileName = `${cleanStem}${origExt}`;
  const copiesRoot = getRenamedCopiesDirPath();
  await fsp.mkdir(copiesRoot, { recursive: true });

  let slotDir = '';
  for (let attempt = 0; attempt < 8; attempt++) {
    const token = crypto.randomBytes(4).toString('hex');
    const candidateDir = path.join(copiesRoot, token);
    if (!(await fileExistsAsync(candidateDir))) {
      slotDir = candidateDir;
      break;
    }
  }
  if (!slotDir) {
    slotDir = path.join(copiesRoot, `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`);
  }

  await fsp.mkdir(slotDir, { recursive: true });
  const outputPath = path.join(slotDir, finalFileName);
  await fsp.copyFile(canonical, outputPath);
  const now = new Date();
  await fsp.utimes(outputPath, now, now).catch(() => {});

  protectedStagingKeys.add(normalizePathKey(outputPath));
  const [item] = await inspectFilePaths([outputPath]);
  if (!item) {
    throw new Error('生成重命名副本失败');
  }

  return {
    ...item,
    tempKind: 'renamed-copy',
  };
}

export async function readQuickLookPreview(rawPath: string): Promise<QuickLookData> {
  if (!rawPath || typeof rawPath !== 'string') {
    return {
      ok: false,
      kind: 'info',
      name: '',
      path: '',
      ext: '',
      size: 0,
      mtimeMs: 0,
      isDirectory: false,
      error: '无效的文件路径',
    };
  }

  let canonical: string;
  let stat: fs.Stats;
  try {
    canonical = await resolveCanonicalPathAsync(rawPath);
    stat = await fsp.stat(canonical);
  } catch (err) {
    const missing = (err as NodeJS.ErrnoException)?.code === 'ENOENT';
    return {
      ok: false,
      missing,
      kind: 'info',
      name: path.basename(rawPath),
      path: rawPath,
      ext: path.extname(rawPath).toLowerCase(),
      size: 0,
      mtimeMs: 0,
      isDirectory: false,
      error: missing ? '原文件已被移动或删除' : '无法读取该文件',
    };
  }

  const name = path.basename(canonical) || canonical;
  const isDirectory = stat.isDirectory();
  const ext = isDirectory ? '' : path.extname(canonical).toLowerCase();

  if (isDirectory) {
    let childCount: number | undefined;
    try {
      const entries = await fsp.readdir(canonical);
      childCount = entries.length;
    } catch {
      // Ignore restricted directory listing errors
    }
    return {
      ok: true,
      kind: 'info',
      name,
      path: canonical,
      ext: '',
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      isDirectory: true,
      childCount,
    };
  }

  const imageMime = QUICK_LOOK_IMAGE_MIMES[ext];
  if (imageMime && stat.size > 0 && stat.size <= MAX_QUICK_LOOK_IMAGE_BYTES) {
    try {
      const buf = await fsp.readFile(canonical);
      return {
        ok: true,
        kind: 'image',
        name,
        path: canonical,
        ext,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        isDirectory: false,
        mimeType: imageMime,
        imageBytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      };
    } catch {
      // Fall through to info card
    }
  }

  const lowerName = name.toLowerCase();
  const isTextCandidate =
    QUICK_LOOK_TEXT_EXTS.has(ext) ||
    QUICK_LOOK_TEXT_NAMES.has(lowerName) ||
    (!ext && stat.size > 0 && stat.size <= MAX_QUICK_LOOK_TEXT_BYTES);

  if (isTextCandidate && stat.size >= 0) {
    if (stat.size === 0) {
      return {
        ok: true,
        kind: 'text',
        name,
        path: canonical,
        ext,
        size: 0,
        mtimeMs: stat.mtimeMs,
        isDirectory: false,
        textContent: '',
        truncated: false,
      };
    }

    const toRead = Math.min(stat.size, MAX_QUICK_LOOK_TEXT_BYTES);
    let fh: fsp.FileHandle | null = null;
    try {
      fh = await fsp.open(canonical, 'r');
      const buf = Buffer.allocUnsafe(toRead);
      const { bytesRead } = await fh.read(buf, 0, toRead, 0);
      const slice = buf.subarray(0, bytesRead);

      const hasUtf16LeBom = bytesRead >= 2 && slice[0] === 0xff && slice[1] === 0xfe;
      const hasUtf16BeBom = bytesRead >= 2 && slice[0] === 0xfe && slice[1] === 0xff;

      let looksBinary = false;
      if (!hasUtf16LeBom && !hasUtf16BeBom) {
        const probeLen = Math.min(bytesRead, 2048);
        for (let i = 0; i < probeLen; i++) {
          if (slice[i] === 0x00) {
            looksBinary = true;
            break;
          }
        }
      }

      if (!looksBinary) {
        const encoding = hasUtf16LeBom
          ? 'utf-16le'
          : hasUtf16BeBom
            ? 'utf-16be'
            : 'utf-8';
        let textContent = new TextDecoder(encoding, { fatal: false }).decode(slice);
        const truncated = stat.size > bytesRead;
        if (truncated && textContent.endsWith('\uFFFD')) {
          textContent = textContent.slice(0, -1);
        }
        return {
          ok: true,
          kind: 'text',
          name,
          path: canonical,
          ext,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          isDirectory: false,
          textContent,
          truncated,
        };
      }
    } catch {
      // Fall through to info card
    } finally {
      if (fh) {
        await fh.close().catch(() => {});
      }
    }
  }

  return {
    ok: true,
    kind: 'info',
    name,
    path: canonical,
    ext,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    isDirectory: false,
  };
}
