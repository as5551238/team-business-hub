/**
 * 导出施耐德风汇报：把报告页上的指标和图表生成为一个独立的网页文件。
 *
 * - 配色和版式沿用施耐德2027：墨黑指标带、白底圆角卡片、亮绿点缀、圆体标题。
 * - 文件里只有导出那一刻页面上显示的数据（员工导出的是本人的数据），图表以矢量图形内嵌，
 *   不依赖任何外部文件，可以直接用浏览器打开，也可以打印或另存为 PDF。
 * - 这里的函数只负责拼出内容和触发下载，不读取界面；界面部分由报告页调用时传入。
 */

export interface Se27Kpi { label: string; value: string | number; sub?: string }
export interface Se27Chart { title: string; svg: string; /** 图表旁边用文字说明的内容（例如饼图的图例），显示在图表下方 */ notes?: string[] }

function escapeHtml(value: unknown): string {
  return String(value == null ? '' : value).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char] as string));
}

/**
 * 网页里只保留安全的矢量图形内容，避免把页面里的可执行内容带进文件：
 * - 只接受以 <svg 开头的内容；
 * - 去掉脚本、内嵌网页、外部对象等标签（连同内容）；
 * - 去掉所有以 on 开头的事件属性（属性值有没有引号都能识别）；
 * - 去掉所有 style 属性和指向脚本地址的链接。
 */
function safeSvg(svg: string): string {
  const trimmed = svg.trim();
  if (!/^<svg[\s>]/i.test(trimmed)) return '';
  return trimmed
    .replace(/<(script|foreignObject|iframe|object|embed|link|meta|style)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed|link|meta|style)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*'|\s*javascript:[^\s>]*)/gi, '');
}

export function se27ReportFilename(today: string): string {
  return `TBH报告-${today}.html`;
}

export function buildSe27ReportHtml(input: { title: string; date: string; kpis: Se27Kpi[]; charts: Se27Chart[] }): string {
  const kpis = input.kpis.map(kpi => `<div class="kpi"><small>${escapeHtml(kpi.label)}</small><b>${escapeHtml(kpi.value)}</b>${kpi.sub ? `<span>${escapeHtml(kpi.sub)}</span>` : ''}</div>`).join('');
  const charts = input.charts.map(chart => `<section class="card"><h2>${escapeHtml(chart.title)}</h2>${safeSvg(chart.svg)}${chart.notes && chart.notes.length ? `<p class="note">${chart.notes.map(note => `<span>${escapeHtml(note)}</span>`).join('')}</p>` : ''}</section>`).join('');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.title)}</title>
<style>
:root{--ink:#090b0c;--life:#3dcd58;--grey:#5c6466;--light:#9fa0a4;--bg:#f0f1f2;--line:#dadee0}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 "Arial Rounded MT for SE","Arial Rounded MT Bold","PingFang SC","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif}
.page{max-width:1100px;margin:0 auto;padding:32px 20px 48px}
header{background:var(--ink);color:#fff;border-radius:16px;padding:28px 32px;margin-bottom:20px}
header h1{margin:0 0 8px;font-size:28px;line-height:1.25;font-weight:700}
header p{margin:0;color:var(--light)}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:20px}
.kpi{background:var(--ink);color:#fff;border-radius:16px;padding:16px 20px}
.kpi small{display:block;color:var(--light);font-size:13px}
.kpi b{font-size:28px;line-height:1.25}
.kpi span{color:var(--life);font-weight:700;margin-left:6px;font-size:13px}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px 24px;margin-bottom:16px;break-inside:avoid}
.card h2{margin:0 0 12px;font-size:18px;font-weight:700}
.card svg{display:block;max-width:100%;height:auto;margin:0 auto}
.card svg[data-size="wide"]{width:100%}
.note{margin:12px 0 0;display:flex;flex-wrap:wrap;gap:6px 18px;color:var(--grey);font-size:14px}
footer{margin-top:28px;color:var(--grey);font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
footer i{display:inline-block;width:12px;height:12px;border-radius:3px;background:var(--life);margin-right:8px;vertical-align:-1px}
@media print{body{background:#fff}.page{padding:0;max-width:none}}
@media (max-width:760px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}header{padding:20px}}
</style>
</head>
<body>
<div class="page">
<header><h1>${escapeHtml(input.title)}</h1><p>导出日期 ${escapeHtml(input.date)} · 由团队业务中台生成</p></header>
<section class="kpis">${kpis}</section>
${charts}
<footer><span><i></i>施耐德2027 风格</span><span>团队业务中台</span></footer>
</div>
</body>
</html>
`;
}

/** 触发浏览器下载；浏览器不支持时返回 false */
export function downloadSe27Report(html: string, filename: string): boolean {
  try {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
