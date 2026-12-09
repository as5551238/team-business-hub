import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: { currentUser: null, knowledge: [], goals: [], projects: [], tasks: [], itemLinks: [], members: [], notes: [] }, dispatch: mocks.dispatch }),
}));
// 这两个模块各自有单独的测试，这里只需要确认页签的切换
vi.mock('@/pages/knowledge/NotesPane', () => ({ NotesPane: () => null }));
vi.mock('@/components/assistant/AssistantPanels', () => ({ ExternalBar: () => null, ReportsAssistantCards: () => null }));
vi.mock('@/pages/knowledge/QualityCasePane', async () => {
  const { createElement } = await import('react');
  return { default: () => createElement('div', { 'data-testid': 'qcase-pane-stub' }) };
});

import KnowledgePage from './Knowledge';

const tabLabels = () => screen.getAllByRole('button').map(b => b.textContent?.trim()).filter(t => ['条目', '笔记', '质量问题库'].includes(t || ''));

describe('知识库页面：质量问题库页签与功能开关', () => {
  beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('qcase', true); });
  afterEach(() => { cleanup(); localStorage.clear(); setMaster(true); setFeature('qcase', true); });

  it('开关打开时，知识库有第三个页签「质量问题库」', () => {
    render(<KnowledgePage />);
    expect(tabLabels()).toEqual(['条目', '笔记', '质量问题库']);
  });

  it('开关关闭时，页面与原来一样，只有「条目」「笔记」两个页签', () => {
    setFeature('qcase', false);
    render(<KnowledgePage />);
    expect(tabLabels()).toEqual(['条目', '笔记']);
    expect(screen.queryByTestId('qcase-pane-stub')).toBeNull();
  });

  it('总开关关闭时，质量问题库也不显示', () => {
    setMaster(false);
    render(<KnowledgePage />);
    expect(tabLabels()).toEqual(['条目', '笔记']);
  });

  it('点「质量问题库」显示子模块；正在使用时关掉开关，会回到笔记', () => {
    render(<KnowledgePage />);
    fireEvent.click(screen.getByRole('button', { name: /质量问题库/ }));
    expect(screen.getByTestId('qcase-pane-stub')).toBeTruthy();
    act(() => { setFeature('qcase', false); });
    expect(screen.queryByTestId('qcase-pane-stub')).toBeNull();
    expect(tabLabels()).toEqual(['条目', '笔记']);
    // 重新打开后页签恢复
    act(() => { setFeature('qcase', true); });
    expect(tabLabels()).toEqual(['条目', '笔记', '质量问题库']);
  });

  it('其他页签不受影响', () => {
    render(<KnowledgePage />);
    fireEvent.click(screen.getByRole('button', { name: '条目' }));
    expect(screen.getByText('新建条目')).toBeTruthy();
    expect(screen.queryByTestId('qcase-pane-stub')).toBeNull();
  });
});
