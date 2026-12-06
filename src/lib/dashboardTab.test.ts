import { describe, it, expect, beforeEach, vi } from 'vitest';
import { requestDashboardTab, consumeDashboardTabRequest, DASHBOARD_TAB_EVENT } from './dashboardTab';

describe('dashboardTab 工作台标签请求', () => {
  beforeEach(() => sessionStorage.clear());

  it('没有请求时返回 null', () => {
    expect(consumeDashboardTabRequest()).toBeNull();
  });

  it('请求会被保存，取出一次后即清除', () => {
    requestDashboardTab('conversational');
    expect(consumeDashboardTabRequest()).toBe('conversational');
    expect(consumeDashboardTabRequest()).toBeNull();
  });

  it('请求时同时发出事件，已加载的工作台可以即时响应', () => {
    const listener = vi.fn();
    window.addEventListener(DASHBOARD_TAB_EVENT, listener);
    try {
      requestDashboardTab('myToday');
      expect(listener).toHaveBeenCalledTimes(1);
      expect((listener.mock.calls[0][0] as CustomEvent).detail).toBe('myToday');
    } finally {
      window.removeEventListener(DASHBOARD_TAB_EVENT, listener);
    }
  });
});
