/**
 * 保存本机数据时不能清掉登录标识。
 * 2026-12-14 反馈“登录一段时间后回到登录界面”：保存数据的函数在没有登录人时会把登录标识写成空值，
 * 一个没有登录的标签页保存数据，就会让已登录的页面在重新加载后回到登录界面。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { AppState } from '@/types';
import { ensureAppStateDefaults } from './types';
import { saveLocalStateImmediate, setOnWriteError } from './supabase';

const base = (currentUser: AppState['currentUser']): AppState => {
  const members = currentUser ? [currentUser] : [];
  return ensureAppStateDefaults({ currentUser, members } as Partial<AppState> & { members: typeof members });
};

describe('保存本机数据与登录标识', () => {
  beforeEach(() => localStorage.clear());

  it('内存里没有登录人时，不改动已有的登录标识', () => {
    localStorage.setItem('tbh-current-user', 'boss');
    saveLocalStateImmediate(base(null));
    expect(localStorage.getItem('tbh-current-user')).toBe('boss');
  });

  it('内存里有登录人时，登录标识与它保持一致', () => {
    localStorage.setItem('tbh-current-user', 'someone-else');
    const me = { id: 'boss', name: '张明', role: 'admin', status: 'active' } as unknown as NonNullable<AppState['currentUser']>;
    saveLocalStateImmediate(base(me));
    expect(localStorage.getItem('tbh-current-user')).toBe('boss');
  });
});

/** 本机数据副本没有保存成功时，要告诉本人（否则刷新后回到登录页却看不出原因） */
describe('本机数据副本保存失败时的提示', () => {
  it('写入抛出错误时给出一条提示；连续失败只提示一次', () => {
    const messages: string[] = [];
    setOnWriteError(m => messages.push(m));
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'tbh-data') throw new Error('QuotaExceededError');
      setItem.call(this, key, value);
    });
    try {
      saveLocalStateImmediate(base(null));
      saveLocalStateImmediate(base(null));
    } finally { spy.mockRestore(); setOnWriteError(() => {}); }
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('本机数据没有保存成功');
  });
});
