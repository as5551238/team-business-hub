/**
 * 批量模式下按住鼠标划过多行，选中划过的这一段（useDragSelect）。
 * 在某一行上按下鼠标、移到别的行上、松开：起点到终点之间的行全部选中；松开时的那一下点击不会把终点行取消选中。
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { useDragSelect } from './useDragSelect';

function Harness({ enabled }: { enabled: boolean }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  useDragSelect({ enabled, selectedIds: selected, setSelectedIds: setSelected });
  return (
    <div>
      {['a', 'b', 'c', 'd'].map(id => (
        <div key={id} data-testid={`row-${id}`} data-batch-row-id={id} onClick={() => setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; })}>
          <span>{id}</span>
          <button data-testid={`btn-${id}`}>操作</button>
        </div>
      ))}
      <output data-testid="out">{[...selected].join(',')}</output>
    </div>
  );
}
const out = () => document.querySelector('[data-testid="out"]')!.textContent;

afterEach(cleanup);

describe('按住鼠标划过多行', () => {
  it('从第 1 行按下、划到第 3 行松开：前三行都选中', () => {
    render(<Harness enabled />);
    fireEvent.mouseDown(document.querySelector('[data-testid="row-a"] span')!, { button: 0 });
    fireEvent.mouseOver(document.querySelector('[data-testid="row-b"] span')!);
    fireEvent.mouseOver(document.querySelector('[data-testid="row-c"] span')!);
    fireEvent.mouseUp(document);
    expect(out()).toBe('a,b,c');
  });

  it('划动时经过的行先逐个选中，划回起点保持已选中的不变', () => {
    render(<Harness enabled />);
    fireEvent.mouseDown(document.querySelector('[data-testid="row-a"] span')!, { button: 0 });
    fireEvent.mouseOver(document.querySelector('[data-testid="row-c"] span')!);
    expect(out()).toBe('a,b,c');
    fireEvent.mouseOver(document.querySelector('[data-testid="row-a"] span')!);
    expect(out()).toBe('a,b,c');
    fireEvent.mouseUp(document);
  });

  it('松开鼠标后的那一下点击被拦截，不会把终点行取消选中', () => {
    render(<Harness enabled />);
    const start = document.querySelector('[data-testid="row-a"] span')!;
    const end = document.querySelector('[data-testid="row-c"] span')!;
    fireEvent.mouseDown(start, { button: 0 });
    fireEvent.mouseOver(end);
    fireEvent.mouseUp(document);
    // 浏览器会在按下与松开的共同祖先上产生 click；这里模拟它落在终点行上
    fireEvent.click(end);
    expect(out()).toBe('a,b,c');
    // 之后的普通点击恢复为“点击整行”
    fireEvent.click(end);
    expect(out()).toBe('a,b');
  });

  it('按下在行里的按钮上、或不是左键、或按住了 Shift：不开始划选', () => {
    render(<Harness enabled />);
    fireEvent.mouseDown(document.querySelector('[data-testid="btn-a"]')!, { button: 0 });
    fireEvent.mouseOver(document.querySelector('[data-testid="row-c"] span')!);
    fireEvent.mouseUp(document);
    fireEvent.mouseDown(document.querySelector('[data-testid="row-a"] span')!, { button: 2 });
    fireEvent.mouseOver(document.querySelector('[data-testid="row-c"] span')!);
    fireEvent.mouseUp(document);
    fireEvent.mouseDown(document.querySelector('[data-testid="row-a"] span')!, { button: 0, shiftKey: true });
    fireEvent.mouseOver(document.querySelector('[data-testid="row-c"] span')!);
    fireEvent.mouseUp(document);
    expect(out()).toBe('');
  });

  it('没有启用时（不是批量模式）不响应划动', () => {
    render(<Harness enabled={false} />);
    fireEvent.mouseDown(document.querySelector('[data-testid="row-a"] span')!, { button: 0 });
    fireEvent.mouseOver(document.querySelector('[data-testid="row-c"] span')!);
    fireEvent.mouseUp(document);
    expect(out()).toBe('');
  });
});

describe('按住鼠标划过多行：拦截标记不会残留', () => {
  it('划过别的行后没有产生点击，下一次正常点击不会被吞掉', () => {
    render(<Harness enabled />);
    fireEvent.mouseDown(document.querySelector('[data-testid="row-a"] span')!, { button: 0 });
    fireEvent.mouseOver(document.querySelector('[data-testid="row-c"] span')!);
    fireEvent.mouseUp(document);
    // 模拟在窗口外松开：没有随之产生点击；之后用户重新按下并点击另一行
    fireEvent.mouseDown(document.querySelector('[data-testid="row-d"] span')!, { button: 0 });
    fireEvent.mouseUp(document);
    fireEvent.click(document.querySelector('[data-testid="row-d"] span')!);
    expect(out()).toBe('a,b,c,d');
  });
});
