import { describe, it, expect } from 'vitest';
import { UPDATES, listUpdates, type UpdateEntry } from './updates';
import { PASSWORD_ENFORCE_FROM } from './accountPassword';

/** 日期是真实存在的 YYYY-MM-DD */
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function isRealDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

describe('更新说明：数据结构', () => {
  it('每条都有日期、标题、影响的对象、改了什么和上手指南，且都不是空的', () => {
    expect(UPDATES.length).toBeGreaterThan(0);
    for (const u of UPDATES as readonly UpdateEntry[]) {
      expect(isRealDate(u.date)).toBe(true);
      expect(u.id).toMatch(/^\d{4}-\d{2}-\d{2}-\d+$/);
      expect(u.id.startsWith(u.date)).toBe(true);
      for (const text of [u.title, u.audience]) expect(text.trim()).not.toBe('');
      expect(u.changes.length).toBeGreaterThan(0);
      expect(u.guide.length).toBeGreaterThan(0);
      for (const text of [...u.changes, ...u.guide]) expect(text.trim()).not.toBe('');
    }
  });

  it('编号不重复', () => {
    const ids = UPDATES.map(u => u.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('按日期从近到远排列，最新的在最上面', () => {
    const dates = UPDATES.map(u => u.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('已写入六次更新：设置跟随账号与手机减负（12 月 19 日第二次）、登录与手机四象限（12 月 19 日）、手机端四象限首页（12 月 18 日）、第二轮优化（12 月 11 日）、员工反馈优化第一期（12 月 9 日）和助手功能上线（12 月 4 日）', () => {
    expect(UPDATES.map(u => [u.date, u.title, u.audience])).toEqual([
      ['2026-12-19', '设置跟随账号、打开即进入四象限、手机界面减负', '全体成员'],
      ['2026-12-19', '登录更稳定、手机四象限可以拖动、界面更紧凑', '全体成员'],
      ['2026-12-18', '手机端四象限首页、批量操作更好找、版本号', '全体成员'],
      ['2026-12-11', '第二轮优化：提醒、批量操作、工作台、密码登录', '全体成员'],
      ['2026-12-09', '员工反馈优化第一期', '全体成员'],
      ['2026-12-04', '助手功能上线', '全体成员'],
    ]);
  });

  it('第二轮优化：提醒、模板笔记、列表的批量操作、工作台合并、布局切换、主题、密码登录、功能开关都写到了', () => {
    const u = UPDATES.find(x => x.id === '2026-12-11-1');
    expect(u).toBeTruthy();
    const text = (u as UpdateEntry).changes.join('\n');
    for (const key of [
      '网络连不上', '先保存在本机，网络恢复后自动同步',
      '已经删除的目标、项目、任务不再出现在提醒里',
      '「模版」', '当前选中的文件夹',
      '「显示已完成」', '默认不显示已经完成的事项',
      '批量操作', '完成、恢复、删除、改负责人和截止日期、归类移动、改状态', '操作之后可以撤销',
      '「后续计划」', '「我的今日」', '「本周和以后」',
      '常用网址、最近动态、回收站', '「更多」',
      '「团队工作量」只有管理员能看到',
      '右上角的「新建」按钮', '「快速新建」',
      '「现有布局」', '「新布局（试用）」', '系统默认是现有布局',
      '「施耐德风格主题」',
      '2026 年 12 月 14 日', '除管理员外', '联系管理员重置',
      '在所有设备上通用',
      '在本人第一次设置密码之前', '用本人的姓名登录',
      '登录成功后会自动回到工作台',
      '「管理中心 › 设置 › 新功能开关」',
    ]) expect(text).toContain(key);
  });

  it('第二轮优化：功能开关的说法准确，不再说所有新增功能都能逐项关闭', () => {
    const u = UPDATES.find(x => x.id === '2026-12-11-1') as UpdateEntry;
    const text = u.changes.join('\n');
    // 可以关闭的只有三项，写明是哪三项
    expect(text).toContain('列表批量操作、工作台合并、账号密码这三项可以由管理员在「管理中心 › 设置 › 新功能开关」里关闭');
    // 直接生效的修复、由每个人自己选择的两类，都不受开关控制
    expect(text).toContain('属于直接生效的修复，不需要开关');
    expect(text).toContain('布局切换和主题由每个人自己选择');
    // 不再笼统地说都可以关闭
    expect(u.changes.some(c => c.startsWith('以上新增功能'))).toBe(false);
    expect(text).not.toContain('都可以在');
    expect(text).not.toContain('逐项关闭');
  });

  it('第二轮优化：如实写明密码的作用范围，以及两处顺带的修正', () => {
    const u = UPDATES.find(x => x.id === '2026-12-11-1') as UpdateEntry;
    const text = u.changes.join('\n');
    // 密码能防什么、不能防什么；设置之前别人仍可以用本人的姓名登录
    expect(text).toContain('登录密码能防止别人顺手用本人的姓名登录，但不能防御有意绕过的人');
    expect(text).toContain('在本人第一次设置密码之前，别人仍然可能用本人的姓名登录，并替本人设置密码');
    expect(text).toContain('尽快设置自己的密码');
    // 管理员的管理密码：提醒尽快设置，并写明原因和设置的位置
    expect(text).toContain('管理员需要尽快设置管理密码');
    expect(text).toContain('在管理员设置之前，别人可能用管理员的姓名登录并抢先设置管理密码，再用它重置成员的密码');
    expect(text).toContain('「管理中心 › 团队管理」');
    expect(text).toContain('「设置管理密码」');
    // 顺带的修正：「今天」按本地日期计算；新布局工作台的三个标签只对管理员开放
    expect(text).toContain('「今天」改为按本地日期计算');
    expect(text).toContain('北京时间 0 点到 8 点会差一天');
    expect(text).toContain('「业务现况」「风险智能」「团队」只对管理员开放，与现有布局一致');
  });

  it('第二轮优化：写明了同事保存的数据会更快同步到本机', () => {
    const u = UPDATES.find(x => x.id === '2026-12-11-1') as UpdateEntry;
    expect(u.changes).toContain('同事保存的数据会更快同步到你这里。');
  });

  it('过去两次更新的说明保持原样，不随本次更新的文字调整而改变', () => {
    const second = UPDATES.find(x => x.id === '2026-12-09-1') as UpdateEntry;
    const earlier = UPDATES.find(x => x.id === '2026-12-04-1') as UpdateEntry;
    expect(second.changes).toHaveLength(5);
    expect(second.guide).toHaveLength(3);
    expect(earlier.changes).toEqual([
      '工作台新增开场问候和「我的业务优先级」：打开就能看到一句问候，以及按重要程度排好的事情。这两项在现有布局的工作台和手机版的「今日」里；优化布局的工作台里对应的是「今日焦点」。',
      '新增「整体业务」和「Agent 协作」两个模块，目前只对管理员开放。',
    ]);
  });

  it('第二轮优化：密码开始需要的日期与账号密码规则里的日期一致；说明里不用表情符号，也没有重复的条目', () => {
    const u = UPDATES.find(x => x.id === '2026-12-11-1') as UpdateEntry;
    // 说明里写的是「2026 年 12 月 14 日」这样的日期，与规则里的 2026-12-14 是同一天
    const [year, month, day] = PASSWORD_ENFORCE_FROM.split('-').map(Number);
    expect(u.changes.some(c => c.includes(`${year} 年 ${month} 月 ${day} 日`))).toBe(true);
    // 每个条目靠文字作为列表的标识，重复的条目会让界面上出错
    expect(new Set(u.changes).size).toBe(u.changes.length);
    expect(new Set(u.guide).size).toBe(u.guide.length);
    for (const text of [...u.changes, ...u.guide]) expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('员工反馈优化第一期：说明了五项变化，指南有三步，最后一步指向提交反馈', () => {
    const u = UPDATES.find(x => x.id === '2026-12-09-1');
    expect(u).toBeTruthy();
    const text = (u as UpdateEntry).changes.join('\n');
    for (const key of ['工作台', '管理员仍然可以查看团队整体', '当前页面打开', '清单视图', '质量问题库', '模版', '隐私声明']) expect(text).toContain(key);
    expect((u as UpdateEntry).changes.some(c => c.includes('首次使用不再连续弹出多个引导窗口'))).toBe(true);
    expect((u as UpdateEntry).guide).toHaveLength(3);
    expect((u as UpdateEntry).guide[2]).toContain('提交反馈');
  });

  it('助手功能上线：说明开场问候、我的业务优先级、整体业务和 Agent 协作，指南有设置问候内容这一步', () => {
    const u = UPDATES.find(x => x.id === '2026-12-04-1');
    const text = (u as UpdateEntry).changes.join('\n');
    for (const key of ['开场问候', '我的业务优先级', '整体业务', 'Agent 协作']) expect(text).toContain(key);
    expect((u as UpdateEntry).guide.join('\n')).toContain('设置问候内容');
  });

  it('listUpdates 返回的是副本，改动它不影响数据', () => {
    const copy = listUpdates();
    expect(copy.length).toBe(UPDATES.length);
    copy.pop();
    expect(UPDATES.length).toBeGreaterThan(0);
    expect(listUpdates().length).toBe(UPDATES.length);
  });
});

describe('12 月 19 日的更新说明', () => {
  it('写明了登录、团队共同记忆上云、手机四象限的拖动、文字大小、批量操作数量上限和已取消的事项', () => {
    const u = UPDATES.find(x => x.id === '2026-12-19-1') as UpdateEntry;
    const text = u.changes.join('\n');
    for (const key of [
      '回到登录页时会说明上一次的原因', '本机的成员名单还没有取回来时不再清除登录状态',
      '自动生成的默认内容不再上传', '恢复被云端覆盖的内容',
      '「四象限 · 今天」', '「更多操作」',
      '按住一条任务约 0.2 秒', '取消了任务行的左右滑动', '删除请在任务详情里进行',
      '每次打开应用都先显示四象限',
      '文字和间距约小 6%', '把文字大小改成「舒适」',
      '一次最多可以操作 2000 项', '分几批执行',
      '分批执行期间刷新或关闭浏览器：下次打开这个页面时会继续执行完，仍然可以撤销',
      '在应用内切换到别的页面时，剩余部分会立即执行完，但这一步不能再撤销',
      '功能已关闭或没有相应权限时，剩余部分不再执行',
      '已取消的任务、目标、项目默认不显示',
    ]) expect(text).toContain(key);
    expect(u.guide.length).toBeGreaterThanOrEqual(3);
  });
});

describe('12 月 19 日第二次更新的说明', () => {
  it('写明了设置跟随账号、打开即进入四象限、四象限与演示一致、手机减负和改回的方法', () => {
    const u = UPDATES.find(x => x.id === '2026-12-19-2') as UpdateEntry;
    const text = u.changes.join('\n');
    for (const key of ['个人设置跟随账号', '登录状态、密码、密钥不在其中', '每次打开应用（包括从桌面图标打开）都先显示任务四象限', '按演示重做了样式', '任务没有时刻，所以不显示时间', '手机界面减负', '「管理中心 › 设置 › 新功能开关」']) expect(text).toContain(key);
    expect(u.guide.length).toBeGreaterThanOrEqual(3);
  });
});
