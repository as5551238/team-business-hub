import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { AI_DAILY_LIMIT, AI_QUOTA_MESSAGE, aiQuotaAllows, aiUsedToday, recordAiUse, aiQuotaKey } from './aiQuota';
import { callLLM } from './llmService';

const NOW = new Date(2026, 11, 16, 10);
const ME = 'm1';

describe('AI 每日次数上限', () => {
  beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('aiQuota', false); });

  it('成员编号优先取有效的通行凭证里的编号', () => {
    setFeature('aiQuota', true);
    const tomorrow = Date.now() + 86400000;
    localStorage.setItem('tbh-app-ticket', JSON.stringify({ ticket: 't', expiresAt: tomorrow, memberId: 'from-ticket', teamId: '' }));
    localStorage.setItem('tbh-current-user', 'from-storage');
    recordAiUse(NOW);
    expect(aiUsedToday(NOW, 'from-ticket')).toBe(1);
    expect(aiUsedToday(NOW, 'from-storage')).toBe(0);
  });
  it('开关打开且达到上限时：callLLM 直接提示原因，不发出任何网络请求', async () => {
    setFeature('aiQuota', true);
    // callLLM 里按「现在的日期」判断次数：这里也按现在的日期记录，避免测试跨过零点后失败
    const now = new Date();
    for (let i = 0; i < AI_DAILY_LIMIT; i++) recordAiUse(now);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(callLLM('写一句总结', { provider: 'deepseek', apiKey: 'k', model: 'm', baseUrl: 'https://api.deepseek.com/v3' } as never)).rejects.toThrow(AI_QUOTA_MESSAGE);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  it('开关关闭时 callLLM 不受次数限制', async () => {
    for (let i = 0; i < AI_DAILY_LIMIT; i++) recordAiUse(NOW);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }));
    const out = await callLLM('写一句总结', { provider: 'deepseek', apiKey: 'k', model: 'm', baseUrl: 'https://api.deepseek.com/v3' } as never).catch(e => 'error:' + String(e).slice(0, 40));
    expect(String(out)).not.toContain('上限');
    fetchSpy.mockRestore();
  });

  it('开关关闭时（默认）：不限制，也不记录次数', () => {
    for (let i = 0; i < AI_DAILY_LIMIT + 5; i++) recordAiUse(NOW, ME);
    expect(aiUsedToday(NOW, ME)).toBe(0);
    expect(aiQuotaAllows(NOW, ME)).toBe(true);
  });
  it('开关打开后：每位成员每天最多 100 次，达到上限后不能再调用；第二天重新计算', () => {
    setFeature('aiQuota', true);
    for (let i = 0; i < AI_DAILY_LIMIT; i++) recordAiUse(NOW, ME);
    expect(aiUsedToday(NOW, ME)).toBe(AI_DAILY_LIMIT);
    expect(aiQuotaAllows(NOW, ME)).toBe(false);
    // 另一位成员、另一天互不影响
    expect(aiUsedToday(NOW, 'm2')).toBe(0);
    expect(aiQuotaAllows(new Date(2026, 11, 17, 1), ME)).toBe(true);
    expect(aiQuotaKey(NOW, ME)).toBe('tbh-ai-usage:m1:2026-12-16');
  });
  it('记录损坏时按 0 次处理', () => {
    setFeature('aiQuota', true);
    localStorage.setItem(aiQuotaKey(NOW, ME), '不是数字');
    expect(aiUsedToday(NOW, ME)).toBe(0);
    expect(AI_QUOTA_MESSAGE).toContain('100 次');
  });
});
