/**
 * 「在当前页面打开详情」的统一请求
 *
 * 约定：需要打开某条任务、目标或项目的详情时，派发 tbh-open-detail 事件；
 * 当前显示的页面如果支持原地打开详情（任务中心、目标、项目中心、工作台），就监听这个事件。
 * 命令面板、通知中心和工作台上的各个条目都用它，不各自写一套跳转。
 *
 * 从别的页面跳转过来再打开详情时（例如在通知里点一条提醒）：跳转之后页面可能要加载一会儿，
 * 马上派发的事件没有人接收。这时用 forNextPage 留下请求，目标页面显示之后用 openPendingDetail 打开。
 */
export type DetailItemType = 'goal' | 'project' | 'task';

export const OPEN_DETAIL_EVENT = 'tbh-open-detail';

export interface OpenDetailRequest { itemId: string; itemType: DetailItemType }

/** 留下的请求过多久作废：目标页面一直都没有显示时，不在这之后突然打开 */
const PENDING_VALID_MS = 30000;
let pendingRequest: (OpenDetailRequest & { at: number }) | null = null;

/**
 * 请求打开一条事项的详情。
 * forNextPage 为 true（调用方紧接着要切换到这条事项所在的页面）：只留下请求，不通知当前显示的页面，
 * 免得被当前页面打开之后，又随着页面切换而丢失。
 */
export function requestOpenDetail(itemId: string, itemType: DetailItemType, options: { forNextPage?: boolean } = {}): void {
  if (options.forNextPage) {
    pendingRequest = { itemId, itemType, at: Date.now() };
    return;
  }
  window.dispatchEvent(new CustomEvent(OPEN_DETAIL_EVENT, { detail: { itemId, itemType } }));
}

/** 页面开始监听「打开详情」之后调用：打开跳转到这个页面时留下的请求。类型不符、已经作废的请求不打开 */
export function openPendingDetail(itemType: DetailItemType, onOpen: (itemId: string) => void): void {
  if (!pendingRequest || pendingRequest.itemType !== itemType) return;
  const request = pendingRequest;
  pendingRequest = null;
  if (Date.now() - request.at > PENDING_VALID_MS) return;
  onOpen(request.itemId);
}

/** 从事件里取出请求；编号或类型不完整的请求返回 null，监听的一方直接忽略 */
export function readOpenDetailRequest(event: Event): OpenDetailRequest | null {
  const d = (event as CustomEvent<{ itemId?: unknown; itemType?: unknown }>).detail;
  if (!d || typeof d.itemId !== 'string' || !d.itemId) return null;
  if (d.itemType !== 'goal' && d.itemType !== 'project' && d.itemType !== 'task') return null;
  return { itemId: d.itemId, itemType: d.itemType };
}
