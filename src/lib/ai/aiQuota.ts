/**
 * AI 每日次数上限：受「AI 每日次数上限」开关控制（默认关闭，关闭时与原来完全相同）。
 * 打开后，每位成员在每台设备上每天最多调用 AI 100 次；达到上限后，调用会直接失败并提示原因，不会发出请求。
 * 次数记录在本机（按成员编号和日期分开保存），不上传。
 */
import { isFeatureOnNoMaster } from '@/lib/assistant/core';
import { loadTicket } from '@/lib/appTicket';

export const AI_DAILY_LIMIT = 100;
const KEY_PREFIX = 'tbh-ai-usage';

function dayKey(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** 当前登录人的编号；没有登录时按「未登录」计 */
function owner(): string {
  // 优先用通行凭证里的成员编号（「不保持登录」时本地存储里没有当前用户，有效的凭证里仍然有）
  try {
    const memberId = loadTicket()?.memberId;
    if (memberId) return memberId;
  } catch { /* 凭证读不出来时按下面的方式 */ }
  try { return localStorage.getItem('tbh-current-user') || 'anonymous'; } catch { return 'anonymous'; }
}

export function aiQuotaKey(now: Date = new Date(), memberId: string = owner()): string {
  return `${KEY_PREFIX}:${memberId}:${dayKey(now)}`;
}

/** 今天已经使用的次数 */
export function aiUsedToday(now: Date = new Date(), memberId: string = owner()): number {
  try {
    const v = Number(localStorage.getItem(aiQuotaKey(now, memberId)) ?? 0);
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch { return 0; }
}

/** 现在还能不能调用 AI：开关关闭时总是可以 */
export function aiQuotaAllows(now: Date = new Date(), memberId: string = owner()): boolean {
  if (!isFeatureOnNoMaster('aiQuota')) return true;
  return aiUsedToday(now, memberId) < AI_DAILY_LIMIT;
}

/** 记一次使用；开关关闭时不记录 */
export function recordAiUse(now: Date = new Date(), memberId: string = owner()): void {
  if (!isFeatureOnNoMaster('aiQuota')) return;
  try { localStorage.setItem(aiQuotaKey(now, memberId), String(aiUsedToday(now, memberId) + 1)); } catch { /* 本机存储不可用时无法记录，不影响调用 */ }
}

/** 达到上限时的提示文字 */
export const AI_QUOTA_MESSAGE = `今日在这台设备上的 AI 使用次数已达上限（${AI_DAILY_LIMIT} 次），请明天再试`;
