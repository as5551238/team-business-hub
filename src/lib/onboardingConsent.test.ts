import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DASHBOARD_ONBOARDING_DONE_KEY, completeOnboardingOnConsent, isOnboarded, markOnboarded } from './onboardingAI';

describe('同意隐私声明时，新手引导记为已完成', () => {
  beforeEach(() => { localStorage.clear(); });

  it('两处新手引导的标记都写成已完成：引导向导和工作台里的新手引导卡片', () => {
    expect(isOnboarded()).toBe(false);
    completeOnboardingOnConsent();
    expect(isOnboarded()).toBe(true);
    expect(localStorage.getItem('tbh-onboarded')).toBe('true');
    expect(localStorage.getItem(DASHBOARD_ONBOARDING_DONE_KEY)).toBe('1');
  });

  it('工作台读取的标记名称不变（原来的键），工作台页面照常读取', () => {
    expect(DASHBOARD_ONBOARDING_DONE_KEY).toBe('tbh-onboarding-done');
  });

  it('重复调用不会有副作用；存储不可用时不报错', () => {
    completeOnboardingOnConsent();
    completeOnboardingOnConsent();
    expect(isOnboarded()).toBe(true);
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => completeOnboardingOnConsent()).not.toThrow();
    expect(() => markOnboarded()).not.toThrow();
    spy.mockRestore();
  });
});
