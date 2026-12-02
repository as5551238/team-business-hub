import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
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
  const getInput = () => screen.getByPlaceholderText(/输入命令或关键词/);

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
});
