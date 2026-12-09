import { describe, it, expect } from 'vitest';
import {
  APP_SESSION_KEY, APP_VISITS_KEY, INSTALL_PROMPT_DELAY_MS, INSTALL_PROMPT_SETTLE_MS,
  canShowInstallPrompt, installPromptDelayMs, installPromptWaitMs, recordAppVisit,
  type StorageLike,
} from './pwaPromptTiming';

/** 内存里的存储：模拟 localStorage（重新打开应用后仍在）和 sessionStorage（只在本次打开期间） */
function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
}

/** 一次「打开应用」：返回这次打开期间调用 recordAppVisit 得到的信息 */
function openApp(local: StorageLike, now = 0) {
  return recordAppVisit({ storage: local, session: memoryStorage(), now });
}

describe('添加到主屏幕的提示：什么时候出现', () => {
  it('规则里的数值：从第二次访问开始，进入应用 30 秒以后', () => {
    expect(INSTALL_PROMPT_DELAY_MS).toBe(30 * 1000);
    expect(INSTALL_PROMPT_SETTLE_MS).toBeGreaterThan(0);
  });

  it('第一次使用时任何时刻都不出现', () => {
    const first = { visit: 1, enteredAt: 1_000_000 };
    for (const elapsed of [0, 1000, 29_999, 30_000, 30_001, 5 * 60 * 1000]) {
      expect(canShowInstallPrompt(first, first.enteredAt + elapsed)).toBe(false);
      expect(installPromptWaitMs(first, first.enteredAt + elapsed)).toBeNull();
    }
  });

  it('第二次访问：进入应用不满 30 秒不出现，满 30 秒才出现，之后一直可以出现', () => {
    const second = { visit: 2, enteredAt: 1_000_000 };
    expect(canShowInstallPrompt(second, second.enteredAt)).toBe(false);
    expect(canShowInstallPrompt(second, second.enteredAt + 29_999)).toBe(false);
    expect(canShowInstallPrompt(second, second.enteredAt + 30_000)).toBe(true);
    expect(canShowInstallPrompt(second, second.enteredAt + 3 * 60 * 60 * 1000)).toBe(true);
  });

  it('第三次及以后的访问与第二次相同', () => {
    for (const visit of [3, 10, 100]) {
      expect(canShowInstallPrompt({ visit, enteredAt: 0 }, 30_000)).toBe(true);
      expect(canShowInstallPrompt({ visit, enteredAt: 0 }, 29_999)).toBe(false);
    }
  });

  it('还差多少时间：按进入应用的时间计算，已经满 30 秒时为 0', () => {
    const second = { visit: 2, enteredAt: 5_000 };
    expect(installPromptDelayMs(second, 5_000)).toBe(INSTALL_PROMPT_DELAY_MS);
    expect(installPromptDelayMs(second, 5_000 + 10_000)).toBe(INSTALL_PROMPT_DELAY_MS - 10_000);
    expect(installPromptDelayMs(second, 5_000 + 60_000)).toBe(0);
    expect(installPromptDelayMs(second, 1_000)).toBe(INSTALL_PROMPT_DELAY_MS); // 时间被往回拨了，按刚进入处理
    // 第一次访问：这次打开不显示
    expect(installPromptDelayMs({ visit: 1, enteredAt: 5_000 }, 5_000 + 60_000)).toBeNull();
  });

  it('提示组件挂载后要等的时间：满足访问次数后至少等一小段时间，让浏览器准备好安装事件', () => {
    expect(installPromptWaitMs({ visit: 2, enteredAt: 0 }, 0)).toBe(INSTALL_PROMPT_DELAY_MS);
    expect(installPromptWaitMs({ visit: 2, enteredAt: 0 }, 10_000)).toBe(INSTALL_PROMPT_DELAY_MS - 10_000);
    // 进入应用已经很久（例如切换界面后组件重新挂载）：不再等 30 秒，只留原来的一小段时间
    expect(installPromptWaitMs({ visit: 2, enteredAt: 0 }, 5 * 60 * 1000)).toBe(INSTALL_PROMPT_SETTLE_MS);
    expect(installPromptWaitMs({ visit: 1, enteredAt: 0 }, 5 * 60 * 1000)).toBeNull();
  });

  it('信息不完整时不显示：无法判断是第几次访问，或不知道进入应用的时间', () => {
    expect(canShowInstallPrompt(null, 999_999)).toBe(false);
    expect(canShowInstallPrompt({ visit: null, enteredAt: 0 }, 999_999)).toBe(false);
    expect(canShowInstallPrompt({ visit: 2, enteredAt: null }, 999_999)).toBe(false);
  });
});

describe('打开应用的次数是怎么记的', () => {
  it('第一次打开记为第 1 次，并记下进入应用的时间', () => {
    const local = memoryStorage();
    expect(openApp(local, 1_000)).toEqual({ visit: 1, enteredAt: 1_000 });
    expect(local.getItem(APP_VISITS_KEY)).toBe('1');
  });

  it('同一次打开里组件重新挂载（例如切换界面）：不重复计数，进入时间也不变', () => {
    const local = memoryStorage();
    const session = memoryStorage();
    const first = recordAppVisit({ storage: local, session, now: 1_000 });
    expect(first).toEqual({ visit: 1, enteredAt: 1_000 });
    // 切换界面后过了 12 秒，组件重新挂载
    const again = recordAppVisit({ storage: local, session, now: 13_000 });
    expect(again).toEqual({ visit: 1, enteredAt: 1_000 });
    expect(local.getItem(APP_VISITS_KEY)).toBe('1');
  });

  it('重新打开应用（或刷新）记为下一次：第二次访问进入 30 秒后可以出现提示', () => {
    const local = memoryStorage();
    openApp(local, 1_000);                                   // 第一次打开
    const second = openApp(local, 500_000);                  // 第二次打开
    expect(second).toEqual({ visit: 2, enteredAt: 500_000 });
    expect(canShowInstallPrompt(second, 500_000 + 29_999)).toBe(false);
    expect(canShowInstallPrompt(second, 500_000 + 30_000)).toBe(true);
    expect(openApp(local, 900_000)?.visit).toBe(3);
  });

  it('存储不可用时无法判断是第几次访问：不报错，返回 null，不显示提示', () => {
    expect(recordAppVisit({ storage: null, session: memoryStorage(), now: 1 })).toBeNull();
    expect(recordAppVisit({ storage: memoryStorage(), session: null, now: 1 })).toBeNull();
    const broken: StorageLike = { getItem: () => { throw new Error('quota'); }, setItem: () => { throw new Error('quota'); } };
    expect(recordAppVisit({ storage: broken, session: memoryStorage(), now: 1 })).toBeNull();
    expect(recordAppVisit({ storage: memoryStorage(), session: broken, now: 1 })).toBeNull();
  });

  it('以前留下的次数读不出来或不是数字时，按第一次打开重新记', () => {
    const local = memoryStorage();
    local.setItem(APP_VISITS_KEY, 'abc');
    expect(openApp(local, 1)?.visit).toBe(1);
    local.setItem(APP_VISITS_KEY, '-5');
    expect(openApp(local, 1)?.visit).toBe(1);
    local.setItem(APP_VISITS_KEY, '7');
    expect(openApp(local, 1)?.visit).toBe(8);
  });

  it('本次打开留下的信息读不出来时：不重复计数（宁可少提示），只重新记下进入时间', () => {
    const local = memoryStorage();
    const session = memoryStorage();
    session.setItem(APP_SESSION_KEY, '{not json');
    expect(recordAppVisit({ storage: local, session, now: 5 })).toEqual({ visit: 0, enteredAt: 5 });
    session.setItem(APP_SESSION_KEY, JSON.stringify({ enteredAt: 'yesterday' }));
    expect(recordAppVisit({ storage: local, session, now: 9 })).toEqual({ visit: 0, enteredAt: 9 });
    expect(local.getItem(APP_VISITS_KEY)).toBeNull();

    // 之前打开过一次：这次因为信息读不出来没有计数，仍然按第一次处理，不显示提示
    local.setItem(APP_VISITS_KEY, '1');
    const info = recordAppVisit({ storage: local, session, now: 20 });
    expect(info).toEqual({ visit: 1, enteredAt: 9 }); // 进入时间沿用上一步重新记下的 9
    expect(canShowInstallPrompt(info, 20 + INSTALL_PROMPT_DELAY_MS + 1)).toBe(false);
  });
});
