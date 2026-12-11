/**
 * 电脑端右上角悬浮的「新建」按钮
 * 点开后有三个选项（新建目标、新建项目、新建任务）；点击按钮以外的位置或按 Esc 键时收起菜单。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FloatingCreateButton } from './FloatingCreateButton';

const onCreate = vi.fn();
const renderButton = (visible = true) => render(<FloatingCreateButton visible={visible} onCreate={onCreate} />);

beforeEach(() => onCreate.mockReset());
afterEach(cleanup);

describe('悬浮的「新建」按钮', () => {
  it('不显示时什么都不渲染', () => {
    const view = renderButton(false);
    expect(view.container).toBeEmptyDOMElement();
  });

  it('默认只有一个按钮，菜单是收起的；按钮的提示文字和读屏名称都是“新建”', () => {
    renderButton();
    const button = screen.getByTestId('floating-create');
    expect(button.getAttribute('title')).toBe('新建');
    expect(button.getAttribute('aria-label')).toBe('新建');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
    // 按钮固定在窗口右上角，只在电脑端显示
    const root = screen.getByTestId('floating-create-root');
    expect(root.className).toContain('fixed');
    expect(root.className).toContain('md:block');
    // 层级低于详情抽屉的遮罩（40）和抽屉（50）：抽屉打开时不会挡住抽屉里的关闭按钮
    expect(root.className).toContain('z-30');
  });

  it('点一下展开三个选项，顺序是新建目标、新建项目、新建任务', () => {
    renderButton();
    fireEvent.click(screen.getByTestId('floating-create'));
    const menu = screen.getByTestId('floating-create-menu');
    expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['新建目标', '新建项目', '新建任务']);
    expect(screen.getByTestId('floating-create').getAttribute('aria-expanded')).toBe('true');
  });

  it('再点一下按钮收起菜单', () => {
    renderButton();
    fireEvent.click(screen.getByTestId('floating-create'));
    fireEvent.click(screen.getByTestId('floating-create'));
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
  });

  it('点其中一个选项：告诉外层选了哪一种，然后收起菜单', () => {
    renderButton();
    fireEvent.click(screen.getByTestId('floating-create'));
    fireEvent.click(screen.getByRole('menuitem', { name: '新建项目' }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith('project');
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
  });

  it('点击按钮以外的位置时收起菜单', () => {
    render(
      <div>
        <button>页面上的其他按钮</button>
        <FloatingCreateButton visible onCreate={onCreate} />
      </div>,
    );
    fireEvent.click(screen.getByTestId('floating-create'));
    expect(screen.getByTestId('floating-create-menu')).toBeTruthy();
    fireEvent.pointerDown(screen.getByText('页面上的其他按钮'));
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
  });

  it('按 Esc 键收起菜单，并把焦点放回按钮', () => {
    renderButton();
    const button = screen.getByTestId('floating-create');
    fireEvent.click(button);
    // 打开后焦点在第一个选项上
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: '新建目标' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('菜单打开期间按键不是 Esc 不会收起', () => {
    renderButton();
    fireEvent.click(screen.getByTestId('floating-create'));
    fireEvent.keyDown(document, { key: 'a' });
    expect(screen.getByTestId('floating-create-menu')).toBeTruthy();
  });

  it('菜单打开时按钮被隐藏，之后重新显示时菜单是收起的', () => {
    const view = render(<FloatingCreateButton visible onCreate={onCreate} />);
    fireEvent.click(screen.getByTestId('floating-create'));
    expect(screen.getByTestId('floating-create-menu')).toBeTruthy();
    view.rerender(<FloatingCreateButton visible={false} onCreate={onCreate} />);
    expect(view.container).toBeEmptyDOMElement();
    act(() => { view.rerender(<FloatingCreateButton visible onCreate={onCreate} />); });
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
  });
});
