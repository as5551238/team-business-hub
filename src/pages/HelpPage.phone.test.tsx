/**
 * 「帮助与更新说明」在手机宽度下的减负（2026-12-19）
 * - 标题默认收起（壳层顶栏已经写着页面名称）
 * - 更新说明只展开最新的一条，更早的点标题行再看；电脑宽度下全部展开
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Member } from '@/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
let mockState: { currentUser: Member | null; members: Member[] };
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: vi.fn() }),
}));

import HelpPage from './HelpPage';

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }
/** 展开了正文的更新说明 */
const openedUpdates = () => screen.getAllByTestId('update-item').filter(item => item.textContent?.includes('改了什么'));

beforeEach(() => {
  localStorage.clear();
  setWidth(390);
  setMaster(true);
  setFeature('help', true);
  mockState = { currentUser: ADMIN, members: [ADMIN] };
});
afterEach(() => { cleanup(); localStorage.clear(); setWidth(1024); });

describe('帮助与更新说明：手机宽度', () => {
  it('标题默认收起（带 page-chrome 标记，由手机端壳层隐藏）', () => {
    render(<HelpPage />);
    expect(screen.getByTestId('help-header').className.split(/\s+/)).toContain('page-chrome');
  });

  it('更新说明只展开最新的一条，更早的点标题行再看', () => {
    render(<HelpPage />);
    const items = screen.getAllByTestId('update-item');
    expect(items.length).toBe(6);
    // 最新的在最上面：只有它展开
    expect(openedUpdates()).toHaveLength(1);
    expect(openedUpdates()[0]).toBe(items[0]);
    const second = within(items[1]).getByTestId('update-toggle');
    expect(second.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(second);
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(openedUpdates()).toHaveLength(2);
    // 再点一次收起
    fireEvent.click(second);
    expect(openedUpdates()).toHaveLength(1);
    // 最新的那条也可以收起
    fireEvent.click(within(items[0]).getByTestId('update-toggle'));
    expect(openedUpdates()).toHaveLength(0);
  });
});

describe('帮助与更新说明：电脑宽度与原来一样', () => {
  it('六次更新全部展开，没有可以点开、收起的标题行', () => {
    setWidth(1024);
    render(<HelpPage />);
    expect(openedUpdates()).toHaveLength(6);
    expect(screen.queryByTestId('update-toggle')).toBeNull();
  });
});
