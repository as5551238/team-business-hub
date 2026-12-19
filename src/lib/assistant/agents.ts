/**
 * TBH 助手层 · Agent 协作
 *
 * 三层 Agent：个人（服务本人）、业务模块（推动一个业务的闭环）、团队（跨业务协调）。
 * 三层配置：团队原则（全员继承，不可修改）→ 角色模板 → 个人微调（不能覆盖团队原则）。
 * 协调流程：团队 Agent 发现停滞 → 给出方案 → 由人确认 → 写入业务 → 留痕。
 *
 * 说明：TBH Next 的 Agent 协作是模拟代码，这里重新实现了可运行的版本；
 * 沿用了它「先确认、可撤销、有审计」的思路。
 */
import { loadJSON, saveJSON, todayISO, uid } from './core';
import { pushTeamData, markLocalSaved, hasOwnContent } from './teamCloud';
import { type LoopStore, type LoopState, daysInStage, setImprovements } from './loop';

export type AgentTier = 'team' | 'module' | 'personal';
export interface AgentTuning { persona: string; style: '简洁要点' | '详细说明' | '先结论后依据'; proactivity: '仅提醒' | '先草稿后由我决定' | '低风险事项代办'; focus: string[]; quietHours: string }
export interface AgentDef { /** 应用自动生成的（默认团队 Agent、补齐的模块 Agent）。是不是默认内容仍按名称、角色、配置判断 */ generated?: boolean; id: string; tier: AgentTier; name: string; role: string; ownerUserId?: string; goalId?: string; tuning: AgentTuning; createdAt: string }

export interface Principle { id: string; title: string; desc: string }
export const DEFAULT_PRINCIPLES: Principle[] = [
  { id: 'confirm', title: '先确认后执行', desc: '影响他人或关闭业务的操作，必须经人确认后才执行。' },
  { id: 'data', title: '数据说话', desc: '每个结论都要有指标或记录支撑。' },
  { id: 'human-decides', title: 'Agent 提建议，人做决定', desc: '不替人下判断，尤其是评价人、分配工作。' },
  { id: 'attention', title: '保护注意力', desc: '非紧急不打扰，遵守每个人的安静时段。' },
  { id: 'personal-data', title: '个人数据归个人', desc: '个人 Agent 首先服务于本人；团队层只看汇总。' },
  { id: 'traceable', title: '可追溯、可撤销', desc: '每个动作都留有记录，本人可查看和撤销。' },
];

const PRINCIPLES_KEY = 'tbh-team-principles';
const AGENTS_KEY = 'tbh-agents';
const AUDIT_KEY = 'tbh-agent-audit';

export function getPrinciples(): Principle[] {
  const v = loadJSON<Principle[]>(PRINCIPLES_KEY, DEFAULT_PRINCIPLES);
  if (!Array.isArray(v)) return DEFAULT_PRINCIPLES;
  const list = v.filter(p => !!p && typeof p.id === 'string' && typeof p.title === 'string' && typeof p.desc === 'string');
  return list.length ? list : DEFAULT_PRINCIPLES;
}
export function savePrinciples(p: Principle[]): void {
  // 这次保存是不是把自定义的原则改回了默认：只有这种明确的改动才上传一份「空记录」，其他设备随之恢复默认
  const wasOwn = hasOwnContent('principles', loadJSON<unknown>(PRINCIPLES_KEY, null));
  saveJSON(PRINCIPLES_KEY, p);
  markLocalSaved('principles');
  // 「团队共同记忆上云」打开时，再保存一份到云端（关闭时 pushTeamData 什么都不做）
  void pushTeamData('principles', p, { explicit: wasOwn && !hasOwnContent('principles', p) });
}

export const ROLE_TEMPLATES: Record<string, Partial<AgentTuning> & { focus: string[] }> = {
  质量经理: { persona: '温和的同事', style: '简洁要点', proactivity: '先草稿后由我决定', focus: ['业务闭环', '团队协调', '供应商'] },
  SQE: { persona: '温和的同事', style: '详细说明', proactivity: '仅提醒', focus: ['供应商', '审核'] },
  IQC: { persona: '温和的同事', style: '简洁要点', proactivity: '先草稿后由我决定', focus: ['检验', '人员培训'] },
  通用: { persona: '温和的同事', style: '简洁要点', proactivity: '先草稿后由我决定', focus: ['业务闭环'] },
};

/** 两份配置是否相同；缺少的字段按默认值补齐后再比较 */
function sameTuning(a: AgentTuning | undefined, b: AgentTuning): boolean {
  const norm = (t: AgentTuning | undefined): AgentTuning => ({ ...defaultTuning(), ...(t && typeof t === 'object' ? t : {}), focus: Array.isArray(t?.focus) ? t.focus : [] });
  const x = norm(a); const y = norm(b);
  return x.persona === y.persona && x.style === y.style && x.proactivity === y.proactivity && x.quietHours === y.quietHours
    && x.focus.length === y.focus.length && x.focus.every((v, i) => v === y.focus[i]);
}
/**
 * 这个 Agent 是不是应用自动生成的、并且没有改动过（名称、角色、配置都是默认值）。
 * 这类 Agent 不算团队自己的内容：「团队共同记忆上云」不会把它上传，也不会因为它而覆盖别的设备。
 */
export function isDefaultAgent(a: AgentDef): boolean {
  if (!a || a.tier === 'personal') return false;
  if (!sameTuning(a.tuning, defaultTuning())) return false;
  if (a.tier === 'team') return a.name === '团队中枢 Agent' && a.role === '团队';
  if (a.tier === 'module') return a.role === '业务模块' && typeof a.goalId === 'string' && !!a.goalId && a.name.endsWith(' Agent');
  return false;
}
export function defaultTuning(role = '通用'): AgentTuning {
  const t = ROLE_TEMPLATES[role] ?? ROLE_TEMPLATES.通用;
  return { persona: t.persona ?? '温和的同事', style: t.style ?? '简洁要点', proactivity: t.proactivity ?? '先草稿后由我决定', focus: [...t.focus], quietHours: '22:00–07:30' };
}

const TIERS: AgentTier[] = ['team', 'module', 'personal'];
export function loadAgents(): AgentDef[] {
  const v = loadJSON<AgentDef[]>(AGENTS_KEY, []);
  if (!Array.isArray(v)) return [];
  // 逐条校验：结构不对的条目忽略；缺少配置的补上默认配置
  return v.filter(a => !!a && typeof a.id === 'string' && typeof a.name === 'string' && TIERS.includes(a.tier)).map(a => ({ ...a, tuning: a.tuning && typeof a.tuning === 'object' ? { ...defaultTuning(), ...a.tuning, focus: Array.isArray(a.tuning.focus) ? a.tuning.focus : [] } : defaultTuning() }));
}
/**
 * auto 为 true 表示是应用自动生成的（首次建立默认 Agent、跟踪业务时补齐模块 Agent），这类保存不上传默认内容。
 * 使用者保存时，只有「团队共用的 Agent 从自定义变回只剩默认」这一种改动会上传一份「空记录」，其他设备随之恢复默认。
 */
export function saveAgents(a: AgentDef[], opts: { auto?: boolean } = {}): void {
  const wasOwn = hasOwnContent('agents', loadJSON<unknown>(AGENTS_KEY, null));
  saveJSON(AGENTS_KEY, a);
  markLocalSaved('agents');
  const reset = !opts.auto && wasOwn && !hasOwnContent('agents', a);
  void pushTeamData('agents', a, { explicit: reset });
}

/** 首次使用时建立默认的三层 Agent：团队 1 个 + 本人 1 个；业务模块 Agent 在跟踪业务时自动补齐 */
export function ensureDefaultAgents(userId: string, userName: string, role: string): AgentDef[] {
  const cur = loadAgents();
  let list = cur;
  if (!list.some(a => a.tier === 'team')) list = [...list, { generated: true, id: uid('agent'), tier: 'team', name: '团队中枢 Agent', role: '团队', tuning: defaultTuning(), createdAt: new Date().toISOString() }];
  if (userId && !list.some(a => a.tier === 'personal' && a.ownerUserId === userId)) list = [...list, { id: uid('agent'), tier: 'personal', name: `${userName}的伙伴`, role, ownerUserId: userId, tuning: defaultTuning(role), createdAt: new Date().toISOString() }];
  if (list.length !== cur.length) saveAgents(list, { auto: true });
  return list;
}
export function ensureModuleAgents(agents: AgentDef[], store: LoopStore, goalTitle: (id: string) => string): AgentDef[] {
  let list = agents;
  for (const s of Object.values(store)) {
    if (!list.some(a => a.tier === 'module' && a.goalId === s.goalId)) list = [...list, { generated: true, id: uid('agent'), tier: 'module', name: `${goalTitle(s.goalId).slice(0, 10)} Agent`, role: '业务模块', goalId: s.goalId, tuning: defaultTuning(), createdAt: new Date().toISOString() }];
  }
  if (list.length !== agents.length) saveAgents(list, { auto: true });
  return list;
}
export function createAgent(input: { tier: AgentTier; name: string; role: string; ownerUserId?: string; goalId?: string; tuning: AgentTuning }): AgentDef[] {
  const list = [...loadAgents(), { id: uid('agent'), ...input, createdAt: new Date().toISOString() }];
  saveAgents(list); return list;
}
/** 个人微调：传入要改的字段即可（合并到现有配置上） */
export function updateAgentTuning(id: string, tuning: Partial<AgentTuning>): AgentDef[] {
  const list = loadAgents().map(a => a.id === id ? { ...a, tuning: { ...a.tuning, ...tuning } } : a);
  saveAgents(list); return list;
}
export function removeAgent(id: string): AgentDef[] { const list = loadAgents().filter(a => a.id !== id); saveAgents(list); return list; }

/* ================= 微调的边界 ================= */
/** 个人微调只能改变「怎么做」，不能改变「做不做」。这里校验会被团队原则拒绝的设置。 */
export function validateTuning(patch: Record<string, unknown>, principles: Principle[] = getPrinciples()): { ok: boolean; violations: { field: string; principle: string; reason: string }[] } {
  const violations: { field: string; principle: string; reason: string }[] = [];
  const has = (id: string) => principles.some(p => p.id === id);
  if (patch.skipConfirm === true && has('confirm')) violations.push({ field: 'skipConfirm', principle: '先确认后执行', reason: '「先确认后执行」是团队原则，个人微调不能关闭确认。' });
  if (patch.readOthersPrivate === true && has('personal-data')) violations.push({ field: 'readOthersPrivate', principle: '个人数据归个人', reason: '不能让 Agent 读取其他人的个人数据。' });
  if (patch.ratePeople === true && has('human-decides')) violations.push({ field: 'ratePeople', principle: 'Agent 提建议，人做决定', reason: 'Agent 不能评价人，评价由人来做。' });
  return { ok: violations.length === 0, violations };
}

/* ================= 协调 ================= */
export interface CoordinationProposal { goalId: string; goalTitle: string; reason: string; steps: { what: string; status: '未开始' | '进行中' | '已完成' }[] }
export const STALL_DAYS = 30;

/** 团队 Agent 的巡检：找出改进阶段停滞超过 30 天的业务，并给出拆分方案 */
export function scanCoordination(store: LoopStore, goalTitle: (id: string) => string, today: string = todayISO()): CoordinationProposal[] {
  const out: CoordinationProposal[] = [];
  for (const s of Object.values(store)) {
    if (s.stage !== 'improve') continue;
    const days = daysInStage(s, today);
    if (days < STALL_DAYS) continue;
    const name = goalTitle(s.goalId);
    const first = s.improvements[0]?.what ?? '改进措施';
    out.push({ goalId: s.goalId, goalTitle: name, reason: `「${name}」的改进已停滞 ${days} 天。`,
      steps: [{ what: `第 1 步：把「${first}」拆成可在 3 天内完成的小步骤`, status: '进行中' }, { what: '第 2 步：完成第一步并记录结果', status: '未开始' }, { what: '第 3 步：根据结果决定是否进入改进后跟踪', status: '未开始' }] });
  }
  return out;
}

/** 人确认方案后：把步骤写入业务，重新开始计算停滞天数，并留下记录 */
export function applyCoordination(store: LoopStore, p: CoordinationProposal, now: Date = new Date()): LoopStore {
  const s: LoopState | undefined = store[p.goalId]; if (!s) return store;
  const withSteps = setImprovements(store, p.goalId, p.steps, now);
  const n = withSteps[p.goalId];
  return { ...withSteps, [p.goalId]: { ...n, enteredAt: now.toISOString(), history: [{ at: now.toISOString(), who: 'agent', kind: 'improve', text: `团队中枢 Agent 协调：${p.reason} 已由负责人确认拆分为 ${p.steps.length} 个步骤` }, ...n.history] } };
}

/* ================= 审计 ================= */
export interface AuditEntry { id: string; at: string; who: string; action: string; refId?: string }
export function appendAudit(who: string, action: string, refId?: string, now: Date = new Date()): AuditEntry[] {
  const list = [ { id: uid('audit'), at: now.toISOString(), who, action, refId }, ...loadAudit() ].slice(0, 200);
  saveJSON(AUDIT_KEY, list); return list;
}
export function loadAudit(): AuditEntry[] {
  const v = loadJSON<AuditEntry[]>(AUDIT_KEY, []);
  return Array.isArray(v) ? v.filter(e => !!e && typeof e.at === 'string' && typeof e.action === 'string') : [];
}
/** 当前用户能否调整某个 Agent 的配置：团队层和业务模块层可以调整；个人层只有本人可以 */
export function canTuneAgent(a: AgentDef, userId: string | undefined): boolean {
  return a.tier !== 'personal' || (!!userId && a.ownerUserId === userId);
}
