/**
 * 设置（新布局（试用））
 *
 * 对照演示（TBH回归初衷总纲Demo.html）的 viewSettings：标题和说明、「系统设置」卡片、
 * 「原来管理中心的 16 个页签，现在在哪里」对照表。结构、类名和文字都沿用演示原文，没有交互。
 * 外壳组件在新布局（试用）下直接渲染本页，不需要传任何属性。
 */
import { NAV_LAYOUT_LABELS } from '@/lib/navLayout';

/** 「系统设置」卡片里的七项（演示原文） */
const SYSTEM_SETTINGS = ['设置', '成员与团队', '部署', '计费', '等保合规', '连接与集成', '工具箱'];

/** 原来管理中心的页签在新布局（试用）里的位置（演示里的 PLACE，原文） */
const PLACE: [string, string][] = [
  ['KPI', '目标页的「指标」标签'],
  ['团队', '工作台的「团队」标签（查看）；设置里的「成员与团队」（管理）'],
  ['风险雷达', '工作台的「风险智能」标签'],
  ['日程', '工作台的「团队」标签'],
  ['实时协作', '工作台的「团队」标签'],
  ['MCP&Agent、Agent 审计、Agent 市场、自动化、流程配置', '「伙伴」里的设置'],
  ['集成', '设置里的「连接与集成」'],
  ['部署、设置、等保合规', '设置'],
  ['模板市场', '项目中心新建项目的时候；知识库'],
  ['工具箱', '设置'],
];

export function DemoSettingsPage() {
  return (
    <>
      <h1>设置</h1>
      <p className="sub">{NAV_LAYOUT_LABELS.optimized}里不再有「更多」。管理中心的页签并入了各自相关的模块，只有系统级的内容留在这里。</p>
      <div className="card">
        <div className="card-h">
          <h2>系统设置</h2>
          <span className="hint">仅管理员可见</span>
        </div>
        <div className="chips16">
          {SYSTEM_SETTINGS.map(name => <span className="tag t-doc" key={name}>{name}</span>)}
        </div>
      </div>
      <div className="card">
        <div className="card-h">
          <h2>原来管理中心的 16 个页签，现在在哪里</h2>
        </div>
        <table>
          <tbody>
            <tr><th style={{ width: '46%' }}>原来的页签</th><th>现在的位置</th></tr>
            {PLACE.map(row => <tr key={row[0]}><td>{row[0]}</td><td className="why">{row[1]}</td></tr>)}
          </tbody>
        </table>
      </div>
    </>
  );
}
