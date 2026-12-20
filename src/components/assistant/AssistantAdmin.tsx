/**
 * TBH 助手层 · 管理中心里的三个设置区
 * - FeatureSwitchSection  新功能开关（放在「设置」里）
 * - ConnectorsSection     信息连接与授权（放在「集成」里）
 * - PrinciplesSection    团队原则（放在「AI 设置」里）
 */
import { useEffect, useState, type ReactNode } from 'react';
import { FEATURE_KEYS, FEATURE_LABELS, getFeatureState, setFeature, setMaster, subscribeFeatures, isFeatureOn, useAssistantFeatures } from '@/lib/assistant/core';
import { getMainCategories, setMainCategories, DEFAULT_MAIN_CATEGORIES } from '@/lib/assistant/priorities';
import { getChannels, saveChannels, NOT_READ } from '@/lib/assistant/inbox';
import { getPrinciples, savePrinciples, type Principle } from '@/lib/assistant/agents';
import { restorableKinds, restoreLocalBackup, type TeamDataKind } from '@/lib/assistant/teamCloud';

function useFeatures() {
  const [, force] = useState(0);
  useEffect(() => subscribeFeatures(() => force(v => v + 1)), []);
  return getFeatureState();
}

/** 分区卡片；bare=true 时只保留标题和内容（用于已经被外层卡片包裹的场合） */
function Section({ title, children, testId, bare = false }: { title: string; children: ReactNode; testId?: string; bare?: boolean }) {
  return (
    <div className={bare ? 'space-y-3' : 'bg-card border border-border rounded-xl p-4 space-y-3'} data-testid={testId}>
      <div className="text-sm font-semibold">{title}</div>
      {children}
    </div>
  );
}
/** 开关。large=true 时外观不变，但可点区域扩大到 44×44 像素（手机上使用） */
const Switch = ({ on, onChange, disabled, label, large = false }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string; large?: boolean }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} style={{ width: large ? 44 : 38, height: large ? 44 : 22, borderRadius: 999, background: large ? 'transparent' : on ? '#1e40af' : '#cbd5e1', position: 'relative', border: 0, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, flexShrink: 0 }}>
    {large && <span style={{ position: 'absolute', top: 11, left: 3, width: 38, height: 22, borderRadius: 999, background: on ? '#1e40af' : '#cbd5e1' }} />}
    <span style={{ position: 'absolute', top: large ? 13 : 2, left: large ? (on ? 21 : 6) : on ? 18 : 2, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
  </button>
);

/** 新功能开关 */
export function FeatureSwitchSection() {
  const f = useFeatures();
  const [cats, setCats] = useState(getMainCategories().join('、'));
  return (
    <Section title="新功能开关" testId="feature-switches">
      <div className="flex items-center justify-between text-xs"><span><b>总开关</b>：关闭后所有新增内容从界面上消失，系统回到原来的样子。</span><Switch on={f.master} onChange={v => { setMaster(v); }} label="新功能总开关" /></div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {FEATURE_KEYS.map(k => (
          <div key={k} className="flex items-center justify-between text-xs border border-border rounded-lg px-2 py-1.5"><span>{FEATURE_LABELS[k]}</span><Switch on={f.on[k]} disabled={!f.master} onChange={v => setFeature(k, v)} label={FEATURE_LABELS[k]} /></div>
        ))}
      </div>
      <div className="text-xs">
        <div className="mb-1"><b>哪些业务分类算「团队主业务」</b>（用顿号分隔；用于计算贴合度和优先级）</div>
        <div className="flex gap-2">
          <input className="flex-1 border border-border rounded-lg px-2 py-1 text-xs" value={cats} onChange={e => setCats(e.target.value)} placeholder={DEFAULT_MAIN_CATEGORIES.join('、')} />
          <button className="text-xs px-2 py-1 border border-border rounded-lg hover:bg-muted" onClick={() => { setMainCategories(cats.split(/[、,，\s]+/).filter(Boolean)); }}>保存</button>
          <button className="text-xs px-2 py-1 border border-border rounded-lg hover:bg-muted" onClick={() => { setCats(DEFAULT_MAIN_CATEGORIES.join('、')); setMainCategories(DEFAULT_MAIN_CATEGORIES); }}>恢复默认</button>
        </div>
      </div>
      {f.master === false && <div className="text-xs" style={{ color: '#b45309' }}>总开关已关闭：原有功能不受影响，新功能暂时隐藏。</div>}
    </Section>
  );
}

/** 信息连接与授权。compact=true（手机上的「隐私与设置」）：长篇说明收在「查看说明」里，开关的可点区域加大 */
export function ConnectorsSection({ compact = false }: { compact?: boolean } = {}) {
  const [list, setList] = useState(getChannels());
  const [saved, setSaved] = useState(false);
  const INTRO = '每个渠道都可以单独开关，设置只对本机生效。涉及个人账号的渠道默认关闭，需要你逐项打开；打开后也只收集本人主动选择或明确授权的内容。';
  const readList = (
    <>
      <div className="text-xs bg-muted/40 rounded-lg p-2"><b>明确不读取：</b><ul className="list-disc ml-4 mt-0.5">{NOT_READ.map(x => <li key={x}>{x}</li>)}</ul><div className="text-muted-foreground mt-1">每位成员都可以在「我的今日」查看 TBH 从外部收集了自己的哪些内容，并可以忽略或删除。</div></div>
      <div className="text-xs text-muted-foreground">其他数据（表格、ERP、设备记录等）可通过 Webhook 或自动化连接器接入，见本页的 Webhook 部分。</div>
    </>
  );
  return (
    <Section title="信息连接与授权" testId="connectors-section">
      <div className="text-xs text-muted-foreground">{compact ? '每个渠道可以单独开关，只对本机生效。' : INTRO}</div>
      {list.map((c, i) => (
        <div key={c.k} className="flex items-start gap-3 py-2 border-b border-border/60 last:border-0">
          <div className="flex-1 text-xs"><b>{c.k}</b> <span className={`${compact ? 'text-xs' : 'text-[10px]'} px-1.5 rounded`} style={{ background: c.personal ? '#fce7f3' : '#ede9fe', color: c.personal ? '#be185d' : '#6d28d9' }}>{c.personal ? '含个人账号' : '工作账号'}</span>
            <div className="text-muted-foreground mt-0.5">{c.scope}</div>{c.note && <div className="text-muted-foreground" style={{ color: '#b45309' }}>{c.note}</div>}</div>
          <Switch large={compact} on={c.on} disabled={c.locked} label={c.k} onChange={v => { const n = list.map((x, j) => j === i ? { ...x, on: v } : x); setList(n); saveChannels(n); setSaved(true); setTimeout(() => setSaved(false), 1500); }} />
        </div>
      ))}
      {compact ? (
        <details className="text-xs text-muted-foreground" data-testid="connectors-notes">
          <summary className="min-h-[44px] flex items-center cursor-pointer text-primary">查看说明：会读取什么、不会读取什么</summary>
          <div className="space-y-2 pb-1">{INTRO}{readList}</div>
        </details>
      ) : readList}
      {saved && <div className="text-xs" style={{ color: '#047857' }}>已保存</div>}
    </Section>
  );
}

/** 团队原则 */
export function PrinciplesSection({ bare = false }: { bare?: boolean } = {}) {
  // 「团队共同记忆上云」开关变化时重新渲染这句说明
  useAssistantFeatures();
  const [list, setList] = useState<Principle[]>(getPrinciples());
  const [saved, setSaved] = useState(false);
  // 「团队共同记忆上云」用云端内容覆盖本机之前，会在本机留下覆盖前的版本；这里可以把它们恢复回来
  const [restorable, setRestorable] = useState<TeamDataKind[]>(() => restorableKinds());
  const [restoredMsg, setRestoredMsg] = useState('');
  const KIND_NAMES: Record<TeamDataKind, string> = { principles: '团队原则', agents: '团队与模块 Agent', loop: '业务闭环' };
  return (
    <Section title="团队原则" testId="principles-section" bare={bare}>
      <div className="text-xs text-muted-foreground">所有 AI 助手自动遵守这些原则。任何个人微调都不能覆盖它们。管理员可以修改文字。</div>
      {list.map((p, i) => (
        <div key={p.id} className="flex items-center gap-2 text-xs">
          <input className="w-28 border border-border rounded-lg px-2 py-1" value={p.title} aria-label={`原则${i + 1}标题`} onChange={e => setList(l => l.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} />
          <input className="flex-1 border border-border rounded-lg px-2 py-1" value={p.desc} aria-label={`原则${i + 1}内容`} onChange={e => setList(l => l.map((x, j) => j === i ? { ...x, desc: e.target.value } : x))} />
        </div>
      ))}
      <div className="flex items-center gap-2"><button className="text-xs px-3 py-1.5 rounded-lg text-white" style={{ background: '#1e40af' }} onClick={() => { savePrinciples(list); setSaved(true); setTimeout(() => setSaved(false), 1500); }}>保存</button><span className="text-xs text-muted-foreground">{isFeatureOn('teamMemory') ? '保存在团队里：所有成员重新打开应用或重新登录后看到同一份；只有管理员可以修改。' : '目前保存在本机浏览器，只对本机的 Agent 生效；要让全团队看到同一份，请在「设置 › 新功能开关」里打开「团队共同记忆上云」。'}</span>{saved && <span className="text-xs" style={{ color: '#047857' }}>已保存</span>}</div>
      {/* 恢复之后入口会消失（已经没有可恢复的内容），但说明要留着 */}
      {isFeatureOn('teamMemory') && (restorable.length > 0 || restoredMsg) && (
        <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="team-data-restore">
          {restorable.length > 0 && <span className="text-muted-foreground">本机留有被云端内容覆盖之前的版本（{restorable.map(k => KIND_NAMES[k]).join('、')}）。</span>}
          {restorable.length > 0 && <button className="text-xs px-3 py-1.5 rounded-lg border border-border hover:bg-muted" data-testid="team-data-restore-button" onClick={() => {
            // 恢复的内容会保存到团队，所有成员重新打开应用后都会看到：先请管理员确认
            if (!window.confirm('将把本机留存的版本恢复到本机，并保存到团队。恢复后所有成员重新打开应用或重新登录时会看到这份内容。确定恢复吗？')) return;
            const done = restorable.filter(k => restoreLocalBackup(k));
            setRestorable(restorableKinds());
            setRestoredMsg(done.length ? `已恢复到上一个版本：${done.map(k => KIND_NAMES[k]).join('、')}。如果不是你要的版本，可以再点一次继续往前找。` : '没有可以恢复的内容。');
            if (done.includes('principles')) setList(getPrinciples());
          }}>恢复被云端覆盖的内容</button>}
          {restoredMsg && <span className="text-xs text-muted-foreground" data-testid="team-data-restore-result">{restoredMsg}</span>}
        </div>
      )}
    </Section>
  );
}

/**
 * 「外部信息连接与授权」区块：放在每位成员都能打开的「隐私与设置」里，
 * 这样普通成员也能自己决定是否允许相册、邮件等个人渠道。
 * 新增功能关闭时不显示，页面保持原样。
 */
export function ExternalAuthorizationSection({ compact = false }: { compact?: boolean } = {}) {
  const { master } = useAssistantFeatures();
  if (!master || !isFeatureOn('ext')) return null;
  return <div className="mb-6" data-testid="external-authorization"><ConnectorsSection compact={compact} /></div>;
}
