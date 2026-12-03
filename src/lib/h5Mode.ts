/**
 * H5 嵌入模式判定 + H5 视图工具
 *
 * 设计原则：只对"能力受限的嵌入式 WebView"启用 H5 简化布局。
 * 独立浏览器（含华为/鸿蒙浏览器、Chrome、Safari）一律走主布局——
 * 主布局已做完整移动端适配，功能全量，不应被降级。
 *
 * 历史教训：此前把 HarmonyOS 加入 H5 判定，导致华为浏览器用户
 * 被路由到只读简化布局，看不到任何移动端改进。
 */

/** 是否处于嵌入式 WebView（微信 / 飞书），或通过 ?h5=1 显式指定 */
export function isH5Mode(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : '', search: string = typeof window !== 'undefined' ? window.location.search : ''): boolean {
  const u = ua.toLowerCase();
  const isWechat = u.includes('micromessenger');
  const isFeishu = u.includes('lark') || u.includes('feishu');
  let hasParam = false;
  try {
    hasParam = new URLSearchParams(search).get('h5') === '1';
  } catch { /* 非法 search 字符串忽略 */ }
  return isWechat || isFeishu || hasParam;
}

/**
 * 去除 HTML 标签，返回适合列表预览的纯文本。
 * 处理常见实体，压缩空白，按 maxLen 截断。
 */
export function stripHtml(html: string, maxLen = 80): string {
  if (!html) return '';
  let s = html
    // 块级标签转换为空格，避免"标题正文"粘连
    .replace(/<\/(p|div|h[1-6]|li|br|tr|section|article|blockquote)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    // 去除所有标签
    .replace(/<[^>]+>/g, '')
    // 常见实体
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // 数字实体
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    // 压缩空白
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > maxLen) s = s.slice(0, maxLen) + '…';
  return s;
}
