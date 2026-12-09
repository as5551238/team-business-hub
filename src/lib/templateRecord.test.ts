import { describe, it, expect } from 'vitest';
import type { Note } from '@/types';
import { getModel } from './templateLibrary';
import { draftWorkspace, createWorkspace } from './templateOps';
import {
  TEMPLATE_RECORD_FOLDER, TEMPLATE_RECORD_TAG, buildTemplateRecordData, buildTemplateRecordNote, buildTemplateRecordNoteUpdates,
  isTemplateRecordNote, listTemplateRecords, parseTemplateRecord, templateRecordCount, templateRecordTitle,
} from './templateRecord';

const GOAL = { id: 'g_1', title: '供应商来料合格率提升到 99%' };

function noteOf(id: string, ownerId: string, content: string, extra: Partial<Note> = {}): Note {
  return {
    id, teamId: '__default__', title: '分析记录', content, folder: TEMPLATE_RECORD_FOLDER, color: '#ffffff', isPinned: false, category: '',
    tags: [TEMPLATE_RECORD_TAG], linkedItemId: null, linkedItemType: null, createdBy: ownerId, updatedBy: ownerId,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z', ...extra,
  };
}

function sevenRecord() {
  return buildTemplateRecordData(getModel('seven')!, draftWorkspace(getModel('seven')!), GOAL, { isDraft: true, now: new Date('2026-12-09T08:00:00.000Z') });
}

describe('分析记录：是否属于分析记录', () => {
  it('文件夹和标记同时满足才是分析记录', () => {
    expect(isTemplateRecordNote({ folder: TEMPLATE_RECORD_FOLDER, tags: [TEMPLATE_RECORD_TAG] })).toBe(true);
    expect(isTemplateRecordNote({ folder: '工作', tags: [TEMPLATE_RECORD_TAG] })).toBe(false);
    expect(isTemplateRecordNote({ folder: TEMPLATE_RECORD_FOLDER, tags: ['qcase'] })).toBe(false);
    expect(isTemplateRecordNote({ folder: TEMPLATE_RECORD_FOLDER, tags: undefined as unknown as string[] })).toBe(false);
    expect(TEMPLATE_RECORD_FOLDER).toBe('分析记录');
  });
});

describe('分析记录：保存成笔记', () => {
  it('新建的记录是一条放在「分析记录」文件夹里的笔记，带 tpl-record 标记，内容是 JSON', () => {
    const data = sevenRecord();
    const note = buildTemplateRecordNote(data, 2, 'u1');
    expect(note.folder).toBe('分析记录');
    expect(note.tags).toEqual(['tpl-record']);
    expect(note.title).toBe('麦肯锡 7S · 分析记录 2');
    expect(note.createdBy).toBe('u1');
    expect(note.linkedItemId).toBe('g_1');
    expect(note.linkedItemType).toBe('goal');
    expect(JSON.parse(note.content)).toEqual(data);
    // 摘要放在最前面
    expect(note.content.startsWith('{"summary":')).toBe(true);
    expect(data.summary).toContain('战略 4 分');
    expect(data.summary).toContain('最弱：「风格」、「技能」（2 分）');
    expect(data.savedAt).toBe('2026-12-09T08:00:00.000Z');
    expect(data.v).toBe(1);
    expect(data.kind).toBe('tpl-record');
  });

  it('没有关联目标时不写关联', () => {
    const data = buildTemplateRecordData(getModel('scqa')!, draftWorkspace(getModel('scqa')!), null, { isDraft: false });
    const note = buildTemplateRecordNote(data, 1, 'u1');
    expect(note.linkedItemId).toBeNull();
    expect(note.linkedItemType).toBeNull();
    expect(JSON.parse(note.content)).toMatchObject({ goalId: null, goalTitle: '', isDraft: false });
    expect(note.title).toBe('SCQA 开场结构 · 分析记录 1');
  });

  it('更新已有的记录：保留标题和原有的其他标记', () => {
    const updates = buildTemplateRecordNoteUpdates(sevenRecord(), ['mark:重要'], 'u1');
    expect(updates.tags).toEqual(['mark:重要', 'tpl-record']);
    expect(updates.folder).toBe('分析记录');
    expect(updates.linkedItemId).toBe('g_1');
    expect(updates.linkedItemType).toBe('goal');
    expect(updates.updatedBy).toBe('u1');
    expect(updates.title).toBeUndefined();
    expect(buildTemplateRecordNoteUpdates(sevenRecord(), undefined, 'u1').tags).toEqual(['tpl-record']);
  });

  it('标题由模型名称和序号组成', () => {
    expect(templateRecordTitle('逻辑树', 3)).toBe('逻辑树 · 分析记录 3');
  });
});

describe('分析记录：读回来', () => {
  it('17 个模型保存后都能读回来，内容与保存前相同', () => {
    for (const id of Object.keys(draftAll()).sort()) {
      const model = getModel(id)!;
      const ws = draftWorkspace(model);
      const data = buildTemplateRecordData(model, ws, GOAL, { isDraft: false });
      const note = noteOf(`n-${id}`, 'u1', JSON.stringify(data), { linkedItemId: GOAL.id, linkedItemType: 'goal' });
      const parsed = parseTemplateRecord(note);
      expect(parsed.ok, id).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.record.data.workspace, id).toEqual(ws);
      expect(parsed.record.data.modelId).toBe(id);
      expect(parsed.record.data.goalTitle).toBe(GOAL.title);
      expect(parsed.record.id).toBe(`n-${id}`);
    }
  });

  function draftAll() {
    const out: Record<string, unknown> = {};
    for (const m of ['scqa', 'mece', 'tree', 'hypothesis', 'horizon', 'matrix', 'nine', 'pareto', 'bridge', 'driver', 'seven', 'scp', 'journey', 'pyramid', 'story', 'influence', 'tests']) {
      out[m] = draftWorkspace(getModel(m)!);
    }
    return out;
  }

  it('读不出来的记录给出原因，不抛错', () => {
    const bad = (content: string) => parseTemplateRecord(noteOf('n', 'u1', content));
    expect(bad('')).toEqual({ ok: false, reason: '内容不是有效的数据格式' });
    expect(bad('普通笔记')).toEqual({ ok: false, reason: '内容不是有效的数据格式' });
    expect(bad('[1,2]')).toEqual({ ok: false, reason: '内容不是有效的数据格式' });
    expect(bad(JSON.stringify({ v: 1 }))).toEqual({ ok: false, reason: '不是分析记录的内容' });
    expect(bad(JSON.stringify({ kind: 'tpl-record', modelId: 'nope' }))).toEqual({ ok: false, reason: '保存这条记录的模型已不存在' });
    expect(bad(JSON.stringify({ kind: 'tpl-record', v: 99, modelId: 'seven' }))).toEqual({ ok: false, reason: '这条记录由更新的版本保存，请更新应用后再打开' });
    expect(bad(JSON.stringify({ kind: 'tpl-record', modelId: 'seven', workspace: 'nope' }))).toEqual({ ok: false, reason: '填写的内容无法读取' });
  });

  it('在笔记里打开并改动过正文后，被编辑器包进段落标签的内容仍然读得出来', () => {
    const content = JSON.stringify(sevenRecord());
    const wrapped = `<p>${content.replace(/"/g, '&quot;')}</p>`;
    const parsed = parseTemplateRecord(noteOf('n', 'u1', wrapped));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.record.data.workspace.kind).toBe('score');
  });

  it('缺少摘要时用填写的内容补上；标记为草稿的记录保留这个状态', () => {
    const data = sevenRecord();
    const noSummary = JSON.stringify({ ...data, summary: '' });
    const parsed = parseTemplateRecord(noteOf('n', 'u1', noSummary));
    expect(parsed.ok && parsed.record.data.summary).toContain('战略 4 分');
    expect(parsed.ok && parsed.record.data.isDraft).toBe(true);
  });
});

describe('分析记录：序号与列表', () => {
  const content = (modelId: string) => JSON.stringify(buildTemplateRecordData(getModel(modelId)!, draftWorkspace(getModel(modelId)!), null, { isDraft: false }));

  it('新记录的序号接着这个人已有的记录往下排，只算本人的和同一个模型的', () => {
    const notes = [
      noteOf('a', 'u1', content('seven')), noteOf('b', 'u1', content('seven')), noteOf('c', 'u2', content('seven')),
      noteOf('d', 'u1', content('tree')), noteOf('e', 'u1', '读不出来'), { ...noteOf('f', 'u1', content('seven')), folder: '工作' },
    ];
    expect(templateRecordCount(notes, 'u1', 'seven')).toBe(2);
    expect(templateRecordCount(notes, 'u1', 'tree')).toBe(1);
    expect(templateRecordCount(notes, 'u3', 'seven')).toBe(0);
    expect(templateRecordCount(undefined, 'u1', 'seven')).toBe(0);
  });

  it('只列出这个人自己保存的记录，最近保存的排在前面；移入回收站的不列出', () => {
    const notes = [
      noteOf('old', 'u1', content('seven'), { updatedAt: '2026-12-01T00:00:00.000Z' }),
      noteOf('new', 'u1', content('tree'), { updatedAt: '2026-12-05T00:00:00.000Z' }),
      noteOf('other', 'u2', content('tree')),
      noteOf('deleted', 'u1', content('tree'), { tags: ['tpl-record', 'del:1700000000000'] }),
      noteOf('plain', 'u1', '普通笔记', { tags: [] }),
    ];
    const mine = listTemplateRecords(notes, 'u1');
    expect(mine.records.map(r => r.id)).toEqual(['new', 'old']);
    expect(mine.records[0].data.modelName).toBe('逻辑树');
    expect(mine.unreadable).toEqual([]);
    // 别人的记录、管理员都看不到（沿用笔记的规则：不是「工作」文件夹的笔记只有本人可见）
    expect(listTemplateRecords(notes, 'u2').records.map(r => r.id)).toEqual(['other']);
    expect(listTemplateRecords(notes, 'admin').records).toEqual([]);
    expect(listTemplateRecords(notes, null).records).toEqual([]);
  });

  it('读不出来的记录单独列出，并说明原因', () => {
    const result = listTemplateRecords([noteOf('bad', 'u1', '被改动过的内容')], 'u1');
    expect(result.records).toEqual([]);
    expect(result.unreadable).toEqual([{ id: 'bad', ownerId: 'u1', title: '分析记录', reason: '内容不是有效的数据格式', updatedAt: '2026-12-02T00:00:00.000Z' }]);
  });

  it('没有填写内容就保存的记录也能读回来', () => {
    const model = getModel('tests')!;
    const data = buildTemplateRecordData(model, createWorkspace(model.spec), null, { isDraft: false });
    const parsed = parseTemplateRecord(noteOf('n', 'u1', JSON.stringify(data)));
    expect(parsed.ok && parsed.record.data.summary).toBe('回答「是」0 / 10 条');
  });
});
