/**
 * 浮动窗口在手机上的显示（2026-12-19 减负）：手机上点「展开到浮动窗口」时，
 * 面板要整个落在屏幕里，右上角的全屏、关闭按钮才点得到；电脑上位置和大小与原来相同。
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import NoteOverlay from './NoteOverlay';

function setViewport(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
}

afterEach(() => { cleanup(); setViewport(1024, 768); });

describe('浮动窗口在手机上的位置和大小', () => {
  it('电脑上：位置和大小是默认值（左 80、上 60、600×500）', () => {
    const { container } = render(<NoteOverlay open onClose={vi.fn()} title="笔记"><div>内容</div></NoteOverlay>);
    const panel = container.firstElementChild as HTMLElement;
    expect([panel.style.left, panel.style.top, panel.style.width, panel.style.height]).toEqual(['80px', '60px', '600px', '500px']);
  });

  it('先关闭、后打开（使用时的顺序）：打开时也会应用位置和大小', () => {
    const { container, rerender } = render(<NoteOverlay open={false} onClose={vi.fn()} title="笔记"><div>内容</div></NoteOverlay>);
    expect(container.firstElementChild).toBeNull();
    rerender(<NoteOverlay open onClose={vi.fn()} title="笔记"><div>内容</div></NoteOverlay>);
    const panel = container.firstElementChild as HTMLElement;
    expect([panel.style.left, panel.style.top, panel.style.width, panel.style.height]).toEqual(['80px', '60px', '600px', '500px']);
  });

  it('手机上（390 宽）：面板收进屏幕里，关闭按钮在屏幕内', () => {
    setViewport(390, 844);
    const onClose = vi.fn();
    const { container } = render(<NoteOverlay open onClose={onClose} title="笔记"><div>内容</div></NoteOverlay>);
    const panel = container.firstElementChild as HTMLElement;
    expect(panel.style.left).toBe('8px');
    expect(parseFloat(panel.style.width)).toBeLessThanOrEqual(390 - 8);
    const close = screen.getByRole('button', { name: '关闭' });
    expect(close.className).toContain('min-h-[44px]');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
