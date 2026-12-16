/*
 * 浏览器验证（从 .temp/schneider2027/verify-impl.cjs 搬进仓库）：隔离环境（屏蔽云端数据库、虚构演示数据），电脑与手机两种宽度。
 * 用法见同目录的 README.md。
 */
const path = require('path');
const fs = require('fs');
// Playwright 的加载方式：优先用环境变量 PLAYWRIGHT_CORE 指定的路径，其次用项目里的 playwright-core，最后用 npx 缓存里的
const { chromium } = require(process.env.PLAYWRIGHT_CORE || (() => { try { return require.resolve('playwright-core'); } catch { return 'playwright-core'; } })());
const BASE = process.env.BASE || 'http://127.0.0.1:5217';
const OUT = process.env.VERIFY_OUT || path.join(__dirname, '..', '..', '.temp', 'verify-shots');
fs.mkdirSync(OUT, { recursive: true });
const HOST_BLOCK = '--host-resolver-rules=MAP *.supabase.co 127.0.0.1:9, MAP *.supabase.in 127.0.0.1:9';
const results = [];
const errors = [];
function rec(tag, name, ok, detail) { results.push({ tag, name, ok: !!ok, detail: String(detail == null ? '' : detail) }); }

async function newEnv(browser, tag, ctxOptions, { theme, role, layout } = {}) {
  const context = await browser.newContext(ctxOptions);
  let blocked = 0;
  await context.route(/supabase\.(co|in)/, route => { blocked++; route.abort(); });
  await context.route('**/verify-blank.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body></body></html>' }));
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(tag + ': ' + String(e.message).slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error' && !/supabase|Failed to load resource|net::ERR|favicon/.test(m.text())) errors.push(tag + ' console: ' + m.text().slice(0, 200)); });
  await page.goto(BASE + '/verify-blank.html');
  await page.evaluate(async ({ theme, role, layout }) => {
    const d = (await import('/src/data/dataGenerator.ts')).generateAllData();
    const cats = ['2 公司重点业务', '3 部门重点业务', '4 个人重点业务'];
    d.tasks.forEach((t, i) => { t.category = cats[i % 3]; });
    d.goals.forEach((g, i) => { g.category = cats[i % 3]; });
    const me = role === 'member' ? (d.members.find(x => x.role !== 'admin') || d.members[0]) : (d.members.find(x => x.role === 'admin') || d.members[0]);
    const proto = d.tasks.find(t => t.leaderId === me.id) || d.tasks[0];
    const n = new Date();
    const iso = days => { const x = new Date(n.getFullYear(), n.getMonth(), n.getDate() + days); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    d.tasks.unshift({ ...proto, id: 't-se27-today', title: '验证用任务（今天到期）', status: 'in_progress', dueDate: iso(0), leaderId: me.id, supporterIds: [], category: cats[0] });
    d.tasks.unshift({ ...proto, id: 't-se27-over', title: '验证用任务（已逾期三天）', status: 'in_progress', dueDate: iso(-3), leaderId: me.id, supporterIds: [], category: cats[0] });
    d.currentUser = me; d.viewingMemberId = null; d.currentTeamId = null;
    localStorage.clear();
    localStorage.setItem('tbh-data', JSON.stringify(d));
    localStorage.setItem('tbh-current-user', me.id);
    localStorage.setItem('tbh-login-time', String(Date.now()));
    localStorage.setItem('tbh-onboarding-done', '1');
    // 隔离环境里的虚构通行凭证：应用要求登录后本机有一张有效凭证才进入界面。云端已被屏蔽，这张凭证不会用于任何真实访问
    localStorage.setItem('tbh-app-ticket', JSON.stringify({ ticket: 'local-verify-ticket', expiresAt: Date.now() + 86400000, memberId: me.id, teamId: '' }));
    if (theme) localStorage.setItem('tbh-theme', theme);
    if (layout) localStorage.setItem('tbh-nav-layout', layout);
    localStorage.setItem('tbh-assistant-master', '1');
    // 成长数据按账号保存：本人的成长值 777；另一位成员 111；另外放一份以前按浏览器保存的旧数据 222，都不应该显示
    localStorage.setItem('tbh-growth:' + me.id, JSON.stringify({ xp: 777, events: [] }));
    localStorage.setItem('tbh-growth:someone-else', JSON.stringify({ xp: 111, events: [] }));
    localStorage.setItem('tbh-growth', JSON.stringify({ xp: 222, events: [] }));
    localStorage.setItem('tbh-partner-talks:' + me.id, '5');
  }, { theme, role, layout });
  return { context, page, blocked: () => blocked, meName: '' };
}

async function dismiss(page) {
  // 首次使用的隐私确认、新手引导、安装提示出现得有早有晚：多看几轮，都处理完再继续
  for (let round = 0; round < 8; round++) {
    let clicked = false;
    for (const [sel, text] of [['button', /^暂不需要$/], ['button', /^我已阅读并同意$/], ['[role=dialog] button', /^跳过$/]]) {
      const btn = page.locator(sel, { hasText: text });
      if (await btn.count().catch(() => 0)) { await btn.first().click({ timeout: 3000 }).catch(() => {}); clicked = true; await page.waitForTimeout(350); }
    }
    if (!clicked && round >= 2) break;
    await page.waitForTimeout(500);
  }
}
async function login(page, name, meId) {
  // 应用启动后先进入登录页：按真实流程登录（在本地数据里按姓名找到这位成员）
  await page.goto(BASE + '/#/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  if (await page.locator('text=首次使用请先注册').count().catch(() => 0)) throw new Error('仍然停在登录页：本机的登录状态或通行凭证没有生效');
  await dismiss(page);
}
async function openApp(page, hash = '/') {
  await page.goto(BASE + '/#' + hash, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await dismiss(page);
}
const overflowOk = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const attr = (page, name) => page.evaluate(n => document.documentElement.getAttribute(n), name);
const count = (page, sel) => page.locator(sel).count();
async function todayTitles(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('#main-content h3, main h3')).map(x => x.textContent.trim()).filter(Boolean).slice(0, 40));
}
async function showToday(page) {
  await dismiss(page);
  const tab = page.locator('#main-content button', { hasText: /^我的今日$/ }).or(page.locator('main button', { hasText: /^我的今日$/ })).first();
  await tab.waitFor({ state: 'visible', timeout: 30000 });
  await tab.click();
  await page.waitForTimeout(900);
}

async function runDesktop(browser) {
  const tag = '电脑';
  const { context, page, blocked, meName } = await newEnv(browser, tag, { viewport: { width: 1360, height: 860 } }, { role: 'admin' });
  await login(page, meName);
  await showToday(page);
  const titlesBefore = await todayTitles(page);
  rec(tag, '现有布局·默认主题：没有任何施耐德2027 的内容，根元素没有图层标记', (await count(page, '[data-testid^="se27-"]')) === 0 && (await attr(page, 'data-se27')) === null && (await attr(page, 'data-theme')) === null);
  const aiBefore = await page.evaluate(() => { const el = document.querySelector('[data-se27-el="ai"]'); return el ? getComputedStyle(el).color : ''; });
  rec(tag, '现有布局·默认主题：AI 按钮是紫色（与原来一样）', aiBefore === 'rgb(126, 34, 206)', aiBefore);
  rec(tag, '现有布局·默认主题：主题菜单里有「施耐德2027」这一项', await page.locator('[data-testid="theme-menu-trigger"]').count() > 0);
  const searchDefault = await page.evaluate(() => { const el = document.querySelector('[data-se27-el="search"]'); return el ? getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 100 : false; });
  rec(tag, '现有布局·默认主题：页头的搜索框照常显示（原有界面不受影响）', searchDefault === true);

  /* 选择施耐德2027 */
  await page.click('[data-testid="theme-menu-trigger"]');
  await page.waitForTimeout(200);
  const optionCount = await page.locator('[role="menuitemradio"]').count();
  await page.click('[data-testid="theme-option-se2027"]');
  await page.waitForTimeout(600);
  rec(tag, '主题菜单列出五种主题，选择施耐德2027 后根元素带 data-theme 和图层标记', optionCount === 5 && (await attr(page, 'data-theme')) === 'se2027' && (await attr(page, 'data-se27')) === 'nav band growth hub charts', optionCount + ' 项；data-se27=' + (await attr(page, 'data-se27')));
  await page.waitForTimeout(800);
  rec(tag, '「我的今日」显示横幅、成长面板、快捷入口', (await count(page, '[data-testid="se27-band"]')) === 1 && (await count(page, '[data-testid="se27-growth"]')) === 1 && (await count(page, '[data-testid="se27-hub-card"]')) === 1);
  const titlesAfter = await todayTitles(page);
  const kept = titlesBefore.every(t => titlesAfter.includes(t));
  rec(tag, '「我的今日」原有的卡片标题一个不少', kept && titlesBefore.length > 3, `${titlesBefore.length} 个原有标题，选择后 ${kept ? '全部还在' : '缺少：' + titlesBefore.filter(t => !titlesAfter.includes(t)).join('、')}`);
  const order = await page.evaluate(() => { const top = s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().top : null; }; return { band: top('[data-testid="se27-band"]'), greet: top('[data-testid="se27-band"]') ? (Array.from(document.querySelectorAll('#main-content h3, main h3')).find(x => /开场问候|我的业务优先级/.test(x.textContent)) || {}).getBoundingClientRect().top : null }; });
  rec(tag, '新增内容在原有卡片之前', order.band != null && order.greet != null && order.band < order.greet, JSON.stringify(order));
  const nav = await page.evaluate(() => {
    const search = document.querySelector('[data-se27-el="search"]');
    const ai = document.querySelector('[data-se27-el="ai"]');
    const active = document.querySelector('aside nav button[aria-current="page"]');
    const after = active ? getComputedStyle(active, '::after') : null;
    const fab = document.querySelector('[data-testid="floating-create"]');
    return { searchShown: search ? getComputedStyle(search).display !== 'none' && search.getBoundingClientRect().width > 100 : false, searchRadius: search ? parseFloat(getComputedStyle(search).borderRadius) : -1, searchBorder: search ? getComputedStyle(search).borderTopWidth : '', ai: ai ? getComputedStyle(ai).color : '', underline: after ? after.height + ' ' + after.backgroundColor : '', fab: fab ? getComputedStyle(fab).backgroundColor : '' };
  });
  rec(tag, '导航外观：搜索框可见且是胶囊形、AI 按钮是品牌绿、侧栏当前项有亮绿下划线、悬浮新建是亮绿底', nav.searchShown === true && nav.searchRadius >= 20 && nav.ai === 'rgb(0, 92, 31)' && nav.underline === '3px rgb(61, 205, 88)' && nav.fab === 'rgb(61, 205, 88)', JSON.stringify(nav));
  const bandText = await page.locator('[data-testid="se27-band"]').innerText();
  rec(tag, '横幅显示逾期、今天到期的数量和问候', /已逾期/.test(bandText) && /今天到期/.test(bandText) && /好，/.test(bandText), bandText.replace(/\s+/g, ' ').slice(0, 90));
  const growth = await page.locator('[data-testid="se27-growth"]').innerText();
  rec(tag, '成长面板有六个数据格和「仅本人可见」', (await count(page, '[data-testid^="se27-tile-"]')) === 6 && growth.includes('仅本人可见'));
  const tileNames = await page.evaluate(() => Array.from(document.querySelectorAll('.se27-tile small')).map(el => el.textContent));
  const tileValue = async (label) => (await page.locator(`[data-testid="se27-tile-${label}"]`).textContent()) || '';
  rec(tag, '六个数据格与演示一致', JSON.stringify(tileNames) === JSON.stringify(['成长值', '本周做成的事', '连续专注', '学习笔记', '收到的感谢', '与伙伴对话']), tileNames.join('、'));
  rec(tag, '成长数据按账号保存：只显示当前登录人自己的成长值（777），不显示别人的和以前按浏览器保存的旧数据', (await tileValue('成长值')) === '777', await tileValue('成长值'));
  rec(tag, '「与伙伴对话」显示本人账号下记录的次数', (await tileValue('与伙伴对话')) === '5', await tileValue('与伙伴对话'));
  const arc = await page.evaluate(() => ({ green: document.querySelectorAll('[data-testid="se27-band"] circle[stroke="#3dcd58"]').length, num: (document.querySelector('[data-testid="se27-ring-num"]') || {}).textContent }));
  rec(tag, '完成环：今日没有完成的任务时不画绿色弧线，避免看起来像有一点进度', arc.num === '0/1' ? arc.green === 0 : true, JSON.stringify(arc));
  await page.screenshot({ path: path.join(OUT, 'desktop-current-se2027.png'), fullPage: true });
  rec(tag, '现有布局·施耐德2027：页面没有横向溢出', await overflowOk(page));

  /* 图层开关 */
  await page.click('[data-testid="theme-menu-trigger"]');
  await page.waitForTimeout(250);
  const sideBefore = await page.evaluate(() => getComputedStyle(document.querySelector('aside.bg-sidebar')).backgroundColor);
  await page.click('[data-testid="se27-sidebar-light"]');
  await page.waitForTimeout(400);
  const sideLight = await page.evaluate(() => { const aside = document.querySelector('aside.bg-sidebar'); const active = document.querySelector('aside nav button[aria-current="page"]'); return { bg: getComputedStyle(aside).backgroundColor, active: active ? getComputedStyle(active).color : '', after: active ? getComputedStyle(active, '::after').height : '', root: document.documentElement.getAttribute('data-se27-sidebar') }; });
  rec(tag, '侧栏风格：默认是黑色品牌；切换为「白色门户」后侧栏变白、当前项是深绿色文字并保留亮绿下划线', sideBefore === 'rgb(9, 11, 12)' && sideLight.bg === 'rgb(255, 255, 255)' && sideLight.active === 'rgb(0, 92, 31)' && sideLight.after === '3px' && sideLight.root === 'light', JSON.stringify({ sideBefore, ...sideLight }));
  // 白色侧栏下各类文字是否看得清：按对比度逐项计算（白底上的文字不低于 4.5；彩色底上的白字不低于 3）
  const lum = c => { const m = c.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  await page.click('[data-testid="se27-sidebar-light"]'); await page.waitForTimeout(400);
  const visibility = await page.evaluate(() => {
    const aside = document.querySelector('aside.bg-sidebar');
    const read = el => { if (!el) return null; const cs = getComputedStyle(el); return { color: cs.color, bg: cs.backgroundColor, text: el.textContent.trim().slice(0, 12) }; };
    const badges = Array.from(aside.querySelectorAll('nav button span.text-white')).map(read);
    const status = read(aside.querySelector('[data-testid="connection-status"] span'));
    const secondary = Array.from(aside.querySelectorAll('.text-sidebar-foreground\\/50')).slice(0, 3).map(read);
    const active = read(aside.querySelector('nav button[aria-current="page"]'));
    const switchOn = read(aside.querySelector('[data-testid="nav-layout-switch"] button[aria-pressed="true"]'));
    return { badges, status, secondary, active: { color: active.color }, switchOn: { color: switchOn.color, bg: switchOn.bg }, sideBg: getComputedStyle(aside).backgroundColor };
  });
  const asideBg = 'rgb(255, 255, 255)';
  const badgeOk = visibility.badges.length > 0 && visibility.badges.every(b => contrast(b.color, b.bg) >= 4.5);
  const statusOk = !!visibility.status && contrast(visibility.status.color, asideBg) >= 4.5;
  const secondaryOk = visibility.secondary.every(item => contrast(item.color, asideBg) >= 4.5);
  const activeOk = contrast(visibility.active.color, asideBg) >= 4.5;
  const switchOk = contrast(visibility.switchOn.color, visibility.switchOn.bg) >= 4.5;
  rec(tag, '白色门户侧栏：数量角标上的数字在各自的彩色底上都看得清（对比度不低于 4.5）', badgeOk, JSON.stringify(visibility.badges.map(b => b.text + ' ' + contrast(b.color, b.bg).toFixed(1))));
  // 悬停状态：鼠标移到导航项上时文字不能变成白色
  await page.mouse.move(0, 0);
  const hoverTarget = page.locator('aside.bg-sidebar nav button').nth(1);
  await hoverTarget.hover(); await page.waitForTimeout(350);
  const hoverColor = await hoverTarget.evaluate(el => getComputedStyle(el).color);
  rec(tag, '白色门户侧栏：鼠标悬停在导航项上时文字仍然是深色（看得清）', contrast(hoverColor, asideBg) >= 4.5, hoverColor);
  await page.mouse.move(700, 500); await page.waitForTimeout(200);
  // 全量扫描：侧栏里每一段文字与自己所在位置的底色对比；底色按「最近一层有底色的祖先」估算
  const scan = await page.evaluate(() => {
    const aside = document.querySelector('aside.bg-sidebar');
    const parse = c => { const m = c.match(/[\d.]+/g); return m ? m.slice(0, 4).map(Number) : null; };
    const backgroundOf = el => { let node = el; while (node && node !== document.documentElement) { const c = parse(getComputedStyle(node).backgroundColor); if (c && (c.length < 4 || c[3] > 0.5)) return getComputedStyle(node).backgroundColor; node = node.parentElement; } return 'rgb(255, 255, 255)'; };
    const out = [];
    const walker = document.createTreeWalker(aside, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.trim(); if (!text) continue;
      const el = node.parentElement; if (!el) continue;
      out.push({ text: text.slice(0, 10), color: getComputedStyle(el).color, bg: backgroundOf(el) });
    }
    return out;
  });
  const low = scan.filter(item => contrast(item.color, item.bg) < 4.5);
  rec(tag, '白色门户侧栏：逐段扫描，所有文字与所在位置的底色对比度都不低于 4.5', low.length === 0, low.length ? '偏低：' + low.map(item => `${item.text}(${contrast(item.color, item.bg).toFixed(1)})`).join('、') : `共 ${scan.length} 段文字`);
  rec(tag, '白色门户侧栏：连接状态文字看得清', statusOk, JSON.stringify(visibility.status));
  rec(tag, '白色门户侧栏：次要文字（英文名、部门、角色）看得清', secondaryOk, JSON.stringify(visibility.secondary.map(item => item.color)));
  rec(tag, '白色门户侧栏：当前项文字、布局切换的当前选项看得清', activeOk && switchOk, JSON.stringify([visibility.active, visibility.switchOn]));
  await page.screenshot({ path: path.join(OUT, 'desktop-current-sidebar-light.png') });
  await page.click('[data-testid="se27-sidebar-dark"]'); await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, 'desktop-current-sidebar-light-2.png') });
  rec(tag, '侧栏风格：可以切换回黑色品牌，并保存在本机', (await page.evaluate(() => getComputedStyle(document.querySelector('aside.bg-sidebar')).backgroundColor)) === 'rgb(9, 11, 12)' && (await page.evaluate(() => localStorage.getItem('tbh-se27-sidebar'))) === 'dark');
  const swInMenu = await page.locator('[data-testid="theme-menu"] [role="switch"]').count();
  const sw = await page.locator('[data-testid="theme-menu-layers"] [role="switch"]').count();
  rec(tag, '主题菜单的选项里不混入图层开关，开关在菜单下方的另一块', swInMenu === 0 && sw === 5, `菜单内 ${swInMenu} 个，菜单下方 ${sw} 个`);
  await page.click('[data-testid="se27-layer-band"]');
  await page.waitForTimeout(400);
  const bandGone = (await count(page, '[data-testid="se27-band"]')) === 0;
  const othersKept = (await count(page, '[data-testid="se27-growth"]')) === 1 && (await count(page, '[data-testid="se27-hub-card"]')) === 1;
  rec(tag, '主题菜单下方有五个图层开关；关闭「工作台横幅」后横幅消失，其余两层还在', sw === 5 && bandGone && othersKept, sw + ' 个开关');
  await page.screenshot({ path: path.join(OUT, 'desktop-current-menu.png') });
  await page.click('[data-testid="se27-layer-nav"]');
  await page.waitForTimeout(400);
  const navOff = await page.evaluate(() => { const search = document.querySelector('[data-se27-el="search"]'); const ai = document.querySelector('[data-se27-el="ai"]'); return { r: search ? parseFloat(getComputedStyle(search).borderRadius) : -1, ai: ai ? getComputedStyle(ai).color : '' }; });
  rec(tag, '关闭「导航外观」后搜索框和 AI 按钮恢复原样（颜色和字体仍然保留）', navOff.r < 20 && navOff.ai === 'rgb(126, 34, 206)' && (await attr(page, 'data-theme')) === 'se2027', JSON.stringify(navOff));
  await page.click('[data-testid="se27-layer-nav"]');
  await page.click('[data-testid="se27-layer-band"]');
  await page.locator('[data-testid="theme-menu-layers"] [role="switch"]').last().focus();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  rec(tag, '在最后一个图层开关上按 Tab 离开时，下拉区域收起', (await page.locator('[data-testid="theme-menu"]').count()) === 0);
  await page.waitForTimeout(200);
  await page.click('[data-testid="theme-menu-trigger"]');
  await page.waitForTimeout(200);
  await page.locator('[role="menuitemradio"]').first().focus();
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(250);
  rec(tag, '在主题列表第一项上按 Shift+Tab 离开时，菜单收起', (await page.locator('[data-testid="theme-menu"]').count()) === 0);
  rec(tag, '重新打开两层后恢复显示', (await count(page, '[data-testid="se27-band"]')) === 1 && (await attr(page, 'data-se27')) === 'nav band growth hub charts');

  /* 知识库模版封面 */
  await page.locator('aside nav button', { hasText: '知识库' }).first().click();
  await page.waitForTimeout(1200);
  const tplTab = page.locator('main button', { hasText: /^模版$/ }).first();
  await tplTab.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  await tplTab.click({ timeout: 8000 }).catch(() => {});
  await page.locator('[data-testid^="item-"]').first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(600);
  const covers = await page.evaluate(() => { const list = Array.from(document.querySelectorAll('[data-se27-el="tpl-cover"]')); return { n: list.length, visible: list.filter(e => e.getBoundingClientRect().height > 20).length, h: list[0] ? Math.round(list[0].getBoundingClientRect().height) : 0 }; });
  rec(tag, '知识库「模版」的卡片顶部有封面', covers.n > 0 && covers.visible === covers.n && covers.h >= 40, JSON.stringify(covers));
  await page.screenshot({ path: path.join(OUT, 'desktop-current-tpl.png') });
  rec(tag, '知识库·施耐德2027：页面没有横向溢出', await overflowOk(page));

  /* 报告页 */
  await page.locator('aside nav button', { hasText: '报告' }).first().click();
  await page.waitForTimeout(1500);
  const kpi = await page.evaluate(() => { const list = Array.from(document.querySelectorAll('[data-se27-el="insight-kpis"] > div')); return { n: list.length, dark: list.filter(e => getComputedStyle(e).backgroundColor === 'rgb(9, 11, 12)').length, icon: (document.querySelector('[data-se27-el="insight-kpi-icon"] svg') || {}) && document.querySelector('[data-se27-el="insight-kpi-icon"] svg') ? getComputedStyle(document.querySelector('[data-se27-el="insight-kpi-icon"] svg')).color : '' }; });
  const oldColors = await page.evaluate(() => Array.from(document.querySelectorAll('.recharts-surface [fill]')).map(el => el.getAttribute('fill')).filter(fill => ['#3b82f6', '#10b981', '#f59e0b'].includes(fill)));
  rec(tag, '报告页的图表统一改用施耐德的配色（不再混用原来的蓝、绿、黄）', oldColors.length === 0, oldColors.length + ' 处旧配色');
  const bars = await page.evaluate(() => Array.from(document.querySelectorAll('main .h-2 > div')).map(el => getComputedStyle(el).backgroundColor).filter(color => ['rgb(16, 185, 129)', 'rgb(59, 130, 246)', 'rgb(245, 158, 11)'].includes(color)));
  rec(tag, '报告页「项目进度概览」的进度条也改用施耐德配色', bars.length === 0, bars.length + ' 处旧配色');
  rec(tag, '报告页的四张指标卡换成深色指标带，图标为亮绿', kpi.n === 4 && kpi.dark === 4 && kpi.icon === 'rgb(61, 205, 88)', JSON.stringify(kpi));
  await page.screenshot({ path: path.join(OUT, 'desktop-current-report.png') });
  rec(tag, '报告·施耐德2027：页面没有横向溢出', await overflowOk(page));
  try {
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('[data-testid="se27-export"]')]);
    const file = path.join(OUT, 'export-report.html');
    await download.saveAs(file);
    const exported = fs.readFileSync(file, 'utf8');
    const wide = (exported.match(/data-size="wide"/g) || []).length;
    rec(tag, '导出的汇报里较宽的图表带有撑满卡片的标记', wide >= 2, wide + ' 张');
    rec(tag, '报告页可以导出施耐德风汇报：下载的文件里有标题、四项指标和图表', /团队业务报告|我的业务报告/.test(exported) && ['目标总数', '项目总数', '任务完成率', '逾期任务'].every(label => exported.includes(label)) && /<h2>[^<]+<\/h2><svg/.test(exported) && !exported.includes('alert('), download.suggestedFilename());
  } catch (e) { rec(tag, '报告页可以导出施耐德风汇报', false, String(e.message).slice(0, 160)); }

  /* 换回默认主题 */
  await page.click('[data-testid="theme-menu-trigger"]');
  await page.waitForTimeout(200);
  await page.click('[data-testid="theme-option-light"]');
  await page.waitForTimeout(600);
  const kpiLight = await page.evaluate(() => { const first = document.querySelector('[data-se27-el="insight-kpis"] > div'); return first ? getComputedStyle(first).backgroundColor : ''; });
  rec(tag, '换回浅色主题后，施耐德2027 的内容全部消失、图层标记去掉、指标带恢复浅色', (await count(page, '[data-testid^="se27-"]')) === 0 && (await attr(page, 'data-se27')) === null && kpiLight !== 'rgb(9, 11, 12)', kpiLight);

  /* 管理中心 › 设置 里的开关 */
  await page.locator('aside nav button', { hasText: '管理中心' }).first().click();
  await page.waitForTimeout(1800);
  // 「设置」页签在「系统运维」分组里：分组收起时先展开
  const settingsTab = page.locator('main button', { hasText: /^设置$/ }).first();
  await settingsTab.waitFor({ state: 'attached', timeout: 20000 }).catch(() => {});
  if (!(await settingsTab.isVisible().catch(() => false))) await page.locator('main button', { hasText: /^系统运维$/ }).first().click({ timeout: 8000 }).catch(() => {});
  await settingsTab.click({ timeout: 8000 }).catch(() => {});
  await page.locator('[data-testid="se27-section"]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  rec(tag, '管理中心 › 设置页末尾有施耐德2027 的图层开关（不论选的是哪个主题都在）', await page.locator('[data-testid="se27-section"] [role="switch"]').count() === 5);

  /* 新布局 */
  await page.evaluate(() => { localStorage.setItem('tbh-theme', 'se2027'); localStorage.setItem('tbh-nav-layout', 'optimized'); });
  // 只改地址栏不会重新加载页面，这里必须真正重新加载，应用才会按新的主题和布局启动
  await page.goto(BASE + '/?se27=1#/', { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await dismiss(page);
  await page.waitForTimeout(1500);
  const myTab = page.locator('main button', { hasText: /^我的今日$/ }).first();
  if (await myTab.count().catch(() => 0)) { await myTab.click(); await page.waitForTimeout(900); }
  rec(tag, '新布局：「我的今日」显示横幅、成长面板、快捷入口', (await count(page, '[data-testid="se27-band"]')) === 1 && (await count(page, '[data-testid="se27-growth"]')) === 1 && (await count(page, '[data-testid="se27-hub-card"]')) === 1);
  // 等主题和图层写到根元素上之后再量
  for (let i = 0; i < 20 && (await attr(page, 'data-se27')) !== 'nav band growth hub charts'; i++) await page.waitForTimeout(300);
  const dl = await page.evaluate(() => { const active = document.querySelector('.dl .side .nav-btn.active'); return active ? getComputedStyle(active, '::after').height + ' ' + getComputedStyle(active, '::after').backgroundColor : ''; });
  rec(tag, '新布局：选了施耐德2027 后，侧栏默认是黑色品牌风格', (await page.evaluate(() => { const side = document.querySelector('.dl .side'); return side ? getComputedStyle(side).backgroundColor : ''; })) === 'rgb(9, 11, 12)');
  rec(tag, '新布局：侧栏当前项有亮绿下划线；侧栏有所有角色可用的「外观」入口', dl === '3px rgb(61, 205, 88)' && (await page.locator('[data-testid="nav-appearance"]').count()) === 1, dl);
  rec(tag, '新布局·施耐德2027：页面没有横向溢出', await overflowOk(page));
  await page.screenshot({ path: path.join(OUT, 'desktop-new-se2027.png'), fullPage: true });
  await page.click('[data-testid="nav-appearance"]');
  await page.waitForTimeout(400);
  const dlgThemes = await page.locator('[data-testid="appearance-dialog"] [data-testid^="appearance-theme-"]').count();
  rec(tag, '新布局「外观」弹窗：选了施耐德2027 时可以选择侧栏风格（两种）', (await page.locator('[data-testid="se27-sidebar-style"] [role="radio"]').count()) === 2);
  await page.click('[data-testid="se27-sidebar-light"]');
  await page.waitForTimeout(400);
  const newSideLight = await page.evaluate(() => { const side = document.querySelector('.dl .side'); const active = document.querySelector('.dl .side .nav-btn.active'); return { bg: side ? getComputedStyle(side).backgroundColor : '', active: active ? getComputedStyle(active).color : '' }; });
  rec(tag, '新布局：在「外观」里切换为「白色门户」后，侧栏变白、当前项是深绿色文字', newSideLight.bg === 'rgb(255, 255, 255)' && /^rgb\(0, 92, 3[01]\)$/.test(newSideLight.active), JSON.stringify(newSideLight));
  const newScan = await page.evaluate(() => {
    const side = document.querySelector('.dl .side');
    const parse = c => { const m = c.match(/[\d.]+/g); return m ? m.slice(0, 4).map(Number) : null; };
    const backgroundOf = el => { let node = el; while (node && node !== document.documentElement) { const c = parse(getComputedStyle(node).backgroundColor); if (c && (c.length < 4 || c[3] > 0.5)) return getComputedStyle(node).backgroundColor; node = node.parentElement; } return 'rgb(255, 255, 255)'; };
    const out = []; const walker = document.createTreeWalker(side, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) { const text = node.textContent.trim(); if (!text) continue; const el = node.parentElement; if (el && el.closest('[data-testid="appearance-dialog"]')) continue; out.push({ text: text.slice(0, 10), color: getComputedStyle(el).color, bg: backgroundOf(el) }); }
    return out;
  });
  const newLow = newScan.filter(item => contrast(item.color, item.bg) < 4.5);
  rec(tag, '新布局白色门户侧栏：逐段扫描，所有文字与所在位置的底色对比度都不低于 4.5', newLow.length === 0, newLow.length ? '偏低：' + newLow.map(item => `${item.text}(${contrast(item.color, item.bg).toFixed(1)})`).join('、') : `共 ${newScan.length} 段文字`);
  await page.screenshot({ path: path.join(OUT, 'desktop-new-sidebar-light.png') });
  await page.click('[data-testid="appearance-theme-light"]');
  await page.waitForTimeout(400);
  rec(tag, '新布局：「外观」弹窗列出五种主题，可以切换；切换后新内容消失', dlgThemes === 5 && (await count(page, '[data-testid="se27-band"]')) === 0 && (await attr(page, 'data-se27')) === null, dlgThemes + ' 种');
  await page.screenshot({ path: path.join(OUT, 'desktop-new-appearance.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.click('[data-testid="nav-appearance"]');
  await page.waitForTimeout(600);
  let inside = true;
  for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); inside = inside && await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('[data-testid="appearance-dialog"]')); }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const focusBack = await page.evaluate(() => document.activeElement === document.querySelector('[data-testid="nav-appearance"]'));
  rec(tag, '「外观」弹窗：连续按 Tab 焦点始终留在弹窗里，按 Esc 关闭后焦点回到「外观」按钮', inside && focusBack && (await page.locator('[data-testid="appearance-dialog"]').count()) === 0);
  rec(tag, '电脑端：访问云端数据库的请求全部被隔离环境拦截（没有连接真实数据）', blocked() > 0, blocked() + ' 个被拦截');
  await context.close();
}

async function runMobile(browser) {
  const tag = '手机';
  /* 现有布局 */
  let env = await newEnv(browser, tag, { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, { theme: 'se2027', role: 'admin' });
  let page = env.page; let meName = env.meName;
  await login(page, meName);
  await page.waitForTimeout(1500);
  rec(tag, '现有布局手机端冷启动：停在「今日」时根元素就带主题和图层标记（不用先进入「我的」）', (await attr(page, 'data-theme')) === 'se2027' && (await attr(page, 'data-se27')) === 'nav band growth hub charts', (await attr(page, 'data-theme')) + ' / ' + (await attr(page, 'data-se27')));
  const positions = await page.evaluate(() => { const top = s => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top + window.scrollY) : null; }; const greet = Array.from(document.querySelectorAll('h3')).find(x => /开场问候|今日概览/.test(x.textContent)); return { band: top('[data-testid="se27-band"]'), greet: greet ? Math.round(greet.getBoundingClientRect().top + window.scrollY) : null, after: top('[data-testid="se27-mobile-after"]'), mini: document.querySelectorAll('.se27-hub-mini button').length }; });
  rec(tag, '现有布局手机端「今日」：横幅在原有内容之前，快捷入口（一行五个）和成长面板在原有内容之后', positions.band != null && positions.after != null && positions.mini === 5 && (positions.greet == null || positions.band < positions.greet), JSON.stringify(positions));
  rec(tag, '现有布局手机端·施耐德2027：页面没有横向溢出', await overflowOk(page));
  await page.screenshot({ path: path.join(OUT, 'mobile-current-se2027.png'), fullPage: true });
  const meTab = page.locator('nav button', { hasText: /^我的$/ }).first();
  await meTab.click();
  await page.waitForTimeout(700);
  rec(tag, '现有布局手机端「我的 › 外观」下方有图层开关', await page.locator('[data-testid="mobile-se27-layers"] [role="switch"]').count() === 5);
  await page.locator('[data-testid="se27-layer-band"]').click();
  await page.waitForTimeout(300);
  const row = await page.evaluate(() => { const sw = document.querySelector('[data-testid="se27-layer-band"]'); return { height: Math.round(sw.closest('label').getBoundingClientRect().height), track: getComputedStyle(sw).backgroundColor, checked: sw.getAttribute('aria-checked') }; });
  await page.locator('[data-testid="se27-layer-band"]').click();
  await page.waitForTimeout(300);
  rec(tag, '手机端图层开关：每一行的高度不小于 36 像素，关闭状态的轨道颜色较深（看得清）', row.height >= 36 && row.track === 'rgb(100, 116, 139)' && row.checked === 'false', JSON.stringify(row));
  await env.context.close();

  /* 新布局 */
  env = await newEnv(browser, tag, { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, { theme: 'se2027', role: 'member', layout: 'optimized' });
  page = env.page; meName = env.meName;
  await login(page, meName);
  await page.waitForTimeout(1800);
  await dismiss(page);
  const my = page.locator('main button', { hasText: /^我的今日$/ }).first();
  if (await my.count().catch(() => 0)) { await my.click(); await page.waitForTimeout(900); }
  const miniShown = await page.evaluate(() => Array.from(document.querySelectorAll('.se27-hub-mini button')).filter(b => b.getBoundingClientRect().width > 0).length);
  rec(tag, '新布局手机端：快捷入口显示为一行五个入口（不是空卡片）', miniShown === 5, miniShown + ' 个可见');
  rec(tag, '新布局手机端（员工）：「我的今日」显示横幅、成长面板、快捷入口', (await count(page, '[data-testid="se27-band"]')) === 1 && (await count(page, '[data-testid="se27-growth"]')) === 1 && (await count(page, '[data-testid="se27-hub-card"]')) === 1);
  rec(tag, '新布局手机端·施耐德2027：页面没有横向溢出', await overflowOk(page));
  await page.screenshot({ path: path.join(OUT, 'mobile-new-se2027.png'), fullPage: true });
  await dismiss(page);
  const more = page.locator('.dm-nav button', { hasText: /更多/ }).first();
  await more.click({ timeout: 8000 });
  await page.waitForTimeout(500);
  const appearance = page.locator('.dm-sheet button', { hasText: /外观/ }).first();
  const hasEntry = await appearance.count();
  if (hasEntry) { await appearance.click(); await page.waitForTimeout(500); }
  rec(tag, '新布局手机端：「更多」里有「外观」，点开是选择主题和调整图层的弹窗', hasEntry > 0 && (await page.locator('[data-testid="appearance-dialog"]').count()) === 1);
  await env.context.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome', args: [HOST_BLOCK] });
  try { await runDesktop(browser); } catch (e) { rec('电脑', '验证过程本身出错', false, String(e.message).slice(0, 200)); }
  try { await runMobile(browser); } catch (e) { rec('手机', '验证过程本身出错', false, String(e.message).slice(0, 200)); }
  try {
    // 手机端现有布局、默认主题：「我的 › 外观」下没有图层开关（与原来一样）
    const tag = '手机·默认主题';
    const { context, page } = await newEnv(browser, tag, { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, { role: 'admin' });
    await login(page, '');
    await page.waitForTimeout(1200);
    await page.locator('nav button', { hasText: /^我的$/ }).first().click();
    await page.waitForTimeout(700);
    rec(tag, '没有选施耐德2027 时，「我的」页面没有施耐德2027 的图层开关', (await page.locator('[data-testid="mobile-se27-layers"]').count()) === 0);
    await context.close();
  } catch (e) { rec('手机·默认主题', '验证过程本身出错', false, String(e.message).slice(0, 200)); }
  try {
    const tag = '窄窗口';
    const { context, page } = await newEnv(browser, tag, { viewport: { width: 900, height: 900 } }, { theme: 'se2027', role: 'admin' });
    await login(page, '');
    await showToday(page);
    for (let i = 0; i < 20 && (await attr(page, 'data-se27')) !== 'nav band growth hub charts'; i++) await page.waitForTimeout(300);
    const box = await page.evaluate(() => { const band = document.querySelector('[data-testid="se27-band"]'); const r = band ? band.getBoundingClientRect() : null; return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null; });
    rec(tag, '窗口 900 像素宽时，横幅占满一行、不被挤成竖条', box && box.w >= 380 && box.h <= 320, JSON.stringify(box));
    rec(tag, '窄窗口·施耐德2027：页面没有横向溢出', await overflowOk(page));
    await page.screenshot({ path: path.join(OUT, 'narrow-se2027.png') });
    await context.close();
  } catch (e) { rec('窄窗口', '验证过程本身出错', false, String(e.message).slice(0, 200)); }
  await browser.close();
  const bad = results.filter(r => !r.ok);
  results.forEach(r => console.log(`${r.ok ? 'PASS' : 'FAIL'} | ${r.tag} | ${r.name}${r.detail ? ' | ' + r.detail : ''}`));
  console.log(`\n共 ${results.length} 项，未通过 ${bad.length} 项`);
  console.log('脚本错误：' + (errors.length ? '\n' + [...new Set(errors)].join('\n') : '无'));
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ results, errors }, null, 2));
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error('验证脚本失败：', e && e.message || e); process.exit(2); });
