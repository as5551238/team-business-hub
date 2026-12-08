/**
 * 设置（优化布局）
 *
 * 页面里的几块内容对照演示的相应部分：
 * - 标题和说明：演示当前版本（TBH回归初衷总纲Demo.html）的 viewSettings
 * - 顶部的四个数字、「原有入口去哪了」（含「保留原入口」按钮）、「9 份方案怎么归位」、「以后防止再缝起来的规则」：
 *   演示第一版备份（.temp/TBH回归初衷总纲Demo-第一版备份.html）里的 viewMore
 * - 管理中心页签的归组：演示里 viewAdmin 优化布局的部分（6 组）
 * 「原有入口去哪了」的对照表列出应用里实际注册的管理中心页签（与 src/pages/Admin.tsx 里注册的页签一致）
 * 和它们在优化布局里的去向；「管理中心页签 → 分组」的数字按这份清单计算。
 */
import { useState } from 'react';
import { demoNav, readLegacyEntries, writeLegacyEntries, type DemoPage } from './DemoShared';

interface PlaceRow {
  /** 原来管理中心里的页签（应用里实际注册的名称） */
  tabs: string[];
  /** 优化布局里的去向 */
  place: string;
}

interface TabGroup {
  name: string;
  rows: PlaceRow[];
}

/** 管理中心的页签在优化布局里的归组（演示里的 6 组）。去向的说明沿用演示的原文 */
const TAB_GROUPS: TabGroup[] = [
  {
    name: '目标与指标',
    rows: [{ tabs: ['KPI'], place: '目标页的「指标」标签' }],
  },
  {
    name: '团队',
    rows: [
      { tabs: ['团队'], place: '工作台的「团队」标签（查看）；设置里的「成员与团队」（管理）' },
      { tabs: ['风险雷达'], place: '工作台的「风险智能」标签' },
      { tabs: ['日程', '实时协作', '团队负载'], place: '工作台的「团队」标签' },
      { tabs: ['复盘跟踪'], place: '工作台「团队」标签里的回顾' },
    ],
  },
  {
    name: '伙伴与自动化',
    rows: [
      { tabs: ['MCP工具', 'Agent审计', 'Agent市场', '自动化', '流程配置'], place: '「伙伴」里的设置' },
      { tabs: ['自主执行'], place: '「伙伴」' },
    ],
  },
  {
    name: '连接',
    rows: [{ tabs: ['集成'], place: '设置里的「连接与集成」' }],
  },
  {
    name: '系统',
    rows: [{ tabs: ['部署', '设置', '等保合规', '订阅计费', '隐私政策'], place: '设置' }],
  },
  {
    name: '工具与内容',
    rows: [
      { tabs: ['模板市场'], place: '项目中心新建项目的时候；知识库' },
      { tabs: ['工具箱'], place: '设置' },
    ],
  },
];

/** 现有布局里的入口：打开「保留原入口」后列出来，点击进入原来的页面 */
const LEGACY_ENTRIES: { label: string; page: DemoPage }[] = [
  { label: '工作台', page: 'dashboard' },
  { label: '目标', page: 'goals' },
  { label: '项目中心', page: 'projects' },
  { label: '任务中心', page: 'tasks' },
  { label: '知识库', page: 'knowledge' },
  { label: '报告', page: 'insight' },
  { label: '管理中心', page: 'admin' },
];

/** 9 份方案怎么归位（演示原文） */
const PLANS: [string, string][] = [
  ['伙伴化与神经中枢进化方案', '伙伴（多 Agent 协作、三档控制）+ 重点业务闭环'],
  ['原地进化方案', '我的今日（优先级、进步、成功的可视化）'],
  ['原地进化完整方案', '早期的合并版，由本总纲接替'],
  ['团队运营引擎方案', '对齐链 + 万物口（外部信息的进入与流出）'],
  ['人性化与愉悦体验方案', '我的今日（开场问候、成长与愉悦时刻）'],
  ['登录自主与界面分层方案', '界面分层（入门 / 标准 / 专业）、「我的」与「团队」'],
  ['手机端个人助手深度对标方案', '移动端形态 + 对标素材'],
  ['移动端体验对标报告', '移动导航（已上线）+ 对标素材'],
  ['移动端功能全量性对标报告', '管理中心适配（已上线）+ 对标素材'],
];

/** 以后防止再缝起来的规则（演示原文） */
const RULES = [
  '新想法先回答：它挂在主轴哪里、属于哪种条目？答不上来，就不做。',
  '一个能力只有一个入口。',
  '每新增一个入口，必须同时归并一个。',
  '默认界面只放「和我有关」的，其余收进「更多」。',
  '任何新模块都要能一键关闭，关闭后恢复现在的样子。',
];

export function DemoSettingsPage() {
  // 「保留原入口」记在本设备上，换页面或重新打开后仍然有效；再点一次就关闭
  const [legacy, setLegacy] = useState<boolean>(readLegacyEntries);
  const tabTotal = TAB_GROUPS.reduce(
    (sum, group) => sum + group.rows.reduce((count, row) => count + row.tabs.length, 0),
    0,
  );

  function toggleLegacy() {
    const next = !legacy;
    setLegacy(next);
    writeLegacyEntries(next);
  }

  return (
    <>
      <h1>设置</h1>
      <p className="sub">优化布局里不再有「更多」。管理中心的页签并入了各自相关的模块，只有系统级的内容留在这里。</p>

      <div className="big">
        <div><div className="n">7 → 5</div><div className="l">一级入口（另设一个「更多」）</div></div>
        <div><div className="n">{tabTotal} → {TAB_GROUPS.length}</div><div className="l">管理中心页签 → 分组</div></div>
        <div><div className="n">7 → 1</div><div className="l">AI 与自动化入口</div></div>
        <div><div className="n">9 → 1</div><div className="l">方案文档</div></div>
      </div>

      <div className="card">
        <div className="card-h">
          <h2>原有入口去哪了</h2>
          <button className={legacy ? 'btn sm pri' : 'btn sm'} aria-pressed={legacy} onClick={toggleLegacy}>
            {legacy ? '已保留原入口（点击关闭）' : '保留原入口（可逆）'}
          </button>
        </div>
        <div className="why" style={{ marginBottom: 10 }}>入口从分散变集中。数据、页面文件都不动；打开「保留原入口」，原来的入口照常可用。</div>
        {legacy && (
          <div style={{ marginBottom: 10 }}>
            <div className="legacy">下面是原有入口。开关关闭后恢复现在的界面；数据一直没动。</div>
            <div className="chips16" style={{ marginTop: 8 }}>
              {LEGACY_ENTRIES.map(entry => (
                <button className="btn sm" key={entry.page} onClick={() => demoNav(entry.page)}>{entry.label}</button>
              ))}
            </div>
          </div>
        )}
        <table>
          <tbody>
            <tr><th>归到</th><th>原来的页签（已注册的 {tabTotal} 个）</th><th>说明</th></tr>
            {TAB_GROUPS.map(group => (
              <tr key={group.name}>
                <td><b>{group.name}</b></td>
                <td>
                  {group.rows.flatMap(row => row.tabs).map(tab => (
                    <span className="tag t-doc" style={{ margin: '1px 2px' }} key={tab}>{tab}</span>
                  ))}
                </td>
                <td className="why">
                  {group.rows.map(row => (
                    <div key={row.place}>
                      {group.rows.length > 1 ? `${row.tabs.join('、')}：` : ''}{row.place}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="card-h">
          <h2>9 份方案怎么归位</h2>
          <span className="hint">不是再写第 10 份，而是合成一份总纲</span>
        </div>
        <table>
          <tbody>
            <tr><th>已有方案</th><th>在总纲里的位置</th></tr>
            {PLANS.map(plan => <tr key={plan[0]}><td>{plan[0]}</td><td className="why">{plan[1]}</td></tr>)}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="card-h"><h2>以后防止再缝起来的规则</h2></div>
        {RULES.map(rule => <div className="risk" key={rule}>{rule}</div>)}
      </div>

      <div className="card">
        <div className="card-h"><h2>其他入口</h2></div>
        <div className="chips16">
          <button className="btn" onClick={() => demoNav('biz')}>整体业务</button>
          <button className="btn" onClick={() => demoNav('agents')}>Agent 协作</button>
        </div>
      </div>
    </>
  );
}
