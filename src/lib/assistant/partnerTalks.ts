/**
 * TBH 助手层 · 与伙伴对话的次数
 *
 * 用户每向伙伴（AI 对话）发送一条消息记一次，按账号保存在本机（见 personal.ts），只有本人可见。
 * 用于工作台「我的成长」面板里的「与伙伴对话」一格。
 */
import { loadPersonalJSON, savePersonalJSON } from './personal';

const KEY = 'tbh-partner-talks';

/** 到目前为止与伙伴对话的次数；没有记录或内容损坏时为 0 */
export function loadPartnerTalks(): number {
  const value = loadPersonalJSON<number>(KEY, 0);
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

/** 记一次对话，返回记完之后的次数 */
export function recordPartnerTalk(): number {
  const next = loadPartnerTalks() + 1;
  savePersonalJSON(KEY, next);
  // 通知界面上的成长面板重新读取次数（与助手层其他数据变化时的做法相同）
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('tbh-assistant-changed'));
  return next;
}
