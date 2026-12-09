/**
 * 命令面板搜索笔记时，不把质量问题库的记录当作普通笔记搜出来
 * （质量问题库开关打开时；关闭后恢复原样）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from '@testing-library/react';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({
  mockState: {
    members: [{ id: 'u1', name: '张三', status: 'active' }],
    currentUser: { id: 'u1', name: '张三' },
    tasks: [],
    goals: [],
    projects: [],
    notes: [
      { id: 'n1', title: 'SPC控制图笔记', content: '判异准则记忆口诀', folder: '工作', tags: [], createdBy: 'u1', updatedAt: '2026-12-01T10:00:00Z' },
      {
        id: 'q1', title: '质量问题记录 Q-26-001 外观划伤', folder: '质量问题库', tags: ['qcase'], createdBy: 'u1', updatedAt: '2026-12-02T10:00:00Z',
        content: JSON.stringify({ v: 1, kind: 'qcase', no: 'Q-26-001', defect: '外观划伤', description: '面板外观划伤' }),
      },
    ],
  },
}));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.mockState, dispatch: vi.fn() }),
}));

import { CommandPalette } from './CommandPalette';

const renderOpen = () => render(<CommandPalette open onClose={() => {}} />);
const search = (text: string) => fireEvent.change(screen.getByPlaceholderText(/搜索任务\/笔记\/成员|输入命令/), { target: { value: text } });

beforeEach(() => {
  // jsdom 没有实现 scrollIntoView（选中项滚动到可见位置时会调用），替换成空操作
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  setMaster(true);
  setFeature('qcase', true);
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('命令面板：搜索笔记与质量问题库', () => {
  it('开关打开时，按标题搜不到质量问题记录', () => {
    renderOpen();
    search('外观划伤');
    expect(screen.queryByText('质量问题记录 Q-26-001 外观划伤')).toBeNull();
  });

  it('开关打开时，按正文里的词也搜不到', () => {
    renderOpen();
    search('面板');
    expect(screen.queryByText('质量问题记录 Q-26-001 外观划伤')).toBeNull();
  });

  it('普通笔记照常能搜到', () => {
    renderOpen();
    search('SPC');
    expect(screen.getByText('SPC控制图笔记')).toBeTruthy();
  });

  it('开关关闭时恢复原样：质量问题记录也能搜到', () => {
    setFeature('qcase', false);
    renderOpen();
    search('外观划伤');
    expect(screen.getByText('质量问题记录 Q-26-001 外观划伤')).toBeTruthy();
  });

  it('面板打开期间开关发生变化，搜索结果立即跟着变化', () => {
    renderOpen();
    search('外观划伤');
    expect(screen.queryByText('质量问题记录 Q-26-001 外观划伤')).toBeNull();
    act(() => { setFeature('qcase', false); });
    expect(screen.getByText('质量问题记录 Q-26-001 外观划伤')).toBeTruthy();
    act(() => { setFeature('qcase', true); });
    expect(screen.queryByText('质量问题记录 Q-26-001 外观划伤')).toBeNull();
  });
});
