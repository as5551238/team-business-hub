import { useEffect, useRef } from 'react';
import { OPEN_DETAIL_EVENT, readOpenDetailRequest, type DetailItemType } from '@/lib/openDetail';

/**
 * 监听「在当前页面打开详情」的请求（tbh-open-detail 事件）。
 * enabled 为 false 时不监听：页面切换过程中，别处延后派发的请求不会落到已经离开的页面上。
 */
export function useOpenDetailRequests(onRequest: (itemId: string, itemType: DetailItemType) => void, enabled = true): void {
  // 始终使用最新的处理函数，避免因为处理函数变化而反复取消、重新监听
  const handlerRef = useRef(onRequest);
  useEffect(() => {
    handlerRef.current = onRequest;
  });
  useEffect(() => {
    if (!enabled) return;
    const handler = (event: Event) => {
      const request = readOpenDetailRequest(event);
      if (request) handlerRef.current(request.itemId, request.itemType);
    };
    window.addEventListener(OPEN_DETAIL_EVENT, handler);
    return () => window.removeEventListener(OPEN_DETAIL_EVENT, handler);
  }, [enabled]);
}
