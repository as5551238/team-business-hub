/**
 * 工作台标签切换请求
 *
 * 侧栏的入口（例如「伙伴」）需要打开工作台的指定标签。工作台可能尚未加载，
 * 所以请求同时写入两处：sessionStorage（供工作台加载时读取）和一个事件（供已加载的工作台即时响应）。
 */
const REQUEST_KEY = 'tbh-dashboard-tab-request';

export const DASHBOARD_TAB_EVENT = 'tbh-dashboard-tab';

export function requestDashboardTab(tab: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(REQUEST_KEY, tab);
  } catch {
    /* 存储不可用时，仅依赖事件 */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(DASHBOARD_TAB_EVENT, { detail: tab }));
}

/** 取出并清除尚未处理的请求；没有时返回 null */
export function consumeDashboardTabRequest(): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const value = sessionStorage.getItem(REQUEST_KEY);
    if (value) sessionStorage.removeItem(REQUEST_KEY);
    return value;
  } catch {
    return null;
  }
}
