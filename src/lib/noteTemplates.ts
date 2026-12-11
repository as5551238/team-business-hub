/**
 * noteTemplates — 笔记模板体系（P0-2）
 * 线上 templates 表 type 列有 check 约束（探测 2026-11-30：type='note' 被拒 23514），
 * 故笔记模板走本地常量 + localStorage 自定义模板（设备级），不落 DB。
 */

export interface NoteTemplate {
  id: string;
  title: string;
  description: string;
  folder: string;
  category: string;
  contentHtml: string;
}

/** 三个质量管理场景预置模板（TBH 真实用户高频：过程审核/供应商会议/8D） */
export const PRESET_NOTE_TEMPLATES: NoteTemplate[] = [
  {
    id: 'tpl-audit',
    title: '现场过程审核记录',
    description: '过程审核现场记录：基本信息/发现项/判定',
    folder: '工作',
    category: '审核',
    contentHtml: [
      '<h2>审核信息</h2>',
      '<p>审核日期：____ / 审核员：____ / 区域/工序：____</p>',
      '<h2>审核依据</h2>',
      '<p>（如：控制计划 / 作业指导书 / 检验规范）</p>',
      '<h2>发现项记录</h2>',
      '<table></table><p>1. 发现描述：____；条款依据：____；等级（严重/一般/观察）：____</p>',
      '<h2>判定与结论</h2>',
      '<p>结论：□ 符合 □ 有条件接受 □ 不符合</p><p><span data-note-mark="待办"></span>后续行动：____</p>',
    ].join(''),
  },
  {
    id: 'tpl-supplier-meeting',
    title: '供应商会议纪要',
    description: '供应商沟通/审核会议：议题/结论/行动项',
    folder: '工作',
    category: '会议',
    contentHtml: [
      '<h2>会议信息</h2>',
      '<p>日期：____ / 供应商：____ / 参会人：我方____ 供方____</p>',
      '<h2>议题</h2>',
      '<p>1. ____</p>',
      '<h2>讨论与结论</h2>',
      '<p>（逐条记录结论与依据）</p>',
      '<h2>行动项</h2>',
      '<ul data-type="taskList"><li data-checked="false" data-type="taskItem"><label></label><div><p>负责人____：____（截止 ____）</p></div></li></ul>',
    ].join(''),
  },
  {
    id: 'tpl-8d',
    title: '8D 问题报告',
    description: '质量问题 8D 报告骨架',
    folder: '工作',
    category: '质量',
    contentHtml: [
      '<h2>D1 组建团队</h2><p>成员：____</p>',
      '<h2>D2 问题描述</h2><p>What/When/Where/How many：____</p>',
      '<h2>D3 临时遏制措施</h2><p>____</p>',
      '<h2>D4 根因分析</h2><p>发生根因：____ / 流出根因：____</p>',
      '<h2>D5 永久纠正措施</h2><p>____</p>',
      '<h2>D6 实施验证</h2><p>____</p>',
      '<h2>D7 预防再发</h2><p>____</p>',
      '<h2>D8 团队祝贺</h2><p>____</p>',
    ].join(''),
  },
];

const CUSTOM_TPL_KEY = 'tbh-note-templates';

function readCustom(): NoteTemplate[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TPL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(t => t && t.id && t.title && typeof t.contentHtml === 'string') : [];
  } catch { return []; }
}

function writeCustom(list: NoteTemplate[]) {
  try { localStorage.setItem(CUSTOM_TPL_KEY, JSON.stringify(list)); } catch { /* full */ }
}

export function listNoteTemplates(): NoteTemplate[] {
  return [...PRESET_NOTE_TEMPLATES, ...readCustom()];
}

export function saveCustomTemplate(tpl: NoteTemplate): boolean {
  const list = readCustom();
  if (list.some(t => t.id === tpl.id)) return false;
  list.push(tpl);
  writeCustom(list);
  return true;
}

export function deleteCustomTemplate(id: string): boolean {
  const list = readCustom();
  const next = list.filter(t => t.id !== id);
  if (next.length === list.length) return false;
  writeCustom(next);
  return true;
}

export function findTemplate(id: string): NoteTemplate | null {
  return listNoteTemplates().find(t => t.id === id) || null;
}

/** 笔记面板里「全部文件夹」这个选项的值 */
export const ALL_FOLDERS = '全部';

/** 没有指定文件夹时，新建的笔记放进这里 */
export const DEFAULT_NOTE_FOLDER = '工作';

/**
 * 新建的笔记保存到哪个文件夹（普通新建和从模板新建共用这一条规则）。
 * - 当前选中了某个具体文件夹：笔记进入这个文件夹
 * - 当前选中的是「全部」：从模板新建的笔记使用模板自带的文件夹，普通新建的笔记放进「工作」
 */
export function resolveNewNoteFolder(folderFilter: string, template?: NoteTemplate | null): string {
  if (folderFilter && folderFilter !== ALL_FOLDERS) return folderFilter;
  return template?.folder || DEFAULT_NOTE_FOLDER;
}
