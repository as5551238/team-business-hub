/** 退出原因记录：每次回到登录页都留下原因和时间，便于查明“莫名其妙回到登录界面” */
import { describe, it, expect, beforeEach } from 'vitest';
import { recordLogoutReason, readLastLogout } from './loginPrefs';

describe('退出原因记录', () => {
  beforeEach(() => localStorage.clear());

  it('没有记录时返回空', () => { expect(readLastLogout()).toBeNull(); });

  it('记录之后可以读出原因、说明和时间', () => {
    recordLogoutReason('ticket_missing', 1700000000000);
    expect(readLastLogout()).toEqual({ reason: 'ticket_missing', text: '本机没有有效的通行凭证', at: 1700000000000 });
  });

  it('只保留最近一次', () => {
    recordLogoutReason('expired', 1); recordLogoutReason('explicit', 2);
    expect(readLastLogout()?.reason).toBe('explicit');
  });

  it('记录损坏时返回空，不抛出异常', () => {
    localStorage.setItem('tbh-last-logout', '{坏了');
    expect(readLastLogout()).toBeNull();
    localStorage.setItem('tbh-last-logout', JSON.stringify({ reason: 'unknown', at: 1 }));
    expect(readLastLogout()).toBeNull();
  });
});
