/**
 * 个人数据按账号保存：存储位置带账号、换账号后互相看不到、没有登录人时只放内存、内容损坏时不出错
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { loadPersonalJSON, personalDataKey, savePersonalJSON, setPersonalDataOwner } from './personal';

describe('个人数据按账号保存', () => {
  beforeEach(() => { localStorage.clear(); setPersonalDataOwner(null); });

  it('存储位置带账号：两位成员各自保存，互相读不到', () => {
    setPersonalDataOwner('a');
    savePersonalJSON('tbh-growth', { xp: 10 });
    expect(personalDataKey('tbh-growth')).toBe('tbh-growth:a');
    setPersonalDataOwner('b');
    expect(loadPersonalJSON('tbh-growth', { xp: 0 })).toEqual({ xp: 0 });
    savePersonalJSON('tbh-growth', { xp: 20 });
    setPersonalDataOwner('a');
    expect(loadPersonalJSON('tbh-growth', { xp: 0 })).toEqual({ xp: 10 });
    // 不带账号的旧位置始终不写
    expect(localStorage.getItem('tbh-growth')).toBeNull();
  });

  it('没有登录人时只放在内存里，不写入本机；换了登录人之后内存里的数据不再使用', () => {
    savePersonalJSON('tbh-wins', [1]);
    expect(loadPersonalJSON('tbh-wins', [])).toEqual([1]);
    expect(localStorage.length).toBe(0);
    setPersonalDataOwner('a');
    expect(loadPersonalJSON('tbh-wins', [])).toEqual([]);
    // 再回到「没有登录人」：之前放在内存里的数据已经清掉，不会串给下一位
    setPersonalDataOwner(null);
    expect(loadPersonalJSON('tbh-wins', [])).toEqual([]);
  });

  it('内容损坏或浏览器不允许读取时返回默认值', () => {
    setPersonalDataOwner('a');
    localStorage.setItem('tbh-wins:a', '{不是完整的内容');
    expect(loadPersonalJSON('tbh-wins', [])).toEqual([]);
  });
});
