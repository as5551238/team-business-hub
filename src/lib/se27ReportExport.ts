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

/** 导出文件里允许保留的图形元素：图表库绘制折线、柱、扇形、文字和渐变用到的那些。
 * 键是小写的元素名（比对时不区分大小写），值是写出时用的标准写法（渐变等元素名里有大小写） */
const ALLOWED_TAGS = new Map<string, string>([
  ['svg', 'svg'], ['g', 'g'], ['path', 'path'], ['rect', 'rect'], ['circle', 'circle'], ['ellipse', 'ellipse'], ['line', 'line'], ['polyline', 'polyline'], ['polygon', 'polygon'],
  ['text', 'text'], ['tspan', 'tspan'], ['defs', 'defs'], ['lineargradient', 'linearGradient'], ['radialgradient', 'radialGradient'], ['stop', 'stop'], ['clippath', 'clipPath'], ['title', 'title'], ['desc', 'desc'],
]);
/** 允许保留的属性：只限于形状、位置、颜色、渐变、文字排版和无障碍说明。不在名单上的一律去掉，
 *  所以事件属性、样式、链接等都不可能进入文件 */
const ALLOWED_ATTRS = new Set([
  'id', 'viewBox', 'preserveAspectRatio', 'width', 'height', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'dx', 'dy', 'd', 'points',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'opacity', 'transform', 'transform-origin', 'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'clip-path', 'clip-rule',
  'font-size', 'font-weight', 'font-family', 'font-style', 'text-anchor', 'dominant-baseline', 'alignment-baseline', 'paint-order', 'vector-effect', 'shape-rendering', 'text-rendering',
  'role', 'aria-label', 'aria-labelledby', 'aria-hidden', 'tabindex',
  // 导出时给较宽的图表做的标记，导出文件据此让图表撑满卡片
  'data-size',
]);
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 把页面上的一张图整理成可以放进导出文件的图形内容。
 * 做法是「白名单」：解析后只保留名单上的元素和属性，其余全部丢弃，所以脚本、事件属性、样式、链接、
 * 内嵌网页等无论用什么写法都带不进来。不是以 <svg 开头、或者内容无法解析时返回空字符串（这张图不导出）。
 */
function safeSvg(svg: string): string {
  const trimmed = svg.trim();
  if (!/^<svg[\s>]/i.test(trimmed)) return '';
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return '';
  let root: Element | null;
  try {
    root = new DOMParser().parseFromString(trimmed, 'image/svg+xml').documentElement;
  } catch {
    return '';
  }
  if (!root || root.nodeName.toLowerCase() !== 'svg' || root.querySelector('parsererror')) return '';
  const copy = (source: Element): Element | null => {
    const lowerName = source.nodeName.toLowerCase();
    const name = ALLOWED_TAGS.get(lowerName);
    if (!name) return null;
    const target = document.createElementNS(SVG_NS, name);
    for (const attr of Array.from(source.attributes)) {
      const attrName = attr.name.toLowerCase() === 'viewbox' ? 'viewBox' : attr.name;
      if (ALLOWED_ATTRS.has(attrName)) target.setAttribute(attrName, attr.value);
    }
    for (const child of Array.from(source.childNodes)) {
      if (child.nodeType === 1) {
        const copied = copy(child as Element);
        if (copied) target.appendChild(copied);
      } else if (child.nodeType === 3 && (lowerName === 'text' || lowerName === 'tspan' || lowerName === 'title' || lowerName === 'desc')) {
        target.appendChild(document.createTextNode(child.textContent || ''));
      }
    }
    return target;
  };
  const cleaned = copy(root);
  return cleaned ? new XMLSerializer().serializeToString(cleaned) : '';
}

export function se27ReportFilename(today: string): string {
  return `TBH报告-${today}.html`;
}

export function buildSe27ReportHtml(input: { title: string; date: string; kpis: Se27Kpi[]; charts: Se27Chart[] }): string {
  const kpis = input.kpis.map(kpi => `<div class="kpi"><small>${escapeHtml(kpi.label)}</small><b>${escapeHtml(kpi.value)}</b>${kpi.sub ? `<span>${escapeHtml(kpi.sub)}</span>` : ''}</div>`).join('');
  // 整理后没有图形内容的（不是图形、或内容不安全）不生成这一块
  const charts = input.charts.filter(chart => safeSvg(chart.svg) !== '').map(chart => `<section class="card"><h2>${escapeHtml(chart.title)}</h2>${safeSvg(chart.svg)}${chart.notes && chart.notes.length ? `<p class="note">${chart.notes.map(note => `<span>${escapeHtml(note)}</span>`).join('')}</p>` : ''}</section>`).join('');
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
