/**
 * 按本地日历取日期的工具函数
 * - 「今天」和「某个时间所在的日期」都按本地时间算，不按世界时
 * - 用例固定在北京时间下运行，不依赖运行环境的时区
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { toLocalDateISO } from './localDate';
import { todayISO } from './assistant/core';

describe('toLocalDateISO：按本地日历取日期', () => {
  describe('北京时间', () => {
    beforeAll(() => { vi.stubEnv('TZ', 'Asia/Shanghai'); });
    afterAll(() => { vi.unstubAllEnvs(); });
    afterEach(() => { vi.useRealTimers(); });

    it('测试环境自检：时区确实是北京时间，否则下面的断言说明不了问题', () => {
      expect(new Date().getTimezoneOffset()).toBe(-480);
    });

    it('年月日取本地时间，补足两位', () => {
      expect(toLocalDateISO(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
      expect(toLocalDateISO(new Date(2026, 11, 16, 0, 0))).toBe('2026-12-16');
    });

    it('凌晨 0 点 30 分：「今天」是本地日期 12 月 16 日，不是世界时的 12 月 15 日', () => {
      // 2026-12-15T16:30:00Z 是北京时间 2026-12-16 00:30
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-15T16:30:00Z'));
      expect(new Date().toISOString().slice(0, 10)).toBe('2026-12-15');
      expect(todayISO()).toBe('2026-12-16');
      expect(toLocalDateISO(new Date())).toBe('2026-12-16');
    });

    it('早上 8 点前后都算同一个本地日期', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-15T15:59:59Z'));
      expect(toLocalDateISO(new Date())).toBe('2026-12-15');
      vi.setSystemTime(new Date('2026-12-15T16:00:00Z'));
      expect(toLocalDateISO(new Date())).toBe('2026-12-16');
    });

    it('todayISO 传入任意时间时，取的是这个时间的本地日期', () => {
      expect(todayISO(new Date('2026-12-15T16:30:00Z'))).toBe('2026-12-16');
      expect(todayISO(new Date('2026-12-15T15:30:00Z'))).toBe('2026-12-15');
    });

    it('时间无效时返回空字符串，不报错', () => {
      expect(toLocalDateISO(new Date(Number.NaN))).toBe('');
    });
  });
});
