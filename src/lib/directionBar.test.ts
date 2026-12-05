import { describe, it, expect, beforeEach } from 'vitest';
import { isDirectionOn, setDirectionOn, getDirection, saveDirection, EMPTY_DIRECTION, DIRECTION_PREFIX } from './directionBar';

const FULL = { vision: '三年内成为客户首选的合作伙伴', values: '说到做到；先保质量再谈速度', strategy: '先把准时交付率做到 98%' };

beforeEach(() => localStorage.clear());

describe('directionBar 方向一栏', () => {
  it('默认关闭；打开后可以读回；只认约定的值', () => {
    expect(isDirectionOn()).toBe(false);
    setDirectionOn(true);
    expect(isDirectionOn()).toBe(true);
    setDirectionOn(false);
    expect(isDirectionOn()).toBe(false);
    localStorage.setItem('tbh-direction-on', 'yes');
    expect(isDirectionOn()).toBe(false);
  });

  it('默认内容为空', () => {
    expect(getDirection()).toEqual({ vision: '', values: '', strategy: '' });
    expect(EMPTY_DIRECTION).toEqual({ vision: '', values: '', strategy: '' });
  });

  it('保存后可以读回', () => {
    saveDirection(FULL);
    expect(getDirection()).toEqual(FULL);
  });

  it('内容损坏或结构不对时回到空内容（不影响其他字段）', () => {
    localStorage.setItem('tbh-direction-content', '{坏的');
    expect(getDirection()).toEqual(EMPTY_DIRECTION);
    localStorage.setItem('tbh-direction-content', JSON.stringify({ vision: '有', values: 5, strategy: null }));
    expect(getDirection()).toEqual({ vision: '有', values: '', strategy: '' });
    localStorage.setItem('tbh-direction-content', '"坏"');
    expect(getDirection()).toEqual(EMPTY_DIRECTION);
    localStorage.setItem('tbh-direction-content', 'null');
    expect(getDirection()).toEqual(EMPTY_DIRECTION);
  });

  it('关闭开关不会清掉已保存的内容', () => {
    saveDirection(FULL);
    setDirectionOn(false);
    expect(getDirection()).toEqual(FULL);
  });

  it('保存时不是文字的字段按空字符串处理', () => {
    saveDirection({ ...FULL, strategy: undefined as unknown as string });
    expect(getDirection()).toEqual({ ...FULL, strategy: '' });
  });

  it('所有 key 都以 tbh-direction- 开头', () => {
    setDirectionOn(true);
    saveDirection(FULL);
    expect(DIRECTION_PREFIX).toBe('tbh-direction-');
    expect(localStorage.length).toBeGreaterThan(0);
    expect(Object.keys(localStorage).every(k => k.startsWith('tbh-direction-'))).toBe(true);
  });
});
