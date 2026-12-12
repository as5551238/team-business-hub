/**
 * 移动端「我的」页面：「偏好 › 外观」一行显示的主题名称
 * 选了施耐德风格主题时要显示「施耐德风格主题」，其余三种主题的说法不变
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';

// jsdom 没有 matchMedia：主题的检测会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: vi.fn() }),
}));

import { MobileMe } from './MobileMe';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const STORAGE_KEY = 'tbh-theme';

/** 「偏好 › 外观」一行里的主题名称 */
function appearanceLabel(): string {
  const preferences = screen.getByRole('region', { name: '偏好' });
  const row = within(preferences).getByRole('button', { name: '切换主题' });
  return within(row).getByText('外观').nextElementSibling?.textContent ?? '';
}

beforeEach(() => {
  localStorage.clear();
  mockState = ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('移动端「我的」：外观一行显示的主题名称', () => {
  it('选了施耐德风格主题时，显示「施耐德风格主题」', () => {
    localStorage.setItem(STORAGE_KEY, 'schneider');
    render(<MobileMe onNavigate={() => {}} />);
    expect(appearanceLabel()).toBe('施耐德风格主题');
  });

  it.each([
    ['light', '浅色'],
    ['dark', '深色'],
    ['system', '跟随系统'],
  ])('选了 %s 时，说法保持不变', (theme, label) => {
    localStorage.setItem(STORAGE_KEY, theme);
    render(<MobileMe onNavigate={() => {}} />);
    expect(appearanceLabel()).toBe(label);
  });

  it('点一下「外观」切换到下一种主题，名称跟着变化', () => {
    localStorage.setItem(STORAGE_KEY, 'system');
    render(<MobileMe onNavigate={() => {}} />);
    expect(appearanceLabel()).toBe('跟随系统');
    act(() => { fireEvent.click(screen.getByRole('button', { name: '切换主题' })); });
    expect(appearanceLabel()).toBe('施耐德风格主题');
  });
});


describe('移动端「我的」：施耐德2027 的图层开关', () => {
  it('没有选施耐德2027 时，「偏好」里没有图层开关（页面与原来一样）', () => {
    render(<MobileMe onNavigate={() => {}} />);
    const preferences = screen.getByRole('region', { name: '偏好' });
    expect(within(preferences).queryAllByRole('switch')).toHaveLength(0);
    expect(screen.queryByTestId('mobile-se27-layers')).toBeNull();
  });

  it('选了施耐德2027 后，「偏好」里有五个图层开关，可以单独关闭并保存在本机', () => {
    localStorage.setItem(STORAGE_KEY, 'se2027');
    render(<MobileMe onNavigate={() => {}} />);
    const preferences = screen.getByRole('region', { name: '偏好' });
    const switches = within(preferences).getAllByRole('switch');
    expect(switches.map(switchEl => switchEl.getAttribute('aria-label'))).toEqual(['导航外观', '工作台横幅', '我的成长面板', '快捷入口', '报告与模版外观']);
    expect(switches.every(switchEl => switchEl.getAttribute('aria-checked') === 'true')).toBe(true);
    fireEvent.click(switches[1]);
    expect(switches[1].getAttribute('aria-checked')).toBe('false');
    expect(JSON.parse(localStorage.getItem('tbh-theme-layers-2027') || '{}').band).toBe(false);
    fireEvent.click(switches[1]);
    expect(switches[1].getAttribute('aria-checked')).toBe('true');
  });
});
