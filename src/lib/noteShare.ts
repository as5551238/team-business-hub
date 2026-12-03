/**
 * 笔记分享纯函数（P0 分享通道修复，2026-12-02）
 *
 * 背景：原「分享到微信好友」走 weixin://dl/business scheme——它是微信企业浏览器
 * deeplink 而非"发好友"接口，桌面浏览器无协议 handler 时 window.open 被静默拦截
 * （即"无法分享"的根因）。微信官方无公开的网页直接发好友 scheme。
 *
 * 正确路径：navigator.share（Web Share API）唤起系统分享面板——
 * 移动端面板含微信/QQ等已装应用→选好友发送；桌面 Chrome/Safari 弹系统面板（邮件/信息）。
 * 降级链：navigator.share 不可用 → mailto 邮件 → 复制内容。
 */

import type { Note } from '@/types';

const SIGNATURE = '——来自团队业务中台·笔记';

/** HTML → 纯文本（与既有分享逻辑一致的剥离规则 + 段落间换行） */
export function htmlToShareText(html: string): string {
  return (html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 分享正文：标题 + 纯文本正文（截断 maxLen）+ 署名 */
export function buildShareText(note: Pick<Note, 'title' | 'content'>, maxLen = 500): string {
  const body = htmlToShareText(note.content || '');
  const truncated = body.length > maxLen ? `${body.slice(0, maxLen)}...` : body;
  return `📝 ${note.title || '无标题'}\n\n${truncated}\n\n${SIGNATURE}`;
}

/** 邮件分享：mailto URL（body 放宽到 2000 字，邮件客户端可承载更长内容） */
export function buildMailtoUrl(note: Pick<Note, 'title' | 'content'>, maxLen = 2000): string {
  const subject = `📝 ${note.title || '无标题'} — 团队业务中台·笔记`;
  const body = buildShareText(note, maxLen);
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Web Share API 能力检测（SSR/无navigator环境安全） */
export function canUseWebShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** 分享面板 payload（title/text，微信面板以文本主体呈现，避免超长被面板截断） */
export function buildSharePayload(note: Pick<Note, 'title' | 'content'>) {
  return {
    title: `📝 ${note.title || '无标题'}`,
    text: `${htmlToShareText(note.content || '').slice(0, 500)}\n\n${SIGNATURE}`,
  };
}
