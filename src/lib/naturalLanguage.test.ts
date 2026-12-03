import { describe, it, expect } from 'vitest';
import { parseNaturalCapture, describeMatched, toISODate } from './naturalLanguage';

// 基准时间：2026-12-03 是周四
const NOW = new Date(2026, 11, 3, 10, 0, 0);
const MEMBERS = ['姜曼', '吉龙', '李聪和', '秦诗雨'];

describe('parseNaturalCapture · 日期', () => {
  it('今天 / 明天 / 后天', () => {
    expect(parseNaturalCapture('今天 站会', NOW).dueDate).toBe('2026-12-03');
    expect(parseNaturalCapture('明天 审核', NOW).dueDate).toBe('2026-12-04');
    expect(parseNaturalCapture('后天 提交报告', NOW).dueDate).toBe('2026-12-05');
  });

  it('月底 → 本月最后一天', () => {
    expect(parseNaturalCapture('月底 整理清单', NOW).dueDate).toBe('2026-12-31');
  });

  it('N天后', () => {
    expect(parseNaturalCapture('3天后 复盘', NOW).dueDate).toBe('2026-12-06');
  });

  it('周X → 最近的未来周几（今天周四：周五→明天，周三→下周三）', () => {
    expect(parseNaturalCapture('周5 提交', NOW).dueDate).toBe('2026-12-04');
    expect(parseNaturalCapture('周五 提交', NOW).dueDate).toBe('2026-12-04');
    expect(parseNaturalCapture('周三 评审', NOW).dueDate).toBe('2026-12-09');
    expect(parseNaturalCapture('星期三 评审', NOW).dueDate).toBe('2026-12-09');
  });

  it('下周X → 跳到下一周', () => {
    expect(parseNaturalCapture('下周一 开会', NOW).dueDate).toBe('2026-12-07');
    expect(parseNaturalCapture('下周三 开会', NOW).dueDate).toBe('2026-12-09');
  });

  it('X月X号（未来日期）与跨年（已过日期→明年）', () => {
    expect(parseNaturalCapture('12月25号 节前检查', NOW).dueDate).toBe('2026-12-25');
    expect(parseNaturalCapture('1月5号 年度规划', NOW).dueDate).toBe('2027-01-05');
  });

  it('X号（本月未来日；已过则下月）', () => {
    expect(parseNaturalCapture('20号 盘点', NOW).dueDate).toBe('2026-12-20');
    expect(parseNaturalCapture('1号 月报', NOW).dueDate).toBe('2027-01-01');
  });

  it('日期标记出现在句末也能识别', () => {
    expect(parseNaturalCapture('提交 8D 报告 明天', NOW).dueDate).toBe('2026-12-04');
    expect(parseNaturalCapture('提交 8D 报告 明天', NOW).title).toBe('提交 8D 报告');
  });
});

describe('parseNaturalCapture · 负责人与优先级', () => {
  it('@姓名 匹配成员并从标题移除', () => {
    const r = parseNaturalCapture('明天 审核 @姜曼', NOW, MEMBERS);
    expect(r.leaderName).toBe('姜曼');
    expect(r.dueDate).toBe('2026-12-04');
    expect(r.title).toBe('审核');
    expect(r.matched).toContain('@姜曼');
  });

  it('@后不是成员名时原样保留在标题', () => {
    const r = parseNaturalCapture('回复 @某人 邮件', NOW, MEMBERS);
    expect(r.leaderName).toBeNull();
    expect(r.title).toContain('@某人');
  });

  it('!紧急 / 重要 / 不急 → 优先级', () => {
    expect(parseNaturalCapture('处理客诉 !紧急', NOW).priority).toBe('urgent');
    expect(parseNaturalCapture('处理客诉 ！紧急', NOW).priority).toBe('urgent');
    expect(parseNaturalCapture('准备材料 重要', NOW).priority).toBe('high');
    expect(parseNaturalCapture('整理归档 不急', NOW).priority).toBe('low');
  });

  it('无标记时优先级为 null（不覆盖默认）', () => {
    expect(parseNaturalCapture('写周报', NOW).priority).toBeNull();
  });
});

describe('parseNaturalCapture · 组合与边界', () => {
  it('一句话同时识别日期 + 负责人 + 优先级', () => {
    const r = parseNaturalCapture('周五 提交 8D 报告 @吉龙 !紧急', NOW, MEMBERS);
    expect(r.dueDate).toBe('2026-12-04');
    expect(r.leaderName).toBe('吉龙');
    expect(r.priority).toBe('urgent');
    expect(r.title).toBe('提交 8D 报告');
    expect(r.matched).toHaveLength(3);
  });

  it('纯标题不做任何改动', () => {
    const r = parseNaturalCapture('整理供应商档案', NOW, MEMBERS);
    expect(r).toEqual({ title: '整理供应商档案', dueDate: null, leaderName: null, priority: null, matched: [] });
  });

  it('空输入返回空标题', () => {
    expect(parseNaturalCapture('   ', NOW).title).toBe('');
  });

  it('压缩多余空白', () => {
    expect(parseNaturalCapture('明天   审核    供应商', NOW).title).toBe('审核 供应商');
  });

  it('"紧急"作为标题正文一部分时不误判（如"紧急case"）', () => {
    const r = parseNaturalCapture('跟进紧急case', NOW);
    expect(r.priority).toBeNull();
    expect(r.title).toBe('跟进紧急case');
  });
});

describe('describeMatched / toISODate', () => {
  it('把识别结果拼成提示语', () => {
    expect(describeMatched(['明天', '@姜曼'])).toBe('📅 明天 · 👤 @姜曼');
    expect(describeMatched(['紧急'])).toBe('🔴 紧急');
    expect(describeMatched([])).toBe('');
  });

  it('toISODate 补零', () => {
    expect(toISODate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
