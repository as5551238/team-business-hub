import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// P1（2026-12-03）：CommandPalette 新增 useStore 搜索结果 —— mock store 供测试
const mocks = vi.hoisted(() => ({
  mockState: {
    members: [
      { id: 'u1', name: '张三', status: 'active' },
      { id: 'u2', name: '李四', status: 'active' },
      { id: 'u3', name: '王五', status: 'inactive' },
    ],
    currentUser: { id: 'u1', name: '张三' },
    // 任务由当前用户（u1）负责：个人聚焦打开时，非管理员只能搜到本人负责或参与的任务（见 CommandPalette.scope.test.tsx）
    tasks: [
      { id: 't1', title: '设备点检整改', deletedAt: null, leaderId: 'u1', supporterIds: [] },
      { id: 't2', title: '工艺参数评审', deletedAt: null, leaderId: 'u1', supporterIds: [] },
      { id: 't3', title: '已删除任务', deletedAt: '2026-12-01', leaderId: 'u1', supporterIds: [] },
    ],
    notes: [
      { id: 'n1', title: 'SPC控制图笔记', content: '判异准则记忆口诀', folder: '工作', tags: [], createdBy: 'u1', updatedAt: '2026-12-01T10:00:00Z' },
      { id: 'n2', title: '私人日记', content: '只属于我', folder: '个人', tags: [], createdBy: 'u2', updatedAt: '2026-12-01T10:00:00Z' },
    ],
    goals: [], projects: [],
  },
}));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.mockState, dispatch: vi.fn() }),
}));

import { CommandPalette } from './CommandPalette';

describe('CommandPalette', () => {
  let onClose: ReturnType<typeof vi.fn>;
  let onPageChange: ReturnType<typeof vi.fn>;
  let onCreateItem: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    cleanup();
    // Polyfill scrollIntoView for jsdom (no-op)
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }
    onClose = vi.fn();
    onPageChange = vi.fn();
    onCreateItem = vi.fn();
  });

  // Helper: render with open=true and standard mock callbacks
  const renderOpen = (overrides: Record<string, unknown> = {}) => {
    return render(
      <CommandPalette
        open={true}
        onClose={onClose}
        onPageChange={onPageChange}
        onCreateItem={onCreateItem}
        {...overrides}
      />,
    );
  };

  // Helper: get the search input
  const getInput = () => screen.getByPlaceholderText(/搜索任务\/笔记\/成员|输入命令/);

  // 1. open=false 时不渲染
  it('does not render when open is false', () => {
    render(<CommandPalette open={false} onClose={onClose} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // 2. open=true 时渲染命令面板
  it('renders the command palette when open is true', () => {
    renderOpen();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(dialog).toHaveAttribute('aria-label', '命令面板');
  });

  // 3. 默认显示所有命令
  it('displays all 13 commands by default', () => {
    renderOpen();
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(13); // 2026-11 新增快速创建笔记
    // Spot-check one from each group
    expect(screen.getByText('导航到工作台')).toBeTruthy(); // 导航
    expect(screen.getByText('快速创建任务')).toBeTruthy(); // 创建
    expect(screen.getByText('打开甘特图')).toBeTruthy(); // 操作
  });

  // 4. 输入搜索关键词过滤命令
  it('filters commands by search keyword', () => {
    renderOpen();
    const input = getInput();
    // "目标" matches: nav-goals (label + keyword) and create-goal (label + keyword)
    fireEvent.change(input, { target: { value: '目标' } });
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    expect(screen.getByText('导航到目标管理')).toBeTruthy();
    expect(screen.getByText('快速创建目标')).toBeTruthy();
  });

  // 5. ArrowDown / ArrowUp 键导航
  it('navigates selection with ArrowDown and ArrowUp', () => {
    renderOpen();
    const input = getInput();
    const buttons = screen.getAllByRole('button');

    // Initially the first command is selected
    expect(buttons[0]).toHaveAttribute('data-selected', 'true');

    // ArrowDown → second item selected
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(buttons[1]).toHaveAttribute('data-selected', 'true');
    expect(buttons[0]).toHaveAttribute('data-selected', 'false');

    // ArrowUp → back to first item
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(buttons[0]).toHaveAttribute('data-selected', 'true');
    expect(buttons[1]).toHaveAttribute('data-selected', 'false');
  });

  // 6. Enter 键执行选中命令
  it('executes the selected command on Enter', () => {
    renderOpen();
    const input = getInput();
    // Default selectedIndex = 0 → nav-dashboard → onPageChange('dashboard')
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith('dashboard');
    expect(onClose).toHaveBeenCalled();
  });

  // 7. Escape 键关闭
  it('closes on Escape key', () => {
    renderOpen();
    const input = getInput();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  // 8. 点击命令项执行并关闭
  it('executes the command and closes when a command is clicked', () => {
    renderOpen();
    // Find the button that contains "导航到工作台"
    const labelSpan = screen.getByText('导航到工作台');
    const button = labelSpan.closest('button')!;
    fireEvent.click(button);
    expect(onPageChange).toHaveBeenCalledWith('dashboard');
    expect(onClose).toHaveBeenCalled();
  });

  // 9. 点击背景遮罩关闭
  it('closes when clicking the backdrop', () => {
    renderOpen();
    const dialog = screen.getByRole('dialog');
    // The backdrop is the parent element of the dialog
    const backdrop = dialog.parentElement!;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalled();
  });

  // 10. 数字键 1-9 快速选择
  it('quickly selects a command with number keys 1-9', () => {
    renderOpen();
    const input = getInput();

    // '1' → filtered[0] → nav-dashboard → onPageChange('dashboard')
    fireEvent.keyDown(input, { key: '1' });
    expect(onPageChange).toHaveBeenCalledWith('dashboard');
    expect(onClose).toHaveBeenCalledTimes(1);

    // '2' → filtered[1] → nav-goals → onPageChange('goals')
    fireEvent.keyDown(input, { key: '2' });
    expect(onPageChange).toHaveBeenCalledWith('goals');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  // 11. 搜索无结果时显示"无匹配命令"
  it('shows the no-match message when search returns no results', () => {
    renderOpen();
    const input = getInput();
    fireEvent.change(input, { target: { value: 'zzzznomatch' } });
    expect(screen.getByText('无匹配命令')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  // 12. 命令按组分组显示
  it('groups commands by category (导航 / 创建 / 操作)', () => {
    renderOpen();
    // Group headers are rendered as text in divs.
    // "导航" also appears in the footer, so use getAllByText.
    expect(screen.getAllByText('导航').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('创建').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('操作').length).toBeGreaterThanOrEqual(1);
  });

  // 13. 移动端响应式（2026-12-02）：面板宽度不超过视口、键盘提示在移动端不显示
  it('uses responsive width classes for mobile viewport parity', () => {
    renderOpen();
    const dialog = screen.getByRole('dialog');
    // 宽度 = 视口 - 2rem 且上限 520px，375px 手机不再横向溢出
    expect(dialog.className).toContain('w-[calc(100vw-2rem)]');
    expect(dialog.className).toContain('max-w-[520px]');
    // 键盘快捷键页脚（↑↓ / 1-9）在移动端隐藏（无键盘）
    const footer = dialog.querySelector('.border-t');
    expect(footer?.className).toContain('hidden');
    expect(footer?.className).toContain('md:flex');
  });

  // ===== P1（2026-12-03）：全局搜索结果区 =====

  // 14. 搜索任务标题 → 结果区出现任务条目
  it('shows task search results when query matches a task title', () => {
    renderOpen();
    const input = getInput();
    fireEvent.change(input, { target: { value: '设备点检' } });
    expect(screen.getByText('设备点检整改')).toBeTruthy();
    // 已删除任务（deletedAt 非空）不出现在结果
    expect(screen.queryByText('已删除任务')).toBeNull();
  });

  // 15. 搜索笔记标题/正文 → 结果出现（遵守 noteVisibleTo 权限：他人私人区笔记不可见）
  it('shows note search results respecting visibility permissions', () => {
    renderOpen();
    const input = getInput();
    fireEvent.change(input, { target: { value: 'SPC' } });
    expect(screen.getByText('SPC控制图笔记')).toBeTruthy();
    // 他人私人区笔记不出现
    fireEvent.change(input, { target: { value: '私人日记' } });
    expect(screen.queryByText('私人日记')).toBeNull();
  });

  // 16. 搜索成员名（仅 active）
  it('shows active member results only', () => {
    renderOpen();
    const input = getInput();
    fireEvent.change(input, { target: { value: '王五' } });
    expect(screen.queryByText('王五')).toBeNull(); // inactive 不可见
    fireEvent.change(input, { target: { value: '张三' } });
    expect(screen.getByText('张三')).toBeTruthy();
  });

  // 17. 点击任务结果 → 关闭面板并触发 open-detail 导航
  it('closes palette and dispatches tbh-open-detail on task result click', () => {
    renderOpen();
    const input = getInput();
    fireEvent.change(input, { target: { value: '工艺参数' } });
    const btn = screen.getByText('工艺参数评审').closest('button')!;
    fireEvent.click(btn);
    expect(onClose).toHaveBeenCalled();
    expect(onPageChange).toHaveBeenCalledWith('tasks');
  });

  // 18. 空查询不显示搜索结果组
  it('does not show search results section when query is empty', () => {
    renderOpen();
    expect(screen.queryByText('搜索结果')).toBeNull();
  });
});
