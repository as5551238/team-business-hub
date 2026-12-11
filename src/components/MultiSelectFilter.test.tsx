/**
 * 筛选下拉框（状态、紧急程度、重要程度、分类、标签共用的组件）：
 * 点选项切换选中状态、清除、受控显示，以及点击组件外面和按 Esc 键收起。
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MultiSelectFilter } from './MultiSelectFilter';

const OPTIONS = [
  { value: 'todo', label: '待处理' },
  { value: 'in_progress', label: '进行中' },
  { value: 'done', label: '已完成' },
  { value: 'blocked', label: '已阻塞' },
];

afterEach(cleanup);

/** 与三个列表页面相同的用法：选中的值放在页面自己的状态里，下拉框只负责通知 */
function Harness({ initial = [] }: { initial?: string[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set(initial));
  return (
    <MultiSelectFilter
      label="状态"
      options={OPTIONS}
      selected={selected}
      onToggle={value => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(value)) next.delete(value); else next.add(value);
        return next;
      })}
      onClear={() => setSelected(new Set())}
    />
  );
}

const trigger = () => screen.getByTestId('filter-trigger-状态');
const menu = () => screen.getByTestId('filter-menu-状态');
const option = (label: string) => screen.getByRole('checkbox', { name: label }) as HTMLInputElement;
const noop = () => {};

describe('筛选下拉框：点选项切换选中状态', () => {
  it('点一下展开选项，再点一下收起', () => {
    render(<Harness />);
    expect(screen.queryByTestId('filter-menu-状态')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger());
    expect(menu()).toBeTruthy();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(OPTIONS.map(o => option(o.label).checked)).toEqual([false, false, false, false]);
    fireEvent.click(trigger());
    expect(screen.queryByTestId('filter-menu-状态')).toBeNull();
  });

  it('点一个选项选中它，再点一次取消选中；下拉框保持展开，可以接着选别的', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.click(option('已完成'));
    expect(option('已完成').checked).toBe(true);
    expect(menu()).toBeTruthy();

    fireEvent.click(option('已阻塞'));
    expect([option('已完成').checked, option('已阻塞').checked, option('待处理').checked]).toEqual([true, true, false]);
    expect(trigger().textContent).toBe('状态2');

    fireEvent.click(option('已完成'));
    expect(option('已完成').checked).toBe(false);
    expect(trigger().textContent).toBe('状态1');
  });

  it('点选项上的文字也能切换', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByText('进行中'));
    expect(option('进行中').checked).toBe(true);
  });

  it('选项可以获得焦点，用键盘也能切换', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    const box = option('已阻塞');
    act(() => box.focus());
    expect(document.activeElement).toBe(box);
    // 键盘按空格时，浏览器会对获得焦点的复选框触发一次点击
    fireEvent.click(box);
    expect(option('已阻塞').checked).toBe(true);
  });

  it('点选项时把被点的那个选项的值告诉外部；下拉框自己不保存选中状态', () => {
    const onToggle = vi.fn();
    render(<MultiSelectFilter label="状态" options={OPTIONS} selected={new Set()} onToggle={onToggle} onClear={noop} />);
    fireEvent.click(trigger());
    fireEvent.click(option('待处理'));
    fireEvent.click(option('已阻塞'));
    expect(onToggle.mock.calls).toEqual([['todo'], ['blocked']]);
    // 外部没有更新已选的值，下拉框显示的就还是没有选中
    expect(option('待处理').checked).toBe(false);
    expect(trigger().textContent).toBe('状态');
  });
});

describe('筛选下拉框：清除', () => {
  it('点「清除筛选」清空已选的值', () => {
    render(<Harness initial={['todo', 'done']} />);
    expect(trigger().textContent).toBe('状态2');
    fireEvent.click(trigger());
    expect([option('待处理').checked, option('已完成').checked]).toEqual([true, true]);

    fireEvent.click(screen.getByTestId('filter-clear-状态'));
    expect(trigger().textContent).toBe('状态');
    fireEvent.click(trigger());
    expect(OPTIONS.every(o => !option(o.label).checked)).toBe(true);
    // 清空后不再显示「清除筛选」
    expect(screen.queryByTestId('filter-clear-状态')).toBeNull();
  });

  it('点触发按钮上的叉也清空已选的值', () => {
    render(<Harness initial={['todo']} />);
    fireEvent.click(screen.getByTestId('filter-trigger-clear-状态'));
    expect(trigger().textContent).toBe('状态');
  });
});

describe('筛选下拉框：显示外部传入的已选值', () => {
  it('已选的值显示为选中，触发按钮上写着数量', () => {
    render(
      <MultiSelectFilter label="状态" options={OPTIONS} selected={new Set(['done', 'blocked'])} onToggle={noop} onClear={noop} />,
    );
    expect(trigger().textContent).toBe('状态2');
    fireEvent.click(trigger());
    expect(OPTIONS.map(o => option(o.label).checked)).toEqual([false, false, true, true]);
  });

  it('外部更新已选的值后，下拉框跟着变化', () => {
    const view = render(<MultiSelectFilter label="状态" options={OPTIONS} selected={new Set(['done'])} onToggle={noop} onClear={noop} />);
    fireEvent.click(trigger());
    expect(option('已完成').checked).toBe(true);

    view.rerender(<MultiSelectFilter label="状态" options={OPTIONS} selected={new Set(['todo'])} onToggle={noop} onClear={noop} />);
    expect(option('已完成').checked).toBe(false);
    expect(option('待处理').checked).toBe(true);
    expect(trigger().textContent).toBe('状态1');
  });
});

describe('筛选下拉框：收起', () => {
  it('点击组件外面时收起；点在下拉框里面不收起', () => {
    render(
      <>
        <div data-testid="outside">页面上的其他内容</div>
        <Harness />
      </>,
    );
    fireEvent.click(trigger());
    fireEvent.mouseDown(menu());
    expect(menu()).toBeTruthy();
    fireEvent.mouseDown(screen.getByTestId('outside'));
    expect(screen.queryByTestId('filter-menu-状态')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('按 Esc 键收起', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    expect(menu()).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('filter-menu-状态')).toBeNull();
  });
});
