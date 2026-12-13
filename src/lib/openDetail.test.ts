/** 「在当前页面打开详情」的请求：派发与读取 */
import { describe, it, expect, vi } from 'vitest';
import { OPEN_DETAIL_EVENT, openPendingDetail, requestOpenDetail, readOpenDetailRequest } from './openDetail';

describe('打开详情的请求', () => {
  it('派发的请求带有事项编号和类型', () => {
    let got: unknown;
    const listener = (e: Event) => { got = readOpenDetailRequest(e); };
    window.addEventListener(OPEN_DETAIL_EVENT, listener);
    requestOpenDetail('t1', 'task');
    requestOpenDetail('g1', 'goal');
    requestOpenDetail('p1', 'project');
    window.removeEventListener(OPEN_DETAIL_EVENT, listener);
    expect(got).toEqual({ itemId: 'p1', itemType: 'project' });
  });

  it('内容不完整的请求返回 null', () => {
    const make = (detail: unknown) => new CustomEvent(OPEN_DETAIL_EVENT, { detail });
    expect(readOpenDetailRequest(make(undefined))).toBeNull();
    expect(readOpenDetailRequest(make({ itemId: 't1' }))).toBeNull();
    expect(readOpenDetailRequest(make({ itemId: '', itemType: 'task' }))).toBeNull();
    expect(readOpenDetailRequest(make({ itemId: 7, itemType: 'task' }))).toBeNull();
    expect(readOpenDetailRequest(make({ itemId: 't1', itemType: 'note' }))).toBeNull();
    expect(readOpenDetailRequest(new Event('click'))).toBeNull();
  });

  it('留给下一个页面的请求：不通知当前显示的页面，等目标页面显示后再打开，只打开一次', () => {
    let fired = 0;
    const listener = () => { fired += 1; };
    window.addEventListener(OPEN_DETAIL_EVENT, listener);
    requestOpenDetail('t9', 'task', { forNextPage: true });
    window.removeEventListener(OPEN_DETAIL_EVENT, listener);
    expect(fired).toBe(0);
    // 类型不符的页面不取
    const goalPage = vi.fn();
    openPendingDetail('goal', goalPage);
    expect(goalPage).not.toHaveBeenCalled();
    // 目标页面显示后打开；再显示时不重复打开
    const taskPage = vi.fn();
    openPendingDetail('task', taskPage);
    expect(taskPage).toHaveBeenCalledTimes(1);
    expect(taskPage).toHaveBeenCalledWith('t9');
    openPendingDetail('task', taskPage);
    expect(taskPage).toHaveBeenCalledTimes(1);
  });

  it('留下的请求过了 30 秒就作废：目标页面一直没有显示时，不在这之后突然打开', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const start = new Date(2026, 11, 13, 10).getTime();
      vi.setSystemTime(start);
      requestOpenDetail('t9', 'task', { forNextPage: true });
      vi.setSystemTime(start + 29 * 1000);
      const page = vi.fn();
      openPendingDetail('task', page);
      expect(page).toHaveBeenCalledWith('t9');
      requestOpenDetail('t10', 'task', { forNextPage: true });
      vi.setSystemTime(start + 60 * 1000);
      openPendingDetail('task', page);
      expect(page).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
