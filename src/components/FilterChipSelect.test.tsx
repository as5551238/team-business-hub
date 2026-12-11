/**
 * 筛选按钮 FilterChipSelect（目标页的「人员」是多选，「时间」是单选）：
 * - 点选项切换选中状态：点复选框、点整行文字都能切换
 * - 显示完全跟随外部传入的已选值
 * - 清除筛选
 * - 点击组件外面、按 Esc 键收起
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { FilterChipSelect } from './FilterChipSelect';

const PEOPLE = [
  { value: 'li', label: '李雷' },
  { value: 'zhao', label: '赵敏' },
  { value: 'wang', label: '王管理' },
];
const TIME_OPTIONS = [
  { value: 'all', label: '全部时间' },
  { value: 'today', label: '今天' },
  { value: 'this_week', label: '本周' },
  { value: 'this_month', label: '本月' },
];
const TIME_LABELS: Record<string, string> = { today: '今天', this_week: '本周', this_month: '本月' };
const noop = () => {};

/** 与目标页「人员」筛选相同的用法：已选的值放在页面自己的状态里，筛选按钮只负责通知 */
function PeopleHarness({ initial = [] }: { initial?: string[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set(initial));
  return (
    <FilterChipSelect
      label="人员"
      options={PEOPLE}
      selected={selected}
      onSelect={value => setSelected(new Set(Array.isArray(value) ? value : [value]))}
      onClear={() => setSelected(new Set())}
      multiple
    />
  );
}

/** 与目标页「时间」筛选相同的用法：只选一个；选了之后按钮上显示选中项的名字 */
function TimeHarness({ initial = 'all' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <FilterChipSelect
      label={value === 'all' ? '时间' : TIME_LABELS[value] || '时间'}
      options={TIME_OPTIONS}
      selected={value}
      onSelect={picked => setValue(Array.isArray(picked) ? picked[0] : picked)}
      onClear={() => setValue('all')}
    />
  );
}

const checkbox = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
const peopleTrigger = () => screen.getByTestId('filter-trigger-人员');
const peopleMenu = () => screen.getByTestId('filter-menu-人员');

afterEach(cleanup);

describe('多选（人员）：点选项切换选中状态', () => {
  it('点一下展开选项，再点一下收起', () => {
    render(<PeopleHarness />);
    expect(screen.queryByTestId('filter-menu-人员')).toBeNull();
    expect(peopleTrigger().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(peopleTrigger());
    expect(peopleMenu()).toBeTruthy();
    expect(peopleTrigger().getAttribute('aria-expanded')).toBe('true');
    expect(PEOPLE.map(person => checkbox(person.label).checked)).toEqual([false, false, false]);
    fireEvent.click(peopleTrigger());
    expect(screen.queryByTestId('filter-menu-人员')).toBeNull();
  });

  it('点一个选项选中它，再点一次取消选中；保持展开，可以接着选别的', () => {
    render(<PeopleHarness />);
    fireEvent.click(peopleTrigger());
    fireEvent.click(checkbox('赵敏'));
    expect(checkbox('赵敏').checked).toBe(true);
    expect(peopleMenu()).toBeTruthy();

    fireEvent.click(checkbox('王管理'));
    expect([checkbox('赵敏').checked, checkbox('王管理').checked, checkbox('李雷').checked]).toEqual([true, true, false]);
    expect(peopleTrigger().textContent).toBe('人员2');

    fireEvent.click(checkbox('赵敏'));
    expect(checkbox('赵敏').checked).toBe(false);
    expect(peopleTrigger().textContent).toBe('人员1');
  });

  it('点选项上的文字也能切换（点整行都有效）', () => {
    render(<PeopleHarness />);
    fireEvent.click(peopleTrigger());
    fireEvent.click(screen.getByText('李雷'));
    expect(checkbox('李雷').checked).toBe(true);
  });

  it('选项可以获得焦点，用键盘也能切换', () => {
    render(<PeopleHarness />);
    fireEvent.click(peopleTrigger());
    const box = checkbox('王管理');
    box.focus();
    expect(document.activeElement).toBe(box);
    // 键盘按空格时，浏览器会对获得焦点的复选框触发一次点击
    fireEvent.click(box);
    expect(checkbox('王管理').checked).toBe(true);
  });

  it('点选项时把新的已选列表告诉外部；外部没有更新时，显示不变', () => {
    const onSelect = vi.fn();
    render(<FilterChipSelect label="人员" options={PEOPLE} selected={new Set()} onSelect={onSelect} onClear={noop} multiple />);
    fireEvent.click(peopleTrigger());
    fireEvent.click(checkbox('李雷'));
    expect(onSelect.mock.calls).toEqual([[['li']]]);
    // 外部没有更新已选的值，选项显示的就还是没有选中
    expect(checkbox('李雷').checked).toBe(false);
    expect(peopleTrigger().textContent).toBe('人员');
  });

  it('点选项时，在原来已选的基础上加上或去掉这一个', () => {
    const onSelect = vi.fn();
    render(<FilterChipSelect label="人员" options={PEOPLE} selected={new Set(['li', 'zhao'])} onSelect={onSelect} onClear={noop} multiple />);
    fireEvent.click(peopleTrigger());
    fireEvent.click(checkbox('王管理'));
    expect(onSelect.mock.calls).toEqual([[['li', 'zhao', 'wang']]]);
    fireEvent.click(checkbox('李雷'));
    expect(onSelect.mock.calls).toEqual([[['li', 'zhao', 'wang']], [['zhao']]]);
  });
});

describe('多选（人员）：显示外部传入的已选值', () => {
  it('已选的值显示为选中，按钮上写着数量', () => {
    render(<FilterChipSelect label="人员" options={PEOPLE} selected={new Set(['zhao', 'wang'])} onSelect={noop} onClear={noop} multiple />);
    expect(peopleTrigger().textContent).toBe('人员2');
    fireEvent.click(peopleTrigger());
    expect(PEOPLE.map(person => checkbox(person.label).checked)).toEqual([false, true, true]);
  });

  it('外部更新已选的值后，选项跟着变化', () => {
    const view = render(<FilterChipSelect label="人员" options={PEOPLE} selected={new Set(['li'])} onSelect={noop} onClear={noop} multiple />);
    fireEvent.click(peopleTrigger());
    expect(checkbox('李雷').checked).toBe(true);

    view.rerender(<FilterChipSelect label="人员" options={PEOPLE} selected={new Set(['zhao'])} onSelect={noop} onClear={noop} multiple />);
    expect(checkbox('李雷').checked).toBe(false);
    expect(checkbox('赵敏').checked).toBe(true);
    expect(peopleTrigger().textContent).toBe('人员1');
  });
});

describe('多选（人员）：清除筛选', () => {
  it('点「清除筛选」清空已选的值；多选时保持展开', () => {
    render(<PeopleHarness initial={['li', 'wang']} />);
    fireEvent.click(peopleTrigger());
    fireEvent.click(screen.getByTestId('filter-clear-人员'));
    expect(peopleTrigger().textContent).toBe('人员');
    expect(PEOPLE.every(person => !checkbox(person.label).checked)).toBe(true);
    // 清空后不再显示「清除筛选」
    expect(screen.queryByTestId('filter-clear-人员')).toBeNull();
  });

  it('点触发按钮上的叉也清空已选的值', () => {
    render(<PeopleHarness initial={['li']} />);
    fireEvent.click(screen.getByTestId('filter-trigger-clear-人员'));
    expect(peopleTrigger().textContent).toBe('人员');
  });
});

describe('单选（时间）：点选项切换选中状态', () => {
  const timeTrigger = () => screen.getByTestId('filter-trigger-时间');

  it('点一个选项选中它并收起，按钮上显示选中项的名字', () => {
    render(<TimeHarness />);
    fireEvent.click(timeTrigger());
    expect(TIME_OPTIONS.map(option => radio(option.label).checked)).toEqual([true, false, false, false]);

    fireEvent.click(radio('本周'));
    expect(screen.queryByTestId('filter-menu-时间')).toBeNull();
    expect(screen.getByTestId('filter-trigger-本周').textContent).toBe('本周');
  });

  it('再打开时，刚才选的那一项是选中的；换成别的选项后跟着变', () => {
    render(<TimeHarness />);
    fireEvent.click(timeTrigger());
    fireEvent.click(radio('本周'));
    fireEvent.click(screen.getByTestId('filter-trigger-本周'));
    expect(TIME_OPTIONS.map(option => radio(option.label).checked)).toEqual([false, false, true, false]);

    fireEvent.click(screen.getByText('本月'));
    expect(screen.getByTestId('filter-trigger-本月').textContent).toBe('本月');
  });

  it('点已经选中的那一行，也收起下拉框', () => {
    render(<TimeHarness initial="today" />);
    fireEvent.click(screen.getByTestId('filter-trigger-今天'));
    fireEvent.click(radio('今天'));
    expect(screen.queryByTestId('filter-menu-时间')).toBeNull();
  });

  it('点选项时把被点的那个选项的值告诉外部；外部没有更新时，显示不变', () => {
    const onSelect = vi.fn();
    render(<FilterChipSelect label="时间" options={TIME_OPTIONS} selected="all" onSelect={onSelect} onClear={noop} />);
    fireEvent.click(timeTrigger());
    fireEvent.click(radio('本月'));
    expect(onSelect.mock.calls).toEqual([['this_month']]);
    // 下拉框已经收起；重新打开后，外部没有更新，选中的仍然是「全部时间」
    fireEvent.click(timeTrigger());
    expect(radio('本月').checked).toBe(false);
    expect(radio('全部时间').checked).toBe(true);
  });

  it('选了「全部时间」等于没有筛选：按钮上写「时间」，不显示清除筛选', () => {
    render(<TimeHarness initial="this_week" />);
    fireEvent.click(screen.getByTestId('filter-trigger-本周'));
    expect(screen.getByTestId('filter-clear-本周')).toBeTruthy();
    fireEvent.click(radio('全部时间'));
    expect(screen.getByTestId('filter-trigger-时间').textContent).toBe('时间');
  });
});

describe('单选（时间）：清除筛选', () => {
  it('点「清除筛选」恢复为没有筛选，并收起下拉框', () => {
    render(<TimeHarness initial="this_month" />);
    // 选中「本月」后，按钮上写的是「本月」
    fireEvent.click(screen.getByTestId('filter-trigger-本月'));
    fireEvent.click(screen.getByTestId('filter-clear-本月'));
    expect(screen.queryByTestId('filter-menu-本月')).toBeNull();
    expect(screen.getByTestId('filter-trigger-时间').textContent).toBe('时间');
  });

  it('点触发按钮上的叉也恢复为没有筛选', () => {
    render(<TimeHarness initial="today" />);
    fireEvent.click(screen.getByTestId('filter-trigger-clear-今天'));
    expect(screen.getByTestId('filter-trigger-时间').textContent).toBe('时间');
  });
});

describe('收起', () => {
  it('点击组件外面时收起；点在下拉框里面不收起', () => {
    render(
      <>
        <div data-testid="outside">页面上的其他内容</div>
        <PeopleHarness />
      </>,
    );
    fireEvent.click(peopleTrigger());
    fireEvent.mouseDown(peopleMenu());
    expect(peopleMenu()).toBeTruthy();
    fireEvent.mouseDown(screen.getByTestId('outside'));
    expect(screen.queryByTestId('filter-menu-人员')).toBeNull();
    expect(peopleTrigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('按 Esc 键收起（多选和单选都一样）', () => {
    render(<PeopleHarness />);
    fireEvent.click(peopleTrigger());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('filter-menu-人员')).toBeNull();

    cleanup();
    render(<TimeHarness />);
    fireEvent.click(screen.getByTestId('filter-trigger-时间'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('filter-menu-时间')).toBeNull();
  });
});
