import type {
  ImageCompressionPreset,
  ImageOutputFormat,
  ShelfItem,
} from '../types/shelf';

export const PROCESSABLE_IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
]);

export function isProcessableImage(item: ShelfItem): boolean {
  return !item.isDirectory && PROCESSABLE_IMAGE_EXTS.has(item.ext.toLowerCase());
}

export interface ImagePresetMeta {
  label: string;
  hint: string;
  quality: number;
  maxDimension: number; // 0 = keep original dimensions
  suffix: string;
}

export const IMAGE_PRESET_CONFIG: Record<ImageCompressionPreset, ImagePresetMeta> = {
  high: {
    label: '高清',
    hint: '原尺寸 · 高画质',
    quality: 0.92,
    maxDimension: 0,
    suffix: '',
  },
  balanced: {
    label: '均衡',
    hint: '≤1920px · 80% 画质',
    quality: 0.8,
    maxDimension: 1920,
    suffix: '-压缩',
  },
  compact: {
    label: '紧凑',
    hint: '≤1280px · 65% 画质',
    quality: 0.65,
    maxDimension: 1280,
    suffix: '-瘦身',
  },
};

export const OUTPUT_MIME_BY_FORMAT: Record<ImageOutputFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export const OUTPUT_LABEL_BY_FORMAT: Record<ImageOutputFormat, string> = {
  jpeg: 'JPG',
  png: 'PNG',
  webp: 'WebP',
};

async function encodeCanvasToBlob(
  canvas: OffscreenCanvas | HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob(
      mimeType === 'image/png' ? { type: mimeType } : { type: mimeType, quality }
    );
  }

  return new Promise<Blob>((resolve, reject) => {
    (canvas as HTMLCanvasElement).toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('图片编码失败'));
      },
      mimeType,
      mimeType === 'image/png' ? undefined : quality
    );
  });
}

/**
 * Decodes, optionally downscales, and re-encodes an image locally using Chromium's
 * native image pipeline without any external binary dependencies.
 */
export async function convertImageBytes(
  sourceBytes: Uint8Array,
  sourceMime: string,
  format: ImageOutputFormat,
  preset: ImageCompressionPreset
): Promise<Uint8Array> {
  const { quality, maxDimension } = IMAGE_PRESET_CONFIG[preset];
  const outputMime = OUTPUT_MIME_BY_FORMAT[format];

  const copiedBuffer = new ArrayBuffer(sourceBytes.byteLength);
  new Uint8Array(copiedBuffer).set(sourceBytes);
  const inputBlob = new Blob([copiedBuffer], { type: sourceMime });

  const bitmap = await createImageBitmap(inputBlob);
  try {
    let targetW = bitmap.width;
    let targetH = bitmap.height;

    if (maxDimension > 0) {
      const longestEdge = Math.max(targetW, targetH);
      if (longestEdge > maxDimension) {
        const scale = maxDimension / longestEdge;
        targetW = Math.max(1, Math.round(targetW * scale));
        targetH = Math.max(1, Math.round(targetH * scale));
      }
    }

    const canvas: OffscreenCanvas | HTMLCanvasElement =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(targetW, targetH)
        : Object.assign(document.createElement('canvas'), {
            width: targetW,
            height: targetH,
          });

    const ctx = canvas.getContext('2d') as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null;
    if (!ctx) {
      throw new Error('无法初始化图像画布');
    }

    // Fill crisp white canvas behind JPEG output so transparent PNG/WebP doesn't turn black
    if (format === 'jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const outBlob = await encodeCanvasToBlob(canvas, outputMime, quality);
    const outBuffer = await outBlob.arrayBuffer();
    return new Uint8Array(outBuffer);
  } finally {
    bitmap.close();
  }
}
