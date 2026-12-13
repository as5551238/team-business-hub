/**
 * 当前时间，每分钟更新一次。
 * 渲染过程中只读取这里给出的值，不直接调用 Date.now（渲染需要是纯粹的，同样的数据得到同样的结果）；
 * 到了「稍后提醒」的时间、或者跨天之后，依赖当前时间的计算会跟着更新。
 */
import { useSyncExternalStore } from 'react';

let now = Date.now();
let timer: number | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  timer ??= window.setInterval(() => { now = Date.now(); listeners.forEach(fn => fn()); }, 60000);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) { window.clearInterval(timer); timer = undefined; }
  };
}
const getSnapshot = () => now;
const getServerSnapshot = () => 0;

export function useMinuteClock(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
