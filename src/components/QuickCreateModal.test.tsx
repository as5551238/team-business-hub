import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// 用 vi.hoisted 管理 mock，确保 vi.mock 工厂能安全引用（工厂会被提升到顶部执行）
const mocks = vi.hoisted(() => ({
  mockDispatch: vi.fn(),
  mockState: {
    members: [
      { id: 'u1', name: 'Alice', status: 'active' },
      { id: 'u2', name: 'Bob', status: 'inactive' },
    ],
    currentUser: { id: 'u1', name: 'Alice' },
    goals: [],
    projects: [],
    tasks: [],
  },
}));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.mockState, dispatch: mocks.mockDispatch }),
}));

import { QuickCreateModal } from './QuickCreateModal';

describe('QuickCreateModal', () => {
  let onClose: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    cleanup();

    // jsdom 缺少 requestAnimationFrame 实际渲染，useFocusTrap 依赖它
    if (!window.requestAnimationFrame) {
      window.requestAnimationFrame = (cb: FrameRequestCallback) =>
        setTimeout(() => cb(Date.now()), 0) as unknown as number;
    }
    if (!window.cancelAnimationFrame) {
      window.cancelAnimationFrame = (id: number) => clearTimeout(id);
    }
    // input.onFocus 里会调用 scrollIntoView，jsdom 缺失需 polyfill
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }

    onClose = vi.fn();
    mocks.mockDispatch.mockClear();
  });

  // Helper
  const renderOpen = (overrides: Record<string, unknown> = {}) =>
    render(<QuickCreateModal open={true} onClose={onClose} {...overrides} />);

  const getCreateButton = () =>
    screen.getByRole('button', { name: /创建(任务|目标|项目)/ });

  const getTitleInput = () => screen.getByPlaceholderText(/标题/);

  // 1. open=false 时不渲染
  it('does not render when open is false', () => {
    render(<QuickCreateModal open={false} onClose={onClose} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // 2. open=true 时渲染模态框
  it('renders the modal when open is true', () => {
    renderOpen();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(dialog).toHaveAttribute('aria-label', '快速创建');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  // 3. 显示标题输入框
  it('shows the title input', () => {
    renderOpen();
    const input = getTitleInput();
    expect(input).toBeTruthy();
    expect(input).toHaveAttribute('type', 'text');
    // 默认 type=task，placeholder 提示任务标题（vitest .toMatch 直接对字符串做正则匹配）
    expect((getTitleInput() as HTMLInputElement).placeholder).toMatch(/任务标题/);
  });

  // 4. 标题为空时创建按钮 disabled
  it('disables the create button when title is empty', () => {
    renderOpen();
    expect(getCreateButton()).toBeDisabled();
  });

  // 5. 输入标题后创建按钮可用
  it('enables the create button after typing a title', () => {
    renderOpen();
    const input = getTitleInput();
    fireEvent.change(input, { target: { value: '写单元测试' } });
    expect(getCreateButton()).toBeEnabled();
  });

  // 6. Enter 键提交（dispatch + onClose）
  it('submits on Enter key', () => {
    renderOpen();
    const input = getTitleInput();
    fireEvent.change(input, { target: { value: '调研竞品' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.mockDispatch).toHaveBeenCalledTimes(1);
    // default type=task → dispatch ADD_TASK
    expect(mocks.mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ADD_TASK',
        payload: expect.objectContaining({ title: '调研竞品', leaderId: 'u1' }),
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // 6b. Shift+Enter 不提交
  it('does not submit on Shift+Enter', () => {
    renderOpen();
    const input = getTitleInput();
    fireEvent.change(input, { target: { value: '不提交' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(mocks.mockDispatch).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  // 7. Escape 键关闭
  it('closes on Escape key', () => {
    renderOpen();
    fireEvent.keyDown(getTitleInput(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // 8. 点击遮罩关闭
  it('closes when clicking the backdrop', () => {
    renderOpen();
    const dialog = screen.getByRole('dialog');
    const backdrop = dialog.parentElement!;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // 8b. 点击内部不关闭（stopPropagation）
  it('does not close when clicking inside the modal', () => {
    renderOpen();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
  });

  // 9. 类型切换按钮渲染正确，且可切换
  it('renders task/goal/project type switcher and switches type', () => {
    renderOpen();

    // 三个 type 切换按钮 + 关闭按钮(X) + 创建按钮，但 X 无文字 —— 用文字定位三个类型按钮
    expect(screen.getByText('任务')).toBeTruthy();
    expect(screen.getByText('目标')).toBeTruthy();
    expect(screen.getByText('项目')).toBeTruthy();

    // 默认 task，创建按钮文案为"创建任务"
    expect(getCreateButton()).toHaveTextContent('创建任务');

    // 切换到 goal
    fireEvent.click(screen.getByText('目标'));
    expect(getCreateButton()).toHaveTextContent('创建目标');
    // placeholder 也应随 type 变化
    expect((getTitleInput() as HTMLInputElement).placeholder).toMatch(/目标标题/);

    // 切换到 project
    fireEvent.click(screen.getByText('项目'));
    expect(getCreateButton()).toHaveTextContent('创建项目');
  });

  // 9b. 切换到 goal 后 Enter 提交触发 ADD_GOAL
  it('dispatches ADD_GOAL when submitting in goal mode', () => {
    renderOpen();
    fireEvent.click(screen.getByText('目标'));
    const input = getTitleInput();
    fireEvent.change(input, { target: { value: 'Q3 目标' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ADD_GOAL',
        payload: expect.objectContaining({ title: 'Q3 目标' }),
      }),
    );
  });

  // 9c. 切换到 project 后 Enter 提交触发 ADD_PROJECT
  it('dispatches ADD_PROJECT when submitting in project mode', () => {
    renderOpen();
    fireEvent.click(screen.getByText('项目'));
    const input = getTitleInput();
    fireEvent.change(input, { target: { value: '新项目' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ADD_PROJECT',
        payload: expect.objectContaining({ title: '新项目' }),
      }),
    );
  });

  // 10. initialType 控制初始类型
  it('respects initialType prop', () => {
    renderOpen({ initialType: 'goal' });
    expect(getCreateButton()).toHaveTextContent('创建目标');
    expect((getTitleInput() as HTMLInputElement).placeholder).toMatch(/目标标题/);
  });

  // 11. 仅渲染 active 成员为负责人选项
  it('lists only active members in the leader select', () => {
    renderOpen();
    // label 与 select 无 for 关联，按 role 顺序定位：第 1 个 combobox 是负责人
    const selects = screen.getAllByRole('combobox');
    const leaderSelect = selects[0];
    const options = leaderSelect.querySelectorAll('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Alice');
  });

  // 12. 点击创建按钮等价于提交
  it('submits when clicking the create button', () => {
    renderOpen();
    fireEvent.change(getTitleInput(), { target: { value: '按钮提交' } });
    fireEvent.click(getCreateButton());
    expect(mocks.mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'ADD_TASK' }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // 13. 标题为空时 Enter 不提交
  it('does not submit when title is empty on Enter', () => {
    renderOpen();
    fireEvent.keyDown(getTitleInput(), { key: 'Enter' });
    expect(mocks.mockDispatch).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
