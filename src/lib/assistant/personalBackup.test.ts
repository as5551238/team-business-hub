/** 个人成长数据的导出与导入 */
import { describe, it, expect, beforeEach } from 'vitest';
import { exportPersonalData, importPersonalData, personalKeysOf } from './personalBackup';

beforeEach(() => localStorage.clear());

describe('个人成长备份', () => {
  it('只导出本人编号对应的数据，不包含其他人的', () => {
    localStorage.setItem('tbh-growth:me', '{"xp":10}');
    localStorage.setItem('tbh-growth:other', '{"xp":99}');
    localStorage.setItem('tbh-wins:me', '[]');
    localStorage.setItem('tbh-personal-habits-me', '[]');
    localStorage.setItem('tbh-tasks', '[]');
    expect(personalKeysOf('me')).toEqual(['tbh-growth:me', 'tbh-personal-habits-me', 'tbh-wins:me']);
    const backup = exportPersonalData('me', new Date('2026-12-16T10:00:00Z'));
    expect(backup.kind).toBe('tbh-personal-backup');
    expect(Object.keys(backup.items).sort()).toEqual(['tbh-growth:me', 'tbh-personal-habits-me', 'tbh-wins:me']);
    expect(backup.items['tbh-growth:other']).toBeUndefined();
  });
  it('导入：按当前登录人重新存放，覆盖对应的数据，不碰其他内容', () => {
    localStorage.setItem('tbh-growth:old', '{"xp":10}');
    const backup = exportPersonalData('old');
    localStorage.setItem('tbh-growth:new', '{"xp":1}');
    const result = importPersonalData(JSON.stringify(backup), 'new');
    expect(result.ok).toBe(true);
    expect(localStorage.getItem('tbh-growth:new')).toBe('{"xp":10}');
  });
  it('不是备份文件、内容损坏的条目、别人的数据：分别处理', () => {
    expect(importPersonalData('不是 JSON', 'me').ok).toBe(false);
    expect(importPersonalData('{"kind":"别的"}', 'me').error).toContain('不是 TBH 导出');
    // 有成员编号和数据、但不是备份格式：同样拒绝
    expect(importPersonalData(JSON.stringify({ memberId: 'old', items: { 'tbh-growth:old': '{"xp":5}' } }), 'me').ok).toBe(false);
    const text = JSON.stringify({ kind: 'tbh-personal-backup', v: 1, memberId: 'old', exportedAt: '', items: { 'tbh-growth:old': '不是JSON', 'tbh-growth:someone': '{"xp":5}', 'tbh-wins:old': '[]' } });
    const result = importPersonalData(text, 'me');
    expect(result).toMatchObject({ ok: true, imported: 1, skipped: 2 });
    expect(localStorage.getItem('tbh-wins:me')).toBe('[]');
    expect(localStorage.getItem('tbh-growth:someone')).toBeNull();
    expect(importPersonalData(text, '').ok).toBe(false);
  });
});
