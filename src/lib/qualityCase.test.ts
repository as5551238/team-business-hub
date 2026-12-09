import { describe, it, expect } from 'vitest';
import type { Note } from '@/types';
import {
  QCASE_EMPTY_LABEL, QCASE_FOLDER, QCASE_TAG, buildQualityCaseMailtoUrl, buildQualityCaseNote, buildQualityCaseNoteUpdates,
  buildQualityCaseSharePayload, buildQualityCaseShareText, canEditQualityCase, canViewQualityCase,
  computeQualityChart, countQualityCaseStatuses, distinctQualityCaseValues, emptyQualityCase, isQualityCaseNote, isValidDate, listQualityCases,
  nextQualityCaseNo, normalizeQualityCase, parseQualityCase, qualityCaseCauseText, qualityCaseCustomText,
  qualityCaseStatus, qualityCaseSteps, qualityCaseTitle, qualityCaseToday, qualityCaseTrackText, qualityCaseNumbers, qualityCaseCustomFieldNames, quickQualityCase,
  resolveQualityCaseRange, serializeQualityCase, shiftMonths, summarizeQualityCaseTeam, validateQualityCase,
  type QualityCase, type QualityCaseData,
} from './qualityCase';

const T = '2026-12-09';

function base(over: Partial<QualityCaseData> = {}): QualityCaseData {
  return { ...emptyQualityCase(T), no: 'Q-26-001', defect: '外观划伤', occurredOn: '2026-11-02', description: '壳体出现划痕', ...over };
}

function noteOf(id: string, ownerId: string, content: unknown, extra: Partial<Note> = {}): Note {
  return {
    id, teamId: '__default__', title: '质量问题记录', content: typeof content === 'string' ? content : JSON.stringify(content),
    folder: QCASE_FOLDER, color: '#ffffff', isPinned: false, category: '', tags: [QCASE_TAG], linkedItemId: null, linkedItemType: null,
    createdBy: ownerId, updatedBy: ownerId, createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z', ...extra,
  };
}

const asCase = (data: QualityCaseData, ownerId = 'u1'): QualityCase => ({
  id: 'c', ownerId, data, createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z',
});

describe('质量问题记录：保存与读取', () => {
  it('写入笔记后能原样读回', () => {
    const data = normalizeQualityCase(base({ line: '总装线', supplier: '华信精密', photos: ['data:image/jpeg;base64,AAA'], trackPoints: [{ date: '2026-12-01', result: '抽检合格' }], customFields: [{ name: '客户', value: '客户甲' }] }));
    const note = buildQualityCaseNote(data, 'u1');
    const parsed = parseQualityCase({ id: 'n1', content: note.content, createdBy: note.createdBy, createdAt: '', updatedAt: '' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.case.data).toEqual(data);
    expect(parsed.case.ownerId).toBe('u1');
  });

  it('保存在固定的文件夹里并带标记，归属人是创建人', () => {
    const note = buildQualityCaseNote(base(), 'u1');
    expect(note.folder).toBe(QCASE_FOLDER);
    expect(note.tags).toEqual([QCASE_TAG]);
    expect(note.createdBy).toBe('u1');
    expect(note.updatedBy).toBe('u1');
    expect(note.isPinned).toBe(false);
    expect(note.title).toBe('质量问题记录 Q-26-001 外观划伤');
  });

  it('编辑时保留原有的其他标记，并记下修改人', () => {
    const updates = buildQualityCaseNoteUpdates(base({ defect: '变形' }), [QCASE_TAG, 'mark:重要'], 'u2');
    expect(updates.tags).toEqual([QCASE_TAG, 'mark:重要']);
    expect(updates.updatedBy).toBe('u2');
    expect(updates.folder).toBe(QCASE_FOLDER);
    expect(updates.title).toBe('质量问题记录 Q-26-001 变形');
  });

  it('文件夹和标记同时满足才算质量问题记录', () => {
    expect(isQualityCaseNote({ folder: QCASE_FOLDER, tags: [QCASE_TAG, 'mark:重要'] })).toBe(true);
    expect(isQualityCaseNote({ folder: '个人', tags: [QCASE_TAG] })).toBe(false);
    expect(isQualityCaseNote({ folder: QCASE_FOLDER, tags: [] })).toBe(false);
    expect(isQualityCaseNote({ folder: QCASE_FOLDER, tags: null as unknown as string[] })).toBe(false);
  });

  it('内容读不出来时给出原因，不报错', () => {
    const bad = ['这不是数据', '[1,2]', 'null', '{"a":1}', JSON.stringify({ v: 1, kind: 'other' }), JSON.stringify({ v: 99, kind: QCASE_TAG })];
    for (const content of bad) {
      const r = parseQualityCase({ id: 'n', content, createdBy: 'u1', createdAt: '', updatedAt: '' });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
    }
  });

  it('字段类型不对时用空值补上，其他字段照常读出', () => {
    const raw = { ...base(), line: 123, photos: ['data:image/png;base64,AAA', '不是图片', 5], trackPoints: [{ date: '2026-12-01', result: '' }, null, { date: ' ', result: '' }, { date: '2026-12-05', result: '合格' }], customFields: { 客户: '客户甲', 批次: 7 } };
    const r = parseQualityCase({ id: 'n', content: JSON.stringify(raw), createdBy: 'u1', createdAt: '', updatedAt: '' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.case.data.line).toBe('');
    expect(r.case.data.defect).toBe('外观划伤');
    expect(r.case.data.photos).toEqual(['data:image/png;base64,AAA']);
    expect(r.case.data.trackPoints).toEqual([{ date: '2026-12-01', result: '' }, { date: '2026-12-05', result: '合格' }]);
    expect(r.case.data.customFields).toEqual([{ name: '客户', value: '客户甲' }, { name: '批次', value: '' }]);
  });

  it('没有版本号的旧内容也能读出', () => {
    const noVersion: Record<string, unknown> = { ...base() };
    delete noVersion.v;
    const r = parseQualityCase({ id: 'n', content: JSON.stringify(noVersion), createdBy: 'u1', createdAt: '', updatedAt: '' });
    expect(r.ok && r.case.data.description).toBe('壳体出现划痕');
  });

  it('保存前整理：去掉空白的跟踪点和没有名字的自定义字段', () => {
    const d = normalizeQualityCase(base({
      defect: '  变形  ',
      trackPoints: [{ date: ' ', result: '' }, { date: ' 2026-12-01 ', result: ' 合格 ' }],
      customFields: [{ name: '  ', value: '没有名字' }, { name: ' 客户 ', value: ' 甲 ' }],
    }));
    expect(d.defect).toBe('变形');
    expect(d.trackPoints).toEqual([{ date: '2026-12-01', result: '合格' }]);
    expect(d.customFields).toEqual([{ name: '客户', value: '甲' }]);
    expect(JSON.parse(serializeQualityCase(d)).v).toBe(1);
  });

  it('必填项：不良区分、发生日期、问题描述缺一不可', () => {
    expect(validateQualityCase(base())).toEqual([]);
    expect(validateQualityCase(base({ defect: ' ', occurredOn: '2026-13-01', description: '' }))).toEqual(['不良区分', '发生日期', '问题具体描述']);
  });

  it('日期检查：格式不对或不是真实日期都算无效', () => {
    expect(isValidDate('2026-12-09')).toBe(true);
    expect(isValidDate('2026-02-28')).toBe(true);
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('2026-2-9')).toBe(false);
    expect(isValidDate('')).toBe(false);
  });

  it('快速录入只需要三项，日期自动取当天', () => {
    const d = quickQualityCase({ defect: ' 标识错误 ', line: ' 包装线 ', description: ' 批次号印错 ' }, T);
    expect(d.defect).toBe('标识错误');
    expect(d.line).toBe('包装线');
    expect(d.description).toBe('批次号印错');
    expect(d.occurredOn).toBe(T);
    expect(validateQualityCase(d)).toEqual([]);
    expect(quickQualityCase({ defect: '毛刺', description: '边缘超标' }, T).line).toBe('');
  });
});

describe('编号与标题', () => {
  it('从 001 开始，按人和年份递增', () => {
    expect(nextQualityCaseNo([], T)).toBe('Q-26-001');
    expect(nextQualityCaseNo(['Q-26-001', 'Q-26-003'], T)).toBe('Q-26-004');
    expect(nextQualityCaseNo(['Q-25-012', 'Q-26-002'], T)).toBe('Q-26-003');
    expect(nextQualityCaseNo(['其他', 'Q-26-abc'], T)).toBe('Q-26-001');
    expect(nextQualityCaseNo(['Q-26-099'], T)).toBe('Q-26-100');
  });
  it('从笔记里取出某人已有的编号，已删除的也算，避免重复使用', () => {
    const notes = [
      noteOf('a', 'u1', base()),
      noteOf('b', 'u1', base({ no: 'Q-26-005' }), { tags: [QCASE_TAG, 'del:1700000000000'] }),
      noteOf('c', 'u2', base({ no: 'Q-26-009' })),
      noteOf('d', 'u1', base(), { folder: '个人' }),
      noteOf('e', 'u1', '坏数据'),
    ];
    expect(qualityCaseNumbers(notes, 'u1')).toEqual(['Q-26-001', 'Q-26-005']);
    expect(qualityCaseNumbers(notes, 'u3')).toEqual([]);
  });
  it('标题在没有编号或不良区分时也不会多出空格', () => {
    expect(qualityCaseTitle({ no: '', defect: '变形' })).toBe('质量问题记录 变形');
    expect(qualityCaseTitle({ no: 'Q-26-001', defect: '' })).toBe('质量问题记录 Q-26-001');
  });
  it('今天的日期按本机时区计算', () => {
    expect(qualityCaseToday(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('状态判断', () => {
  it('有关闭日期就是已关闭，即使还有到期的跟踪点', () => {
    expect(qualityCaseStatus(base({ closeDate: '2026-12-03', trackPoints: [{ date: '2026-12-01', result: '' }] }), T)).toBe('closed');
  });
  it('跟踪点到了日期还没有结果，是待跟进；到期当天也算到期', () => {
    expect(qualityCaseStatus(base({ trackPoints: [{ date: T, result: '' }] }), T)).toBe('pending');
    expect(qualityCaseStatus(base({ trackPoints: [{ date: '2026-12-01', result: '' }, { date: '2026-12-20', result: '' }] }), T)).toBe('pending');
  });
  it('已有跟踪结果是跟踪中；待跟进优先于跟踪中', () => {
    expect(qualityCaseStatus(base({ trackPoints: [{ date: '2026-12-01', result: '抽检合格' }, { date: '2027-01-05', result: '' }] }), T)).toBe('tracking');
    expect(qualityCaseStatus(base({ trackPoints: [{ date: '2026-12-01', result: '抽检合格' }, { date: '2026-12-08', result: '' }] }), T)).toBe('pending');
  });
  it('其余情况都是处理中', () => {
    expect(qualityCaseStatus(base(), T)).toBe('processing');
    expect(qualityCaseStatus(base({ trackPoints: [{ date: '2026-12-20', result: '' }] }), T)).toBe('processing');
  });
  it('日期写得不规范的跟踪点不算到期', () => {
    expect(qualityCaseStatus(base({ trackPoints: [{ date: '12-01', result: '' }, { date: '2026-02-30', result: '' }] }), T)).toBe('processing');
  });
});

describe('状态总览与团队汇总', () => {
  const cases = [
    asCase(base()),
    asCase(base({ trackPoints: [{ date: '2026-12-01', result: '合格' }] }), 'u2'),
    asCase(base({ trackPoints: [{ date: '2026-12-01', result: '' }] }), 'u2'),
    asCase(base({ closeDate: '2026-12-01' }), 'u2'),
  ];
  it('四种状态各有多少条', () => {
    expect(countQualityCaseStatuses(cases, T)).toEqual({ processing: 1, tracking: 1, pending: 1, closed: 1, total: 4 });
    expect(countQualityCaseStatuses([], T).total).toBe(0);
  });
  it('团队汇总按成员统计，条数多的排前面', () => {
    const rows = summarizeQualityCaseTeam(cases, [{ id: 'u1', name: '张三' }, { id: 'u2', name: '李四' }], T);
    expect(rows.map(r => [r.name, r.counts.total])).toEqual([['李四', 3], ['张三', 1]]);
    expect(rows[0].counts).toEqual({ processing: 0, tracking: 1, pending: 1, closed: 1, total: 3 });
  });
  it('成员已不在团队里时显示为未知成员', () => {
    expect(summarizeQualityCaseTeam(cases.slice(0, 1), [], T)[0].name).toBe('未知成员');
  });
});

describe('可见范围：本人和管理员', () => {
  it('本人能看到自己的记录，看不到别人的', () => {
    expect(canViewQualityCase({ id: 'u1' }, 'u1')).toBe(true);
    expect(canViewQualityCase({ id: 'u1', role: 'member' }, 'u2')).toBe(false);
  });
  it('管理员能打开任何人的记录；经理和负责人与其他人一样', () => {
    expect(canViewQualityCase({ id: 'u9', role: 'admin' }, 'u2')).toBe(true);
    expect(canViewQualityCase({ id: 'u9', role: 'manager' }, 'u2')).toBe(false);
    expect(canViewQualityCase({ id: 'u9', role: 'leader' }, 'u2')).toBe(false);
  });
  it('没有归属人或没有登录时看不到', () => {
    expect(canViewQualityCase({ id: 'u1' }, undefined)).toBe(false);
    expect(canViewQualityCase(null, 'u1')).toBe(false);
    expect(canViewQualityCase({ id: '' }, '')).toBe(false);
  });
  it('只有本人能修改，管理员不代为修改别人的记录', () => {
    expect(canEditQualityCase({ id: 'u1' }, 'u1')).toBe(true);
    expect(canEditQualityCase({ id: 'u9', role: 'admin' }, 'u2')).toBe(false);
    expect(canEditQualityCase({ id: 'u9', role: 'admin' }, 'u9')).toBe(true);
  });
  it('从全部笔记里取出记录：其他文件夹、没有标记、已删除的都不算', () => {
    const notes = [
      noteOf('a', 'u1', base()),
      noteOf('b', 'u1', base(), { folder: '个人' }),
      noteOf('c', 'u1', base(), { tags: [] }),
      noteOf('d', 'u1', base(), { tags: [QCASE_TAG, 'del:1700000000000'] }),
      noteOf('e', 'u1', '坏数据'),
    ];
    const r = listQualityCases(notes, { id: 'u1' });
    expect(r.cases.map(c => c.id)).toEqual(['a']);
    expect(r.unreadable.map(u => [u.id, u.ownerId, u.reason])).toEqual([['e', 'u1', '内容不是有效的数据格式']]);
  });
  it('普通成员看不到别人的记录，管理员可以', () => {
    const notes = [noteOf('a', 'u1', base()), noteOf('b', 'u2', base()), noteOf('c', 'u2', '坏数据')];
    expect(listQualityCases(notes, { id: 'u1', role: 'member' }).cases.map(c => c.id)).toEqual(['a']);
    const admin = listQualityCases(notes, { id: 'u9', role: 'admin' });
    expect(admin.cases.map(c => c.id).sort()).toEqual(['a', 'b']);
    expect(admin.unreadable.map(u => u.id)).toEqual(['c']);
    expect(listQualityCases(notes, null).cases).toEqual([]);
  });
  it('按发生日期从近到远排列，没有日期的排在后面', () => {
    const notes = [noteOf('old', 'u1', base({ occurredOn: '2026-10-01' })), noteOf('new', 'u1', base({ occurredOn: '2026-12-01' })), noteOf('none', 'u1', base({ occurredOn: '' }))];
    expect(listQualityCases(notes, { id: 'u1' }).cases.map(c => c.id)).toEqual(['new', 'old', 'none']);
  });
  it('发生在同一天时，后创建的排前面；时间也相同时保持原有顺序', () => {
    const same = { occurredOn: '2026-12-01' };
    const notes = [
      noteOf('a', 'u1', base(same), { createdAt: '2026-12-01T00:00:00.000Z' }),
      noteOf('b', 'u1', base(same), { createdAt: '2026-12-02T00:00:00.000Z' }),
      noteOf('c', 'u1', base(same), { createdAt: '2026-12-01T00:00:00.000Z' }),
    ];
    expect(listQualityCases(notes, { id: 'u1' }).cases.map(c => c.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('8D 环节与汇总文字', () => {
  it('标出每个环节是否已填写', () => {
    const steps = qualityCaseSteps(base({
      interimAction: '全检', causes: { man: '', machine: '传感器漂移', material: '', method: '', env: '' },
      permanentAction: '更换传感器', trackPoints: [{ date: '2026-12-01', result: '合格' }], closeDate: '2026-12-03',
    }));
    expect(steps.map(s => [s.label, s.doneText])).toEqual([
      ['基本情况', '已填写'], ['临时措施', '已填写'], ['原因分析', '已填写'], ['长期措施', '已填写'],
      ['水平展开', '未填写'], ['有效性跟踪', '已完成'], ['关闭', '已完成'],
    ]);
    expect(qualityCaseSteps(emptyQualityCase(T)).every(s => !s.done)).toBe(true);
  });
  it('输入联想：列出用过的值，去掉空值和重复，用得多的排前面', () => {
    const cases = [
      asCase(base({ line: '总装线', supplier: ' ' })),
      asCase(base({ line: '注塑线', supplier: '华信精密' })),
      asCase(base({ line: '总装线', supplier: '华信精密' })),
      asCase(base({ line: ' ', supplier: '恒达包装' })),
      asCase(base({ customFields: [{ name: '客户', value: '甲' }, { name: ' ', value: '乙' }] })),
      asCase(base({ customFields: [{ name: '批次号', value: '1' }, { name: '客户', value: '丙' }] })),
    ];
    expect(distinctQualityCaseValues(cases, 'line')).toEqual(['总装线', '注塑线']);
    expect(distinctQualityCaseValues(cases, 'supplier')).toEqual(['华信精密', '恒达包装']);
    expect(qualityCaseCustomFieldNames(cases)).toEqual(['客户', '批次号']);
    expect(distinctQualityCaseValues([], 'line')).toEqual([]);
  });
  it('原因分析只列出填写了的方面', () => {
    expect(qualityCaseCauseText(base({ causes: { man: '操作不当', machine: ' ', material: '', method: '', env: '' }, causeNote: '包装隔层不足' }))).toBe('人：操作不当；包装隔层不足');
    expect(qualityCaseCauseText(base())).toBe('');
    expect(qualityCaseTrackText(base({ trackPoints: [{ date: '2026-12-01', result: '合格' }, { date: '2027-01-05', result: '' }] }))).toBe('2026-12-01：合格；2027-01-05：待填写');
    expect(qualityCaseCustomText(base({ customFields: [{ name: '客户', value: '客户甲' }, { name: '批次', value: '' }] }))).toBe('客户：客户甲；批次：—');
  });
});

describe('图表分析', () => {
  const cases = [
    asCase(base({ line: '总装线', supplier: '华信精密', defect: '外观划伤', occurredOn: '2026-11-02' })),
    asCase(base({ line: '总装线', supplier: '华信精密', defect: '外观划伤', occurredOn: '2026-11-18' })),
    asCase(base({ line: '注塑线', supplier: '自产', defect: '尺寸超差', occurredOn: '2026-12-01' })),
    asCase(base({ line: '', supplier: '', defect: '标识错误', occurredOn: '' })),
  ];
  const all = { today: T };
  it('按产线汇总：条数多的排前面，没有填写的归入「未填写」', () => {
    const r = computeQualityChart(cases, 'line', all);
    expect(r.rows).toEqual([
      { key: '总装线', label: '总装线', count: 2, pct: 50 },
      { key: '注塑线', label: '注塑线', count: 1, pct: 25 },
      { key: QCASE_EMPTY_LABEL, label: QCASE_EMPTY_LABEL, count: 1, pct: 25 },
    ]);
    expect(r.total).toBe(4);
    expect(r.insight).toBe('最多的产线：总装线（2 件）');
  });
  it('可以按供应商、不良区分汇总', () => {
    expect(computeQualityChart(cases, 'supplier', all).insight).toBe('最多的供应商：华信精密（2 件）');
    expect(computeQualityChart(cases, 'defect', all).insight).toBe('最多的不良区分：外观划伤（2 件）');
  });
  it('按状态汇总：四种状态都列出，没有记录的显示 0', () => {
    const r = computeQualityChart(cases, 'status', all);
    expect(r.rows.map(x => [x.label, x.count])).toEqual([['处理中', 4], ['跟踪中', 0], ['待跟进', 0], ['已关闭', 0]]);
    expect(r.insight).toBe('最多的状态：处理中（4 件）');
  });
  it('按月份汇总：按时间先后排列，没有日期的归入「未填写」', () => {
    const r = computeQualityChart(cases, 'month', all);
    expect(r.rows.map(x => [x.label, x.count])).toEqual([['2026-11', 2], ['2026-12', 1], [QCASE_EMPTY_LABEL, 1]]);
    expect(r.insight).toBe('最多的月份：2026-11（2 件）');
  });
  it('并列第一时把并列的都写出来', () => {
    const r = computeQualityChart([cases[0], cases[1], cases[2], asCase(base({ line: '注塑线', occurredOn: '2026-12-02' })), cases[3]], 'line', all);
    expect(r.insight).toBe('最多的产线：总装线、注塑线（各 2 件）');
  });
  it('并列的太多时只列前三个；全部相同时直接说明', () => {
    const tied = ['总装线', '注塑线', '包装线', '冲压线'].flatMap(line => [asCase(base({ line })), asCase(base({ line }))]);
    expect(computeQualityChart([...tied, asCase(base({ line: '焊接线' }))], 'line', all).insight).toBe('最多的产线：总装线、注塑线、包装线等 4 个（各 2 件）');
    expect(computeQualityChart(tied.slice(0, 4), 'line', all).insight).toBe('各产线的记录数相同（各 2 件）');
  });
  it('没有记录时给出说明，不报错', () => {
    const r = computeQualityChart([], 'line', all);
    expect(r.rows).toEqual([]);
    expect(r.insight).toBe('这个范围内还没有记录');
  });
  it('按时间范围筛选：近一个月、近三个月、近半年', () => {
    const dated = cases.slice(0, 3).concat([asCase(base({ occurredOn: '2026-11-09' })), asCase(base({ occurredOn: '2026-11-08' }))]);
    expect(resolveQualityCaseRange({ preset: 'all', from: '', to: '' }, T)).toBeNull();
    expect(resolveQualityCaseRange({ preset: 'm1', from: '', to: '' }, T)).toEqual({ from: '2026-11-09', to: T });
    expect(resolveQualityCaseRange({ preset: 'm3', from: '', to: '' }, T)).toEqual({ from: '2026-09-09', to: T });
    expect(resolveQualityCaseRange({ preset: 'm6', from: '', to: '' }, T)).toEqual({ from: '2026-06-09', to: T });
    expect(computeQualityChart(dated, 'line', { ...all, range: { preset: 'm1', from: '', to: '' } }).total).toBe(3);
    expect(computeQualityChart(dated, 'line', { ...all, range: { preset: 'm3', from: '', to: '' } }).total).toBe(5);
    // 没有日期的记录在有范围筛选时不计入
    expect(computeQualityChart(cases, 'line', { ...all, range: { preset: 'm3', from: '', to: '' } }).total).toBe(3);
  });
  it('自定义范围：起止写反时自动调换，只写一头时只限制一头', () => {
    expect(resolveQualityCaseRange({ preset: 'custom', from: '2026-12-01', to: '2026-11-01' }, T)).toEqual({ from: '2026-11-01', to: '2026-12-01' });
    expect(resolveQualityCaseRange({ preset: 'custom', from: '2026-11-18', to: '' }, T)).toEqual({ from: '2026-11-18', to: null });
    expect(resolveQualityCaseRange({ preset: 'custom', from: '', to: '2026-11-18' }, T)).toEqual({ from: null, to: '2026-11-18' });
    expect(resolveQualityCaseRange({ preset: 'custom', from: '写错了', to: '' }, T)).toBeNull();
    const r = computeQualityChart(cases, 'defect', { ...all, range: { preset: 'custom', from: '2026-11-18', to: '2026-12-01' } });
    // 条数相同时按首次出现的顺序排列
    expect(r.rows.map(x => x.label)).toEqual(['外观划伤', '尺寸超差']);
    expect(r.total).toBe(2);
  });
  it('月份移动时处理月末日期', () => {
    expect(shiftMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(shiftMonths('2024-03-31', -1)).toBe('2024-02-29');
    expect(shiftMonths('2026-12-15', -12)).toBe('2025-12-15');
    expect(shiftMonths('2026-01-31', 1)).toBe('2026-02-28');
  });
});

describe('分享', () => {
  it('文字摘要包含主要信息，没填写的用「—」表示', () => {
    const text = buildQualityCaseShareText(base({ line: '总装线', supplier: '华信精密', permanentAction: '更换包装盘' }), T);
    expect(text).toBe([
      '质量问题记录 Q-26-001',
      '不良区分：外观划伤　日期：2026-11-02',
      '产线：总装线　供应商：华信精密',
      '问题描述：壳体出现划痕',
      '临时措施：—',
      '原因分析：—',
      '长期措施：更换包装盘',
      '状态：处理中',
    ].join('\n'));
  });
  it('有水平展开、跟踪、关闭结论、自定义字段时一并带上', () => {
    const text = buildQualityCaseShareText(base({
      horizontalSpread: '三种物料同步更换', trackPoints: [{ date: '2026-12-01', result: '合格' }], closeDate: '2026-12-03', closeConclusion: '连续 5 批无异常',
      customFields: [{ name: '客户', value: '客户甲' }],
    }), T);
    expect(text).toContain('水平展开结果：三种物料同步更换');
    expect(text).toContain('有效性跟踪：2026-12-01：合格');
    expect(text).toContain('关闭结论：连续 5 批无异常');
    expect(text).toContain('自定义字段：客户：客户甲');
    expect(text.endsWith('状态：已关闭')).toBe(true);
  });
  it('邮件地址的主题和正文编码正确', () => {
    const c = base();
    const url = buildQualityCaseMailtoUrl(c, T);
    expect(url.startsWith('mailto:?subject=')).toBe(true);
    const params = new URLSearchParams(url.slice('mailto:?'.length));
    expect(params.get('subject')).toBe('质量问题记录 Q-26-001 外观划伤');
    expect(params.get('body')).toBe(buildQualityCaseShareText(c, T));
  });
  it('系统分享的内容有标题和正文', () => {
    const p = buildQualityCaseSharePayload(base(), T);
    expect(p.title).toBe('质量问题记录 Q-26-001 外观划伤');
    expect(p.text.startsWith('质量问题记录 Q-26-001\n')).toBe(true);
    expect(p.text).toContain('来自团队业务中台');
  });
});
