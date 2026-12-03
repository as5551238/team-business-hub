import { describe, it, expect } from 'vitest';
import {
  DEFAULT_POLICY, isQuietNow, decideDelivery, priorityForType, buildDigestText, shouldFlushDigest,
  loadPolicy, savePolicy, pushQueue, loadQueue, clearQueue, type NotifyPolicy, type QueuedNotification,
} from './notificationPolicy';

// 可控的内存 storage
function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}

describe('isQuietNow', () => {
  const base: NotifyPolicy = { ...DEFAULT_POLICY, quietEnabled: true, quietStart: '22:00', quietEnd: '07:30' };

  it('跨夜区间：23:00 与 06:00 在安静时段，10:00 不在', () => {
    expect(isQuietNow(base, new Date(2026, 0, 1, 23, 0))).toBe(true);
    expect(isQuietNow(base, new Date(2026, 0, 1, 6, 0))).toBe(true);
    expect(isQuietNow(base, new Date(2026, 0, 1, 10, 0))).toBe(false);
  });

  it('同日区间：12:00–14:00', () => {
    const p = { ...base, quietStart: '12:00', quietEnd: '14:00' };
    expect(isQuietNow(p, new Date(2026, 0, 1, 13, 0))).toBe(true);
    expect(isQuietNow(p, new Date(2026, 0, 1, 14, 0))).toBe(false);
  });

  it('关闭开关后永不安静', () => {
    expect(isQuietNow({ ...base, quietEnabled: false }, new Date(2026, 0, 1, 23, 0))).toBe(false);
  });
});

describe('decideDelivery', () => {
  const base: NotifyPolicy = { ...DEFAULT_POLICY, quietEnabled: true, quietStart: '22:00', quietEnd: '07:30', digestEnabled: false, minPriority: 'low' };
  const day = new Date(2026, 0, 1, 10, 0);
  const night = new Date(2026, 0, 1, 23, 0);

  it('白天 + 低阈值 → 即时送达', () => {
    expect(decideDelivery(base, 'normal', day)).toBe('deliver');
  });

  it('安静时段 → 入队', () => {
    expect(decideDelivery(base, 'important', night)).toBe('queue');
  });

  it('开启每日摘要 → 一切入队', () => {
    expect(decideDelivery({ ...base, digestEnabled: true }, 'important', day)).toBe('queue');
  });

  it('低于最低优先级 → 抑制', () => {
    const p = { ...base, minPriority: 'normal' as const };
    expect(decideDelivery(p, 'low', day)).toBe('suppress');
    expect(decideDelivery(p, 'normal', day)).toBe('deliver');
  });

  it('抑制优先于入队', () => {
    const p = { ...base, minPriority: 'important' as const };
    expect(decideDelivery(p, 'low', night)).toBe('suppress');
  });
});

describe('priorityForType', () => {
  it('逾期/@我/异常=important；分配/提醒=normal；同步=low', () => {
    expect(priorityForType('overdue')).toBe('important');
    expect(priorityForType('mentioned')).toBe('important');
    expect(priorityForType('error')).toBe('important');
    expect(priorityForType('assigned')).toBe('normal');
    expect(priorityForType('reminder')).toBe('normal');
    expect(priorityForType('sync')).toBe('low');
  });
});

describe('queue + digest', () => {
  const q: QueuedNotification[] = [
    { title: 'A 逾期', body: '', priority: 'important', type: 'overdue', ts: 1 },
    { title: 'B 逾期', body: '', priority: 'important', type: 'overdue', ts: 2 },
    { title: 'C @我', body: '', priority: 'important', type: 'mentioned', ts: 3 },
    { title: 'D 提醒', body: '', priority: 'normal', type: 'reminder', ts: 4 },
  ];

  it('摘要文案按类型计数，并指出最需关注项', () => {
    expect(buildDigestText(q)).toBe('你有 4 条通知：逾期 2、@我 1、提醒 1。最需关注：A 逾期');
    expect(buildDigestText([])).toBe('');
  });

  it('队列为空或处于安静时段时不应送达摘要', () => {
    const p = { ...DEFAULT_POLICY };
    expect(shouldFlushDigest(p, [], new Date(2026, 0, 1, 10))).toBe(false);
    expect(shouldFlushDigest(p, q, new Date(2026, 0, 1, 23))).toBe(false);
    expect(shouldFlushDigest(p, q, new Date(2026, 0, 1, 10))).toBe(true);
  });

  it('队列最多保留 50 条，clearQueue 清空', () => {
    const s = memStorage();
    for (let i = 0; i < 55; i++) pushQueue({ title: `n${i}`, body: '', priority: 'low', type: 'sync', ts: i }, s);
    expect(loadQueue(s)).toHaveLength(50);
    expect(loadQueue(s)[0].title).toBe('n5');
    clearQueue(s);
    expect(loadQueue(s)).toEqual([]);
  });

  it('policy 持久化与默认值回退', () => {
    const s = memStorage();
    expect(loadPolicy(s)).toEqual(DEFAULT_POLICY);
    savePolicy({ ...DEFAULT_POLICY, digestEnabled: true }, s);
    expect(loadPolicy(s).digestEnabled).toBe(true);
    s.setItem('tbh-notify-policy', '{bad json');
    expect(loadPolicy(s)).toEqual(DEFAULT_POLICY);
  });
});
