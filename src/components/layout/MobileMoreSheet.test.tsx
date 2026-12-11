import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MobileMoreSheet } from './MobileMoreSheet';

// jsdom 无 matchMedia —— stub（standalone=false 分支）
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

describe('MobileMoreSheet — 移动端"更多"抽屉', () => {
  let onClose: ReturnType<typeof vi.fn>;
  let onNavigate: ReturnType<typeof vi.fn>;
  let onToggleTheme: ReturnType<typeof vi.fn>;
  let onToggleDensity: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    cleanup();
    onClose = vi.fn();
    onNavigate = vi.fn();
    onToggleTheme = vi.fn();
    onToggleDensity = vi.fn();
    localStorage.clear();
  });

  const renderSheet = (overrides: Record<string, unknown> = {}) =>
    render(
      <MobileMoreSheet
        open={true}
        onClose={onClose}
        currentPage="dashboard"
        onNavigate={onNavigate}
        theme="system"
        onToggleTheme={onToggleTheme}
        density="comfortable"
        onToggleDensity={onToggleDensity}
        {...overrides}
      />,
    );

  // 1. open=false 不渲染
  it('does not render when closed', () => {
    render(<MobileMoreSheet open={false} onClose={onClose} currentPage="dashboard" onNavigate={onNavigate} theme="system" onToggleTheme={onToggleTheme} density="comfortable" onToggleDensity={onToggleDensity} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // 2. 承载 4 个次级页面入口（项目/洞察/管理/隐私）— 移动端功能对齐桌面
  it('renders all secondary navigation entries for desktop parity', () => {
    renderSheet();
    expect(screen.getByText('项目中心')).toBeTruthy();
    expect(screen.getByText('数据洞察')).toBeTruthy();
    expect(screen.getByText('管理中心')).toBeTruthy();
    expect(screen.getByText('隐私设置')).toBeTruthy();
  });

  // 3. 点击导航：调用 onNavigate 且关闭抽屉
  it('navigates and closes on entry click', () => {
    renderSheet();
    fireEvent.click(screen.getByText('项目中心'));
    expect(onNavigate).toHaveBeenCalledWith('projects');
    expect(onClose).toHaveBeenCalled();
  });

  // 4. 当前页面高亮（projects 在"更多"中时）
  it('highlights current page entry', () => {
    renderSheet({ currentPage: 'admin' });
    const adminBtn = screen.getByText('管理中心').closest('button');
    expect(adminBtn?.className).toContain('bg-primary/10');
  });

  // 5. 快捷开关：主题与密度
  it('toggles theme and density from quick switches', () => {
    renderSheet();
    fireEvent.click(screen.getByText('外观'));
    expect(onToggleTheme).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('信息密度'));
    expect(onToggleDensity).toHaveBeenCalledTimes(1);
  });

  // 6. 未安装时展示"添加到桌面"永久主动入口（不受横幅冷却限制）
  it('always shows the install entry when not standalone', () => {
    renderSheet();
    expect(screen.getByText('添加到桌面')).toBeTruthy();
    expect(screen.getByRole('button', { name: /安装|查看安装步骤/ })).toBeTruthy();
  });

  // 7. 主题文案随 theme 值变化
  it('reflects current theme label', () => {
    renderSheet({ theme: 'dark' });
    expect(screen.getByText('深色模式 · 点击切换')).toBeTruthy();
  });

  // 7.1 选择施耐德风格主题时，名称要显示对
  it('shows the schneider theme name when it is selected', () => {
    renderSheet({ theme: 'schneider' });
    expect(screen.getByText('施耐德风格主题 · 点击切换')).toBeTruthy();
  });

  // 7.2 其余三种主题的说法保持不变
  it.each([
    ['light', '浅色模式 · 点击切换'],
    ['system', '跟随系统 · 点击切换'],
    ['dark', '深色模式 · 点击切换'],
  ])('keeps the original label for the %s theme', (theme, label) => {
    renderSheet({ theme });
    expect(screen.getByText(label)).toBeTruthy();
  });

  // 8. Escape 关闭
  it('closes on Escape key', () => {
    renderSheet();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
