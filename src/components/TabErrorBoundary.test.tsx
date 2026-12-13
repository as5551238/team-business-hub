/**
 * 页面分区的出错边界（各个出错边界共用 components/LoadErrorNotice 的提示）：
 * - 应用更新后页面文件取不到：说明原因，按钮是「刷新页面」
 * - 其他错误：显示错误内容，点「重试」后恢复显示
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { CHUNK_MISSING_TEXT } from '@/lib/chunkReload';
import { TabErrorBoundary } from './TabErrorBoundary';

const originalLocation = window.location;
afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  vi.restoreAllMocks();
});

/** 一渲染就抛出给定错误的组件 */
function Broken({ error }: { error: Error }): ReactNode { throw error; }

describe('页面分区的出错边界', () => {
  it('应用更新后页面文件取不到：说明原因，按钮是「刷新页面」，点一下重新加载页面', () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    render(<TabErrorBoundary name="任务中心"><Broken error={new TypeError('Failed to fetch dynamically imported module: x')} /></TabErrorBoundary>);
    const notice = screen.getByRole('alert');
    expect(notice.textContent).toContain('任务中心加载出错');
    expect(notice.textContent).toContain('应用刚刚更新过');
    expect(notice.textContent).not.toContain('dynamically imported module');
    fireEvent.click(screen.getByRole('button', { name: '刷新页面' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('按需加载时换成的那句说明，同样引导刷新页面', () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    render(<TabErrorBoundary name="帮助与更新说明"><Broken error={new Error(CHUNK_MISSING_TEXT)} /></TabErrorBoundary>);
    expect(screen.getByRole('alert').textContent).toContain(CHUNK_MISSING_TEXT);
    fireEvent.click(screen.getByRole('button', { name: '刷新页面' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('其他错误：显示错误内容，点「重试」后恢复显示', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    function Content() {
      if (broken) throw new Error('数据格式不对');
      return <div>正常内容</div>;
    }
    render(<TabErrorBoundary name="今日看板"><Content /></TabErrorBoundary>);
    const notice = screen.getByRole('alert');
    expect(notice.textContent).toContain('数据格式不对');
    expect(notice.textContent).not.toContain('应用刚刚更新过');
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(screen.getByText('正常内容')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
