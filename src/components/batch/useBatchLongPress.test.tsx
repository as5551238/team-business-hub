/**
 * 长按一条事项进入批量操作（手机上，手指按住约半秒）。
 * 测试环境没有触摸事件，这里用鼠标事件加上 pointerType 来模拟手指。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useBatchLongPress, BATCH_LONG_PRESS_MS } from './useBatchLongPress';

function pointer(el: Element, type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', init: { pointerType: 'touch' | 'mouse'; x: number; y: number }) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.x, clientY: init.y });
  Object.defineProperty(event, 'pointerType', { value: init.pointerType });
  fireEvent(el, event);
}

function Harness({ enabled, onLongPress }: { enabled: boolean; onLongPress: (id: string) => void }) {
  const ref = useBatchLongPress(onLongPress, enabled);
  return (
    <div ref={ref} data-testid="root">
      <div data-batch-row-id="a" data-testid="row-a"><span data-testid="row-a-text">任务甲</span><button type="button" data-testid="row-a-btn">按钮</button></div>
      <div data-batch-row-id="b" data-testid="row-b">任务乙</div>
      <p data-testid="outside">不在行里</p>
    </div>
  );
}

const touch = (x = 10, y = 10) => ({ pointerType: 'touch' as const, x, y });

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('长按一条事项进入批量操作', () => {
  it('手指按住一行约半秒：触发，并带上这一行的编号', () => {
    const onLongPress = vi.fn();
    render(<Harness enabled onLongPress={onLongPress} />);
    pointer(screen.getByTestId('row-a-text'), 'pointerdown', touch());
    expect(onLongPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(BATCH_LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onLongPress).toHaveBeenCalledWith('a');
  });

  it('手指很快就抬起、或者按住期间移动了（竖向滚动）：不触发', () => {
    const onLongPress = vi.fn();
    render(<Harness enabled onLongPress={onLongPress} />);
    const row = screen.getByTestId('row-a');
    pointer(row, 'pointerdown', touch());
    pointer(row, 'pointerup', touch());
    vi.advanceTimersByTime(BATCH_LONG_PRESS_MS + 10);
    pointer(row, 'pointerdown', touch());
    pointer(row, 'pointermove', touch(10, 40));
    vi.advanceTimersByTime(BATCH_LONG_PRESS_MS + 10);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('鼠标操作、按在行里的按钮上、按在行外：都不触发', () => {
    const onLongPress = vi.fn();
    render(<Harness enabled onLongPress={onLongPress} />);
    pointer(screen.getByTestId('row-a'), 'pointerdown', { pointerType: 'mouse', x: 10, y: 10 });
    pointer(screen.getByTestId('row-a-btn'), 'pointerdown', touch());
    pointer(screen.getByTestId('outside'), 'pointerdown', touch());
    vi.advanceTimersByTime(BATCH_LONG_PRESS_MS + 10);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('触发了长按之后，手指抬起时补发的那一次点击被拦住，不会触发行本身的操作', () => {
    const onLongPress = vi.fn();
    const rowClick = vi.fn();
    render(<div onClick={rowClick}><Harness enabled onLongPress={onLongPress} /></div>);
    const row = screen.getByTestId('row-a');
    pointer(row, 'pointerdown', touch());
    vi.advanceTimersByTime(BATCH_LONG_PRESS_MS);
    fireEvent.click(row);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(rowClick).not.toHaveBeenCalled();
    // 之后的点击恢复正常
    fireEvent.click(row);
    expect(rowClick).toHaveBeenCalledTimes(1);
  });

  it('开关关闭时不响应长按', () => {
    const onLongPress = vi.fn();
    render(<Harness enabled={false} onLongPress={onLongPress} />);
    pointer(screen.getByTestId('row-a'), 'pointerdown', touch());
    vi.advanceTimersByTime(BATCH_LONG_PRESS_MS + 10);
    expect(onLongPress).not.toHaveBeenCalled();
  });
});
