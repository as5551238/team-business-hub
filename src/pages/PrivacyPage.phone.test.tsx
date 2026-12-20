/**
 * 「隐私与设置」在手机宽度下的减负（2026-12-19）
 * - 标题和提示默认收起（壳层顶栏已经有「返回」和标题）
 * - 可以操作的内容排在前面：账号与登录、信息连接与授权（手机上账号与登录在前）
 * - 七节隐私政策合成一组，默认收起
 * - 电脑宽度下与原来一样
 *
 * 两块设置的内容各自有测试，这里替换成占位内容，只看它们的顺序和传入的参数。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { setMaster } from '@/lib/assistant/core';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: { currentUser: null, members: [] }, dispatch: vi.fn() }),
}));
vi.mock('@/components/assistant/AssistantAdmin', () => ({
  ExternalAuthorizationSection: ({ compact }: { compact?: boolean }) => <div data-testid="ext-stub" data-compact={compact ? '1' : '0'} />,
}));
vi.mock('@/components/assistant/AccountSettings', () => ({
  AccountSettingsSection: () => <div data-testid="account-stub" />,
}));

import { PrivacyPage } from './PrivacyPage';

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }
/** 两个元素在页面上的先后：前面的返回 -1，后面的返回 1 */
function order(a: Element, b: Element): number {
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}
const hasChrome = (el: Element) => el.className.split(/\s+/).includes('page-chrome');

beforeEach(() => {
  localStorage.clear();
  setWidth(390);
  setMaster(true);
});
afterEach(() => { cleanup(); localStorage.clear(); setWidth(1024); });

describe('隐私与设置：手机宽度', () => {
  it('标题和提示带 page-chrome 标记（由手机端壳层隐藏）', () => {
    render(<PrivacyPage onBack={vi.fn()} />);
    expect(hasChrome(screen.getByTestId('privacy-header'))).toBe(true);
    expect(hasChrome(screen.getByTestId('privacy-notice'))).toBe(true);
    // 返回按钮有名称
    expect(within(screen.getByTestId('privacy-header')).getByRole('button', { name: '返回' })).toBeTruthy();
  });

  it('账号与登录排在信息连接与授权前面；授权的说明收成「查看说明」', () => {
    render(<PrivacyPage onBack={vi.fn()} />);
    const account = screen.getByTestId('account-stub');
    const ext = screen.getByTestId('ext-stub');
    expect(order(account, ext)).toBe(-1);
    expect(ext.getAttribute('data-compact')).toBe('1');
  });

  it('隐私政策全文默认收起，点开后是七节', () => {
    render(<PrivacyPage onBack={vi.fn()} />);
    expect(screen.queryByText('一、信息收集')).toBeNull();
    const group = screen.getByTestId('privacy-policy-group');
    const toggle = within(group).getByRole('button', { name: /隐私政策全文/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    for (const title of ['一、信息收集', '二、信息使用', '三、数据存储与保护', '四、您的权利', '五、信息共享', '六、未成年人保护', '七、政策更新']) {
      expect(within(group).getByText(title)).toBeTruthy();
    }
    // 第一节的内容仍然可以点开看
    expect(within(group).getByText(/我们收集以下必要信息/)).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.queryByText('一、信息收集')).toBeNull();
  });
});

describe('隐私与设置：电脑宽度与原来一样', () => {
  it('信息连接与授权在前、账号与登录在后，说明直接显示，政策各节直接列出', () => {
    setWidth(1024);
    render(<PrivacyPage onBack={vi.fn()} />);
    expect(order(screen.getByTestId('ext-stub'), screen.getByTestId('account-stub'))).toBe(-1);
    expect(screen.getByTestId('ext-stub').getAttribute('data-compact')).toBe('0');
    expect(screen.queryByTestId('privacy-policy-group')).toBeNull();
    expect(screen.getByText('一、信息收集')).toBeTruthy();
    expect(within(screen.getByTestId('privacy-header')).getByText('隐私政策')).toBeTruthy();
  });
});
