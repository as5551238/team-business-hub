/**
 * 「在当前页面打开详情」的统一请求
 *
 * 约定：需要打开某条任务、目标或项目的详情时，派发 tbh-open-detail 事件；
 * 当前显示的页面如果支持原地打开详情（任务中心、目标、项目中心、工作台），就监听这个事件。
 * 命令面板、通知中心和工作台上的各个条目都用它，不各自写一套跳转。
 */
export type DetailItemType = 'goal' | 'project' | 'task';

export const OPEN_DETAIL_EVENT = 'tbh-open-detail';

export interface OpenDetailRequest { itemId: string; itemType: DetailItemType }

/** 请求在当前页面打开一条事项的详情 */
export function requestOpenDetail(itemId: string, itemType: DetailItemType): void {
  window.dispatchEvent(new CustomEvent(OPEN_DETAIL_EVENT, { detail: { itemId, itemType } }));
}

/** 从事件里取出请求；编号或类型不完整的请求返回 null，监听的一方直接忽略 */
export function readOpenDetailRequest(event: Event): OpenDetailRequest | null {
  const d = (event as CustomEvent<{ itemId?: unknown; itemType?: unknown }>).detail;
  if (!d || typeof d.itemId !== 'string' || !d.itemId) return null;
  if (d.itemType !== 'goal' && d.itemType !== 'project' && d.itemType !== 'task') return null;
  return { itemId: d.itemId, itemType: d.itemType };
}
