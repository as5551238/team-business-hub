/** 问候自选：新增内容库、按人保存、自定义座右铭 */
import { describe, it, expect, beforeEach } from 'vitest';
import { QUOTES, QUOTE_LIBS, getGreetingSettings, setGreetingSettings, pickQuote, mottoShownToday, markMottoShown, type GreetingSettings } from './greeting';

beforeEach(() => { localStorage.clear(); });

describe('新增内容库', () => {
  it('古文名句 10 条以上且都有白话解释；中英文短句 10 条以上且中英都有；心灵鸡汤 8 条以上', () => {
    const of = (k: string) => QUOTES.filter(q => q.lib === k);
    expect(of('ancient').length).toBeGreaterThanOrEqual(10);
    expect(of('ancient').every(q => q.more.length >= 6)).toBe(true);
    expect(of('bilingual').length).toBeGreaterThanOrEqual(10);
    expect(of('bilingual').every(q => /[A-Za-z]{3,}/.test(q.text) && /[\u4e00-\u9fa5]/.test(q.text))).toBe(true);
    expect(of('soup').length).toBeGreaterThanOrEqual(8);
    expect(QUOTE_LIBS.map(l => l.k)).toEqual(expect.arrayContaining(['ancient', 'bilingual', 'soup', 'motto']));
  });
  it('新增内容库默认关闭：升级后原来的显示效果不变', () => {
    expect(getGreetingSettings().libs).toEqual(['team', 'quality', 'peer', 'fun', 'classic']);
  });
});

describe('按人保存', () => {
  it('每位成员有自己的设置；没有保存过的成员沿用本机原来的整体设置', () => {
    setGreetingSettings({ libs: ['fun'], frequency: 'always' }); // 升级前的整体设置
    setGreetingSettings({ libs: ['ancient'], frequency: 'monday' }, 'u1');
    expect(getGreetingSettings('u1')).toEqual({ libs: ['ancient'], frequency: 'monday' });
    expect(getGreetingSettings('u2')).toEqual({ libs: ['fun'], frequency: 'always' });
    expect(getGreetingSettings()).toEqual({ libs: ['fun'], frequency: 'always' }); // 不传用户编号时仍是原来的整体设置
  });
  it('座右铭保存时会去掉空白行和首尾空格，最多 20 条；损坏的内容被忽略', () => {
    setGreetingSettings({ libs: ['motto'], frequency: 'always', mottos: [' 把小事做好 ', '', '  '] }, 'u1');
    expect(getGreetingSettings('u1').mottos).toEqual(['把小事做好']);
    localStorage.setItem('tbh-greeting-settings:u2', JSON.stringify({ libs: ['motto'], frequency: 'always', mottos: '坏' }));
    expect(getGreetingSettings('u2').mottos).toBeUndefined();
  });
});

describe('我的座右铭', () => {
  const s: GreetingSettings = { libs: ['motto'], frequency: 'always', mottos: ['第一句', '第二句'] };
  it('会和其他内容一起轮换出现；今天已经出现过时不再出现', () => {
    expect(pickQuote(s, 'usual', 0)?.text).toBe('第一句');
    expect(pickQuote(s, 'usual', 1)?.text).toBe('第二句');
    expect(pickQuote(s, 'usual', 0, false)).toBeNull();
  });
  it('没有勾选「我的座右铭」时，即使写了座右铭也不出现', () => {
    expect(pickQuote({ ...s, libs: ['fun'] }, 'usual', 0)?.lib).toBe('fun');
  });
  it('按人记录“今天是否出现过”', () => {
    expect(mottoShownToday('u1', '2026-12-05')).toBe(false);
    markMottoShown('u1', '2026-12-05');
    expect(mottoShownToday('u1', '2026-12-05')).toBe(true);
    expect(mottoShownToday('u1', '2026-12-06')).toBe(false);
    expect(mottoShownToday('u2', '2026-12-05')).toBe(false);
  });
});
