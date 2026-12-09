import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: { currentUser: null, knowledge: [], goals: [], projects: [], tasks: [], itemLinks: [], members: [], notes: [], templates: [] }, dispatch: mocks.dispatch }),
}));
// 这几个子模块各有单独的测试，这里只需要确认页签的切换
vi.mock('@/pages/knowledge/NotesPane', () => ({ NotesPane: () => null }));
vi.mock('@/components/assistant/AssistantPanels', () => ({ ExternalBar: () => null, ReportsAssistantCards: () => null }));
vi.mock('@/pages/knowledge/QualityCasePane', () => ({ default: () => null }));
vi.mock('@/pages/knowledge/TemplatePane', async () => {
  const { createElement } = await import('react');
  return { default: () => createElement('div', { 'data-testid': 'tpl-pane-stub' }) };
});

import KnowledgePage from './Knowledge';

const tabLabels = () => screen.getAllByRole('button').map(b => b.textContent?.trim()).filter(t => ['条目', '笔记', '质量问题库', '模版'].includes(t || ''));

describe('知识库页面：「模版」页签与功能开关', () => {
  beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('qcase', true); setFeature('tpl', true); });
  afterEach(() => { cleanup(); localStorage.clear(); setMaster(true); setFeature('tpl', true); });

  it('开关打开时，知识库在「条目」「笔记」后面多出「模版」页签', () => {
    render(<KnowledgePage />);
    expect(tabLabels()).toEqual(['条目', '笔记', '质量问题库', '模版']);
  });

  it('开关关闭时，页面与原来完全一样，没有「模版」页签', () => {
    setFeature('tpl', false);
    render(<KnowledgePage />);
    expect(tabLabels()).toEqual(['条目', '笔记', '质量问题库']);
    expect(screen.queryByText('模版')).toBeNull();
  });

  it('总开关关闭时，「模版」也不显示', () => {
    setMaster(false);
    render(<KnowledgePage />);
    expect(tabLabels()).toEqual(['条目', '笔记']);
  });

  it('默认打开的仍是「笔记」，不受新增页签影响；其他页签照常可用', () => {
    render(<KnowledgePage />);
    fireEvent.click(screen.getByRole('button', { name: '条目' }));
    expect(screen.getByText('新建条目')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '笔记' }));
    expect(screen.getByRole('button', { name: /模版/ })).toBeTruthy();
  });

  it('正在使用「模版」时关掉开关：子模块消失，回到笔记；重新打开后页签恢复', () => {
    render(<KnowledgePage />);
    expect(screen.queryByTestId('tpl-pane-stub')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /模版/ }));
    expect(screen.getByTestId('tpl-pane-stub')).toBeTruthy();
    act(() => { setFeature('tpl', false); });
    expect(screen.queryByTestId('tpl-pane-stub')).toBeNull();
    expect(tabLabels()).toEqual(['条目', '笔记', '质量问题库']);
    act(() => { setFeature('tpl', true); });
    expect(tabLabels()).toEqual(['条目', '笔记', '质量问题库', '模版']);
  });
});
