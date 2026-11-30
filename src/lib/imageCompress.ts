/**
 * imageCompress — 图片压缩转 base64（P2-7）
 * 线上无 Storage bucket（探测确认），图片以 canvas 压缩后的 base64 内嵌笔记内容。
 * 上限：压缩后 ≤150KB / 最长边 ≤1000px —— 防止撑爆 localStorage 4MB 状态阈值。
 */

const MAX_BYTES = 150 * 1024;
const MAX_DIM = 1000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image decode failed'));
    img.src = dataUrl;
  });
}

/** 判断是否无需压缩（小图直接内嵌） */
function isSmallEnough(file: File): boolean {
  return file.size > 0 && file.size <= 60 * 1024;
}

export async function compressImageToDataUrl(file: File): Promise<string | null> {
  if (!file || !file.type.startsWith('image/')) return null;
  try {
    const original = await readFileAsDataUrl(file);
    if (isSmallEnough(file) && file.type === 'image/png') return original;

    const img = await loadImage(original);
    let { width, height } = img;
    if (!width || !height) return original;
    if (Math.max(width, height) > MAX_DIM) {
      const scale = MAX_DIM / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height); // jpeg 无透明通道，白底
    ctx.drawImage(img, 0, 0, width, height);
    let out = canvas.toDataURL('image/jpeg', 0.75);
    if (out.length > MAX_BYTES * 1.37) out = canvas.toDataURL('image/jpeg', 0.5); // base64 膨胀 ~37%
    return out;
  } catch {
    return null;
  }
}
