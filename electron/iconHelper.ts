import zlib from 'node:zlib';
import { nativeImage, NativeImage } from 'electron';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaToPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // No filter
    Buffer.from(rgba.buffer, y * width * 4, width * 4).copy(raw, y * stride + 1);
  }

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function insideRoundedRect(x: number, y: number, w: number, h: number, r: number): boolean {
  const cx = Math.max(r, Math.min(w - 1 - r, x));
  const cy = Math.max(r, Math.min(h - 1 - r, y));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/**
 * Generates a crisp rounded gradient icon representing DropShelf (tray & drag badge).
 */
export function createShelfIcon(size = 64, isStack = false): NativeImage {
  const rgba = new Uint8Array(size * size * 4);
  const pad = Math.round(size * 0.08);
  const radius = Math.round(size * 0.24);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const bx = x - pad;
      const by = y - pad;
      const bw = size - pad * 2;
      const bh = size - pad * 2;

      if (bx >= 0 && bx < bw && by >= 0 && by < bh && insideRoundedRect(bx, by, bw, bh, radius)) {
        const t = by / bh;
        // Apple macOS System Blue (#32A0FF -> #0066E0) vertical satin gradient
        let r = Math.round(50 + (0 - 50) * t);
        let g = Math.round(160 + (102 - 160) * t);
        let b = Math.round(255 + (224 - 255) * t);

        // Inner white shelf tray symbol
        const nx = bx / bw;
        const ny = by / bh;
        const isTrayBase =
          nx >= 0.22 && nx <= 0.78 && ny >= 0.62 && ny <= 0.74;
        const isTrayWalls =
          ((nx >= 0.22 && nx <= 0.32) || (nx >= 0.68 && nx <= 0.78)) &&
          ny >= 0.48 &&
          ny <= 0.74;
        const isArrowStem =
          nx >= 0.45 && nx <= 0.55 && ny >= 0.23 && ny <= 0.52;
        const isArrowHead =
          ny >= 0.40 &&
          ny <= 0.55 &&
          Math.abs(nx - 0.5) <= (0.56 - ny) * 1.15;

        const isStackLine =
          isStack && nx >= 0.28 && nx <= 0.72 && ny >= 0.16 && ny <= 0.21;

        if (isTrayBase || isTrayWalls || isArrowStem || isArrowHead || isStackLine) {
          r = 255;
          g = 255;
          b = 255;
        }

        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = 245;
      }
    }
  }

  const png = encodeRgbaToPng(size, size, rgba);
  return nativeImage.createFromBuffer(png);
}
