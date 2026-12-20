/**
 * 「信息连接与授权」在手机上的紧凑样式（compact，2026-12-19 手机减负）
 * - 长篇说明收在「查看说明」里，渠道开关仍然可以直接点
 * - 不传 compact 时（管理中心 › 集成、电脑端）与原来一样
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { getChannels, saveChannels } from '@/lib/assistant/inbox';

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: { currentUser: null, members: [] }, dispatch: vi.fn() }),
}));

import { ConnectorsSection } from './AssistantAdmin';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('信息连接与授权：手机上的紧凑样式', () => {
  it('说明收在「查看说明」里；开关可以直接切换并保存', () => {
    saveChannels(getChannels().map(c => ({ ...c, on: !c.locked ? false : c.on })));
    render(<ConnectorsSection compact />);
    const section = screen.getByTestId('connectors-section');
    expect(section.textContent).toContain('每个渠道可以单独开关，只对本机生效。');
    // 长篇说明在折叠的说明里
    const notes = within(section).getByTestId('connectors-notes');
    expect(notes.textContent).toContain('明确不读取');
    expect(within(notes).getByText(/查看说明/)).toBeTruthy();

    const first = getChannels()[0];
    const toggle = within(section).getByRole('switch', { name: first.k }) as HTMLButtonElement;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(getChannels().find(c => c.k === first.k)?.on).toBe(true);
    expect(section.textContent).toContain('已保存');
  });
});

describe('信息连接与授权：不传 compact 时与原来一样', () => {
  it('说明直接显示，没有「查看说明」', () => {
    render(<ConnectorsSection />);
    const section = screen.getByTestId('connectors-section');
    expect(section.textContent).toContain('每个渠道都可以单独开关，设置只对本机生效。');
    expect(section.textContent).toContain('明确不读取');
    expect(within(section).queryByTestId('connectors-notes')).toBeNull();
  });
});
