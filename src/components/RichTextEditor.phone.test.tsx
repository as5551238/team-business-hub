/**
 * 富文本编辑器在手机上的两个参数（2026-12-19 减负，笔记编辑器使用）：
 * hideToolbar：不显示格式工具栏（手机上默认收起）；touch：按钮不小于 44×44 像素，颜色面板显示在工具栏下方，不会被横向滚动的工具栏裁掉。
 * 电脑端不传这两个参数，与原来相同。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

// 编辑器内核换成一个替身：只提供工具栏用到的几个方法
const chain: Record<string, () => unknown> = new Proxy({}, { get: () => () => chain });
const editor = {
  isActive: () => false,
  chain: () => chain,
  on: vi.fn(),
  off: vi.fn(),
  getHTML: () => '<p></p>',
  getJSON: () => ({ type: 'doc', content: [] }),
  state: { selection: { from: 1, to: 1, empty: true }, doc: { textBetween: () => '' } },
  view: { coordsAtPos: () => ({ left: 0, top: 0 }) },
};
vi.mock('@tiptap/react', () => ({
  useEditor: () => editor,
  EditorContent: () => <div data-testid="editor-content" />,
  ReactRenderer: class {},
  Mark: { create: () => ({}) },
  mergeAttributes: (...args: unknown[]) => Object.assign({}, ...args),
}));

import RichTextEditor from './RichTextEditor';

beforeEach(() => { editor.on.mockClear(); editor.off.mockClear(); });
afterEach(() => cleanup());

describe('富文本编辑器的手机样式', () => {
  it('不传参数（电脑端）：格式工具栏一直显示，颜色面板浮在按钮下方', () => {
    const { container } = render(<RichTextEditor initialContent="" onChange={vi.fn()} />);
    expect(container.querySelector('.rte-toolbar')).toBeTruthy();
    expect(container.querySelector('.rte-touch')).toBeNull();
    fireEvent.click(screen.getByTitle('字体颜色'));
    // 面板在工具栏里面（浮在按钮下方）
    expect(container.querySelector('.rte-toolbar [title="#ef4444"]')).toBeTruthy();
    expect(screen.queryByTestId('rte-font-colors')).toBeNull();
  });

  it('hideToolbar：不显示格式工具栏，正文还在', () => {
    const { container } = render(<RichTextEditor initialContent="" onChange={vi.fn()} hideToolbar />);
    expect(container.querySelector('.rte-toolbar')).toBeNull();
    expect(screen.getByTestId('editor-content')).toBeTruthy();
  });

  it('touch：工具栏带 rte-touch（按钮不小于 44×44 像素的样式只对它生效），颜色面板显示在工具栏下方的第二行', () => {
    const { container } = render(<RichTextEditor initialContent="" onChange={vi.fn()} touch />);
    expect(container.querySelector('.rte-touch')).toBeTruthy();
    const buttons = Array.from(container.querySelectorAll<HTMLElement>('.rte-toolbar .rte-btn'));
    expect(buttons.length).toBeGreaterThan(10);
    // 选区浮动工具条里的按钮也是同一个类名，样式一起生效
    const style = Array.from(document.querySelectorAll('style')).map(s => s.textContent || '').join('');
    expect(style).toContain('.rte-touch .rte-btn { min-width: 44px; min-height: 44px; }');
    fireEvent.click(screen.getByTitle('字体颜色'));
    const row = screen.getByTestId('rte-font-colors');
    expect(row.parentElement).toBe(container.querySelector('.rte-touch'));
    expect(row.querySelector('button')!.className).toContain('h-[44px]');
    expect(row.querySelector('button')!.className).toContain('w-[44px]');
    // 工具栏自己没有被撑开一个浮动的面板
    expect(container.querySelector('.rte-toolbar [title="#ef4444"]')).toBeNull();
    // 再点一次收起
    fireEvent.click(screen.getByTitle('字体颜色'));
    expect(screen.queryByTestId('rte-font-colors')).toBeNull();
  });
});
