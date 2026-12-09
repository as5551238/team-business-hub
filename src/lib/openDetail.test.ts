/** 「在当前页面打开详情」的请求：派发与读取 */
import { describe, it, expect } from 'vitest';
import { OPEN_DETAIL_EVENT, requestOpenDetail, readOpenDetailRequest } from './openDetail';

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
});
