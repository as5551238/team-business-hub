/**
 * 质量问题库 · 照片处理
 *
 * 项目没有文件存储服务，照片压缩后以 base64 存进记录，所以要尽量小：
 * 长边不超过 1000 像素，每张尽量控制在 120KB 以内，每条记录最多 4 张。
 */
import { QCASE_MAX_PHOTOS } from './qualityCase';

/** 长边上限（像素） */
export const QCASE_PHOTO_MAX_EDGE = 1000;
/** 单张照片的目标大小 */
export const QCASE_PHOTO_TARGET_BYTES = 120 * 1024;
/** 单张照片能接受的最大大小 */
export const QCASE_PHOTO_LIMIT_BYTES = 160 * 1024;
/** 每条记录所有照片加起来的上限 */
export const QCASE_PHOTO_TOTAL_LIMIT_BYTES = 560 * 1024;
/** 超过这个大小的原图不处理（避免手机内存吃紧） */
export const QCASE_PHOTO_SOURCE_LIMIT_BYTES = 20 * 1024 * 1024;
/** 小于这个大小的原图直接使用，不再压缩（保留截图、示意图的清晰度） */
const QCASE_KEEP_ORIGINAL_BYTES = 40 * 1024;
const LOAD_TIMEOUT_MS = 15000;
const QUALITIES = [0.78, 0.62, 0.48, 0.38];

export function isImageDataUrl(s: string): boolean {
  return typeof s === 'string' && s.startsWith('data:image/');
}

/** base64 图片解码后的大小（字节） */
export function dataUrlSize(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const b64 = dataUrl.slice(comma + 1);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor(b64.length * 3 / 4) - pad);
}

/** 照片数量或总大小超出上限时返回提示文字，否则返回 null */
export function photoBudgetError(existing: readonly string[], addingBytes: number): string | null {
  if (existing.length >= QCASE_MAX_PHOTOS) return `每条记录最多 ${QCASE_MAX_PHOTOS} 张照片，请先删除部分照片`;
  const total = existing.reduce((sum, p) => sum + dataUrlSize(p), 0) + Math.max(0, addingBytes);
  if (total > QCASE_PHOTO_TOTAL_LIMIT_BYTES) return '照片总大小超过上限，请删除部分照片或换一张更小的';
  return null;
}

export type PhotoCompressResult = { ok: true; dataUrl: string } | { ok: false; error: string };

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === 'string' ? r.result : '');
    r.onerror = () => reject(r.error || new Error('read failed'));
    r.readAsDataURL(file);
  });
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const timer = setTimeout(() => { URL.revokeObjectURL(url); reject(new Error('image load timeout')); }, LOAD_TIMEOUT_MS);
    img.onload = () => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { clearTimeout(timer); URL.revokeObjectURL(url); reject(new Error('image decode failed')); };
    img.src = url;
  });
}

function drawJpeg(img: HTMLImageElement, width: number, height: number, quality: number): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff'; // jpeg 没有透明通道，用白底
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

/** 把一张图片压缩成适合存进记录的 base64 文本 */
export async function compressQualityPhoto(file: File): Promise<PhotoCompressResult> {
  if (!file || !file.type.startsWith('image/')) return { ok: false, error: '只能添加图片文件' };
  if (file.size > QCASE_PHOTO_SOURCE_LIMIT_BYTES) return { ok: false, error: '这张照片超过 20MB，请换一张或先压缩' };
  if (typeof document === 'undefined') return { ok: false, error: '当前环境无法处理照片' };
  try {
    if (file.size <= QCASE_KEEP_ORIGINAL_BYTES) return { ok: true, dataUrl: await readFileAsDataUrl(file) };
    const img = await loadImage(file);
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (!width || !height) return { ok: false, error: '这张照片无法读取，请换一张试试' };
    const scale = Math.min(1, QCASE_PHOTO_MAX_EDGE / Math.max(width, height));
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));

    let smallest = '';
    for (let round = 0; round < 6; round++) {
      for (const q of QUALITIES) {
        const out = drawJpeg(img, width, height, q);
        if (!out) return { ok: false, error: '当前环境无法压缩照片' };
        if (dataUrlSize(out) <= QCASE_PHOTO_TARGET_BYTES) return { ok: true, dataUrl: out };
        smallest = out;
      }
      // 降低画质仍然偏大：缩小尺寸后再试
      width = Math.max(1, Math.round(width * 0.8));
      height = Math.max(1, Math.round(height * 0.8));
    }
    if (smallest && dataUrlSize(smallest) <= QCASE_PHOTO_LIMIT_BYTES) return { ok: true, dataUrl: smallest };
    return { ok: false, error: '这张照片压缩后仍然过大，请换一张' };
  } catch {
    return { ok: false, error: '这张照片无法读取，请换一张试试' };
  }
}
