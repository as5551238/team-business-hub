import { describe, it, expect } from 'vitest';
import { compressQualityPhoto, dataUrlSize, isImageDataUrl, photoBudgetError, QCASE_PHOTO_TOTAL_LIMIT_BYTES } from './qualityCasePhoto';

/** 造一张指定字节数的 base64 图片文本 */
function fakePhoto(bytes: number): string {
  const b64 = 'A'.repeat(Math.ceil(bytes / 3) * 4);
  const rem = bytes % 3;
  const padded = rem === 1 ? `${b64.slice(0, -2)}==` : rem === 2 ? `${b64.slice(0, -1)}=` : b64;
  return `data:image/jpeg;base64,${padded}`;
}

describe('质量问题库：照片大小与数量', () => {
  it('计算 base64 图片解码后的大小', () => {
    // 4 个 base64 字符 = 3 字节
    expect(dataUrlSize('data:image/jpeg;base64,AAAA')).toBe(3);
    expect(dataUrlSize('data:image/jpeg;base64,AAA=')).toBe(2);
    expect(dataUrlSize('data:image/jpeg;base64,AA==')).toBe(1);
    expect(dataUrlSize('')).toBe(0);
    expect(dataUrlSize('不是图片')).toBe(0);
  });

  it('只有以 data:image/ 开头的才算图片', () => {
    expect(isImageDataUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(isImageDataUrl('data:text/plain;base64,AAAA')).toBe(false);
    expect(isImageDataUrl('https://x/a.png')).toBe(false);
  });

  it('每条记录最多 4 张，超出时给出提示', () => {
    const four = [fakePhoto(1000), fakePhoto(1000), fakePhoto(1000), fakePhoto(1000)];
    expect(photoBudgetError(four, 500)).toBe('每条记录最多 4 张照片，请先删除部分照片');
    expect(photoBudgetError(four.slice(0, 3), 500)).toBeNull();
  });

  it('照片总大小超过上限时给出提示', () => {
    const each = Math.floor(QCASE_PHOTO_TOTAL_LIMIT_BYTES / 3);
    const near = [fakePhoto(each), fakePhoto(each), fakePhoto(each)];
    expect(dataUrlSize(fakePhoto(each))).toBe(each);
    expect(photoBudgetError(near, 2)).toBeNull();
    expect(photoBudgetError(near, 3)).toBe('照片总大小超过上限，请删除部分照片或换一张更小的');
  });
});

describe('质量问题库：照片压缩', () => {
  it('不是图片的文件直接拒绝', async () => {
    const r = await compressQualityPhoto(new File(['hello'], 'a.txt', { type: 'text/plain' }));
    expect(r).toEqual({ ok: false, error: '只能添加图片文件' });
  });

  it('很小的图片原样保留', async () => {
    const r = await compressQualityPhoto(new File(['tiny'], 'a.png', { type: 'image/png' }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('图片读不出来时返回提示，不抛错', async () => {
    const big = 'x'.repeat(60 * 1024);
    const r = await compressQualityPhoto(new File([big], 'a.jpg', { type: 'image/jpeg' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.length).toBeGreaterThan(0);
  });
});
