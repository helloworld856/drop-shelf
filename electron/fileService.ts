import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import archiver from 'archiver';
import { app, nativeImage, NativeImage } from 'electron';
import type { ShelfItem } from '../src/types/shelf';
import { createShelfIcon } from './iconHelper';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico']);

let cachedSingleDragIcon: NativeImage | null = null;
let cachedMultiDragIcon: NativeImage | null = null;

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
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== '.git') {
            queue.push(full);
          }
        } else if (entry.isFile()) {
          const st = await fsp.stat(full);
          total += st.size;
        }
      }
    } catch {
      // Ignore permission errors on restricted subfolders
    }
  }
  return total;
}

export async function inspectFilePaths(filePaths: string[]): Promise<ShelfItem[]> {
  const results: ShelfItem[] = [];
  const uniquePaths = Array.from(new Set(filePaths.filter(Boolean)));

  for (const rawPath of uniquePaths) {
    try {
      const normalized = path.resolve(rawPath);
      const stat = await fsp.stat(normalized);
      const isDirectory = stat.isDirectory();
      const name = path.basename(normalized);
      const ext = isDirectory ? '' : path.extname(normalized).toLowerCase();
      const size = isDirectory
        ? await computeDirectorySizeBounded(normalized)
        : stat.size;

      let previewDataUrl: string | undefined;
      if (!isDirectory && IMAGE_EXTS.has(ext) && stat.size <= 15 * 1024 * 1024) {
        try {
          const img = nativeImage.createFromPath(normalized);
          if (!img.isEmpty()) {
            const thumb = img.resize({ width: 96, quality: 'good' });
            previewDataUrl = thumb.toDataURL();
          }
        } catch {
          // Fallback to generic icon
        }
      }

      results.push({
        id: crypto.createHash('md5').update(normalized).digest('hex').slice(0, 12),
        name,
        path: normalized,
        size,
        isDirectory,
        ext,
        previewDataUrl,
        addedAt: Date.now(),
      });
    } catch {
      // Skip non-existent or inaccessible paths
    }
  }

  return results;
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
        // Ignore and use default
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

function deduplicateEntryName(baseName: string, usedNames: Set<string>): string {
  if (!usedNames.has(baseName.toLowerCase())) {
    usedNames.add(baseName.toLowerCase());
    return baseName;
  }
  const ext = path.extname(baseName);
  const stem = baseName.slice(0, baseName.length - ext.length);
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
  if (filePaths.length === 0) {
    throw new Error('没有可打包的文件');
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

  let cleanBase = (customName || '').trim().replace(/[<>:"/\\|?*]+/g, '_');
  if (!cleanBase) {
    if (filePaths.length === 1) {
      const singleBase = path.basename(filePaths[0], path.extname(filePaths[0]));
      cleanBase = `${singleBase}-打包`;
    } else {
      cleanBase = `DropShelf-${timestamp}`;
    }
  }
  if (cleanBase.toLowerCase().endsWith('.zip')) {
    cleanBase = cleanBase.slice(0, -4);
  }

  let outputZipPath = path.join(stagingDir, `${cleanBase}.zip`);
  if (fs.existsSync(outputZipPath)) {
    outputZipPath = path.join(stagingDir, `${cleanBase}-${Date.now().toString().slice(-4)}.zip`);
  }

  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(outputZipPath);
    const archive = archiver('zip', { zlib: { level: 6 } });

    output.on('close', () => resolve());
    output.on('error', (err) => reject(err));
    archive.on('error', (err) => reject(err));

    archive.pipe(output);

    const usedNames = new Set<string>();
    for (const itemPath of filePaths) {
      if (!fs.existsSync(itemPath)) continue;
      // Avoid zipping the output zip into itself
      if (path.resolve(itemPath) === path.resolve(outputZipPath)) continue;

      const stat = fs.statSync(itemPath);
      const entryName = deduplicateEntryName(path.basename(itemPath), usedNames);

      if (stat.isDirectory()) {
        archive.directory(itemPath, entryName);
      } else {
        archive.file(itemPath, { name: entryName });
      }
    }

    archive.finalize();
  });

  const [zipItem] = await inspectFilePaths([outputZipPath]);
  if (!zipItem) {
    throw new Error('生成 ZIP 文件失败');
  }

  return {
    ...zipItem,
    isZipResult: true,
  };
}
