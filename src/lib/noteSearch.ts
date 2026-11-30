/**
 * noteSearch — 笔记搜索纯逻辑（P1-6）
 * 修复历史缺陷：旧搜索对 HTML 源码做 contains 匹配（搜 "span" 会命中所有笔记、
 * 搜中文可能命中标签属性）。改为剥离 HTML 后对纯文本匹配。
 */

/** HTML → 纯文本（DOMParser 优先，正则兜底） */
export function htmlToText(html: string): string {
  if (!html) return '';
  try {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
    }
  } catch { /* fallthrough */ }
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}

/** 标题+纯文本联合命中（大小写不敏感） */
export function noteMatchesQuery(title: string, plainText: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${title}\n${plainText}`.toLowerCase();
  return hay.includes(q);
}

/** 生成命中片段（前后文 + 命中词），用于列表高亮 */
export function matchSnippet(plainText: string, query: string, radius = 24): { before: string; hit: string; after: string } | null {
  const q = query.trim();
  if (!q) return null;
  const lower = plainText.toLowerCase();
  const idx = lower.indexOf(q.toLowerCase());
  if (idx === -1) return null;
  const start = Math.max(0, idx - radius);
  const end = Math.min(plainText.length, idx + q.length + radius);
  return {
    before: (start > 0 ? '…' : '') + plainText.slice(start, idx),
    hit: plainText.slice(idx, idx + q.length),
    after: plainText.slice(idx + q.length, end) + (end < plainText.length ? '…' : ''),
  };
}

/** 从 HTML 提取大纲（h1-h3），用于笔记内导航 */
export function extractOutline(html: string): { level: number; text: string }[] {
  if (!html) return [];
  const out: { level: number; text: string }[] = [];
  const re = /<h([1-3])(?:\s[^>]*)?>([\s\S]*?)<\/h\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const text = htmlToText(m[2]);
    if (text) out.push({ level: Number.parseInt(m[1], 10), text });
  }
  return out;
}

/** 从 HTML 提取标记名（span[data-note-mark]），用于 tags 同步 */
export function extractMarkNames(html: string): string[] {
  if (!html) return [];
  const out: string[] = [];
  const re = /<span[^>]*data-note-mark="([^"]+)"[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push(m[1]);
  return [...new Set(out)];
}
