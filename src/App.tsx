import { useState, useEffect, useRef, useCallback, Suspense, Component, useMemo, type ReactNode, type ErrorInfo } from 'react';
import { lazyLoad } from '@/lib/lazyLoad';
import { rememberNotifyLanding } from '@/lib/landing';
// 界面密度（紧凑 / 舒适）：加载时就把选择写到页面根元素上
import '@/lib/uiDensity';
// 新增层的全局监听：按需加载，首屏只多加载功能开关
const AssistantBridge = lazyLoad(() => import('@/components/assistant/AssistantBridge').then(m => ({ default: m.AssistantBridge })));
import { isFeatureOn } from '@/lib/assistant/core';
import { canOpenPage } from '@/lib/assistant/scope';
import { clearLegacyMemberViews } from '@/lib/assistant/visibility';
import { LoadErrorNotice } from '@/components/LoadErrorNotice';
import { AdminOnlyNotice } from '@/components/assistant/AdminOnlyNotice';
import { KEEP_OPTIONS, readLoginState, isLoginValid, persistLogin, clearLoginState, recordLogoutReason, clearLastLogoutRecord, hasDevicePassword, verifyDevicePassword, getKeepChoice, lastLogoutNotice, noLoginStateNotice, readLastLogout, type KeepChoice } from '@/lib/assistant/loginPrefs';
// 账号密码（所有设备一致）：规则与云端调用，以及「设置密码 / 输入密码」界面
import { passwordRequired, fetchPasswordStatus, markPasswordChecked, PASSWORD_UNAVAILABLE_NOTICE } from '@/lib/accountPassword';
import { PasswordStep, SessionPasswordGate, LoginNoticeBar, setLoginNotice } from '@/components/account/PasswordStep';
// 通行凭证：登录后取得，保存在本机，之后每次请求都带上
import { obtainTicket, loadTicket, ticketSaveFailed, TICKET_UNAVAILABLE_TEXT, type IssueTicketResult } from '@/lib/appTicket';
const BusinessLoopPage = lazyLoad(() => import('@/pages/BusinessLoopPage'));
const AgentHubPage = lazyLoad(() => import('@/pages/AgentHubPage'));
// 「伙伴」页面只在优化布局下进入；按需加载，现有布局不会加载它的代码
const Partner = lazyLoad(() => import('@/pages/Partner'));
import Layout from '@/components/layout/Layout';
import { initSentry, setSentryUser, clearSentryUser } from '@/lib/sentry';
import { DegradedBanner } from '@/components/DegradedMode';
import { FeatureFlagProvider } from '@/lib/featureFlags';
import { startAiPushScan, stopAiPushScan } from '@/lib/pushEventEngine';
import { useShareTarget } from '@/hooks/useShareTarget';
import { startAutomaton, stopAutomaton } from '@/lib/ai/aiAutomaton';
import { initNativeFeatures } from '@/lib/nativeBridge';
import { initSwUpdateGuard } from '@/lib/swUpdate';
import { getNavLayout } from '@/lib/navLayout';
const Dashboard = lazyLoad(() => import('@/pages/Dashboard'));
const Goals = lazyLoad(() => import('@/pages/Goals'));
const Projects = lazyLoad(() => import('@/pages/Projects'));
const Tasks = lazyLoad(() => import('@/pages/Tasks'));
const Insight = lazyLoad(() => import('@/pages/Insight'));
const Knowledge = lazyLoad(() => import('@/pages/Knowledge'));
const Admin = lazyLoad(() => import('@/pages/Admin'));
const Health = lazyLoad(() => import('@/pages/Health'));
const PrivacyPage = lazyLoad(() => import('@/pages/PrivacyPage').then(m => ({ default: m.PrivacyPage })));
const ConsentDialog = lazyLoad(() => import('@/pages/PrivacyPage').then(m => ({ default: m.ConsentDialog })));
// 帮助与更新说明：只对管理员开放（入口和页面都是）；开关关闭时页面里只显示一句未开启的说明
const HelpPage = lazyLoad(() => import('@/pages/HelpPage'));
// 供应商打开的质量问题链接页面（地址是 #/q/随机串）：供应商不用登录，也不进入团队的应用；按需加载
const SupplierSharePage = lazyLoad(() => import('@/components/quality/SupplierSharePage'));
import { supplierShareTokenFromHash } from '@/lib/qualityShare';
import { StoreProvider, useStore } from '@/store/useStore';
import { UserPlus, LogIn, Phone, MessageCircle, Mail, ArrowRight, Search, Users, Key, Building2 } from 'lucide-react';
import { setCurrentTeamId } from '@/store/supabase';
import { setRLSContext, getSupabaseClient, refreshSupabaseHeaders } from '@/supabase/client';
import { wechatOAuthLogin, phoneOtpLogin, emailMagicLink } from '@/lib/authBridge';

// Per-page ErrorBoundary - one page crash won't take down others
class PageErrorBoundary extends Component<{ children: ReactNode; name: string }, { hasError: boolean; error: Error | null }> {
  state = { hasError: false, error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    import('@/lib/sentry').then(m => m.captureException?.(error, { componentStack: info.componentStack })).catch(() => {});
  }
  render() {
    if (this.state.hasError) {
      return <LoadErrorNotice name={this.props.name} error={this.state.error} className="h-full" onRetry={() => this.setState({ hasError: false, error: null })} />;
    }
    return this.props.children;
  }
}

type Page = 'dashboard' | 'goals' | 'projects' | 'tasks' | 'insight' | 'knowledge' | 'admin' | 'health' | 'privacy' | 'biz' | 'agents' | 'partner' | 'help';

const LOGIN_KEY = 'tbh-current-user';
const TEAM_KEY = 'tbh-current-team';
/** 登录状态或通行凭证没有保存成功、但仍按原方式进入应用时的提示（原文照抄，测试会核对） */
const LOGIN_STATE_SAVE_FAILED_NOTICE = '这台设备的浏览器没有保存登录状态（存储空间已满、隐私模式或禁止了网站数据），下次打开需要重新登录';
/** 登录状态和凭证都有效、却停在登录页：只可能是本机的成员名单还没有取回来（名单为空时先不清除登录状态） */
const PENDING_MEMBERS_NOTICE = '正在读取成员名单，稍后会自动进入。如果一直停在这一页，可能是网络没有连上，或者这台设备保存的数据不完整（通常是存储空间不足）。可以检查网络后再打开，或在下面重新登录。';
function loginPageNotice(): string | null {
  try {
    // 登录状态和凭证都有效、却停在登录页：只可能是本机的成员名单还没有取回来，直接这样说明
    // （不看上一次回到登录页的记录：那可能是以前留下的，与这次无关）
    const st = readLoginState();
    if (st && isLoginValid(st, isFeatureOn('login')) && loadTicket()) return PENDING_MEMBERS_NOTICE;
  } catch { /* 读取失败时按没有登录状态处理 */ }
  // 有回到登录页的记录：按记录说明（本人主动退出的不显示）
  if (readLastLogout()) return lastLogoutNotice();
  // 没有回到登录页的记录，也没有有效的登录状态：这台设备之前用过的话，说明登录状态没有被保留下来
  return noLoginStateNotice();
}
import { genId } from '@/store/utils';

/**
 * 登录后进入哪个页面。
 * 登录后的页面只由地址栏决定，而地址栏里可能留着上次退出前所在的页面，所以一次新的登录成功后回到工作台。
 * 例外：从系统通知点进来时还没有登录，通知要求打开的页面要先记住，登录后仍然进入那个页面。
 */
let notifyTargetHash: string | null = null;
function rememberNotifyTarget(hash: string): void { notifyTargetHash = hash; rememberNotifyLanding(hash.replace(/^#\//, '')); }
/** 取出通知要求打开的页面（取过即清除，所以只对紧接着的那次登录有效） */
export function takeNotifyTarget(): string | null { const target = notifyTargetHash; notifyTargetHash = null; return target; }
/** 一次新的登录成功后，地址栏应该是哪个页面：通知要求打开的页面保留，其余一律回到工作台 */
export function landingHash(currentHash: string, notifyHash: string | null): string {
  return notifyHash && currentHash === notifyHash ? currentHash : '#/dashboard';
}

const PAGE_LABELS: Record<Page, string> = { biz: '整体业务', agents: 'Agent 协作', dashboard: '工作台', goals: '目标管理', projects: '项目中心', tasks: '任务中心', insight: '数据洞察', knowledge: '知识库', admin: '管理中心', health: '生产监控', privacy: '隐私设置', partner: '伙伴', help: '帮助与更新说明' };
function navLabel(p: Page) { return PAGE_LABELS[p] || p; }

// 登录成功时调用。第二个参数为 true 表示账号密码已经在登录流程里处理过（输入了密码、设置了密码，或者调用不可用已放行），
// 进入应用时不再重复检查；刷新页面恢复登录状态时不带这个参数，需要在进入应用前检查是否还没设置密码。
function LoginScreen({ onLogin }: { onLogin: (userId: string, passwordHandled?: boolean) => void }) {
  const { state, dispatch } = useStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [authMethod, setAuthMethod] = useState<'search' | 'wechat' | 'phone' | 'email'>('search');
  const [step, setStep] = useState<'auth' | 'team'>('auth');
  const [search, setSearch] = useState('');
  const [phone, setPhone] = useState('');
  const [wechatId, setWechatId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [magicEmail, setMagicEmail] = useState('');
  const [wechatInput, setWechatInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [error, setError] = useState('');
  const [lockUntil, setLockUntil] = useState(0);
  const [loginPending, setLoginPending] = useState(false);
  const [verifiedUserId, setVerifiedUserId] = useState<string | null>(null);
  const [teamMode, setTeamMode] = useState<'join' | 'create' | 'select'>('select');
  const [inviteCode, setInviteCode] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [teamError, setTeamError] = useState('');
  // 登录自主：本机密码验证，以及「在这台设备上保持登录」的选择
  const [pwGate, setPwGate] = useState<{ userId: string } | null>(null);
  const afterPw = useRef<() => void>(() => {});
  const [pwInput, setPwInput] = useState('');
  const [pwError, setPwError] = useState('');
  // 账号密码（所有设备一致）：确认身份、通过本机密码之后，需要密码的成员在这里输入密码或先设置密码
  const [acctGate, setAcctGate] = useState<{ userId: string; mode: 'setup' | 'enter'; forAdmin: boolean } | null>(null);
  const afterAcct = useRef<() => void>(() => {});
  const acctBusy = useRef(false);
  // 通行凭证：账号密码这一步输入的密码（取得凭证时要交给云端核对），以及这次登录是否已经请他输入过密码
  const acctPassword = useRef('');
  const acctAsked = useRef(false);
  // 取得凭证的请求编号：期间又发起了一次时，前一次迟到的结果不再使用
  const ticketSeq = useRef(0);
  // 加入、创建或选定团队之后没有取到凭证：记住这个团队，点「重试」时只重新取凭证，不重复加入或创建
  const [retryTeam, setRetryTeam] = useState<string | null>(null);
  // 登录页的默认选项沿用这位成员上次的选择
  const [keepOn, setKeepOn] = useState(() => getKeepChoice() !== 'none');
  const [keepChoice, setKeepChoice] = useState<KeepChoice>(() => { const k = getKeepChoice(); return k === 'none' ? '7' : k; });
  // 登录页上的一句说明：上一次为什么回到登录页（只读本机已有的记录，不改变登录行为）。
  // 原因是在登录页显示之后才记下的，所以记下之后让登录页重新渲染一次
  const [noticeTick, setNoticeTick] = useState(0);
  const logoutNotice = loginPageNotice();
  // 自动登录只做一次；之后成员名单再变化也不再重复
  const autoLoginDoneRef = useRef(false);

  useEffect(() => {
    try {
      // 登录自主开启时按本人选择的时长判断（选「不保持」时登录状态只存在会话存储里）；关闭时保持原来的 8 小时
      const st = readLoginState();
      // 恢复登录状态同样要有有效的通行凭证：没有的（例如更新到需要凭证的版本之后）按已退出登录处理
      if (st && (!isLoginValid(st, isFeatureOn('login')) || !loadTicket())) {
        recordLogoutReason('restore_invalid');
        clearLoginState();
        try { localStorage.removeItem('tbh-login-attempts'); } catch {}
        setNoticeTick(v => v + 1);
      }
    } catch (e) {
      console.error('[App] failed to restore login state:', e);
    }
  }, []);

  useEffect(() => {
    if (autoLoginDoneRef.current) return;
    try {
      const st = readLoginState();
      // 自动登录仍然要求登录状态和通行凭证都有效
      if (!st || !isLoginValid(st, isFeatureOn('login')) || !loadTicket()) return;
      const saved = st.userId;
      const member = state.members.find(m => m.id === saved);
      if (member) {
        autoLoginDoneRef.current = true;
        if (member.role === 'member') { dispatch({ type: 'SET_VIEWING_MEMBER', payload: saved }); }
        else { dispatch({ type: 'SET_VIEWING_MEMBER', payload: null }); }
        // 同步内存里的当前登录人：保存的数据里可能没有它（例如被另一个没有登录的标签页覆盖过）。
        // 不同步的话，应用启动时会因为内存里没有登录人而清掉登录标识，下次打开就回到了登录页。
        dispatch({ type: 'SET_CURRENT_USER', payload: saved });
        onLogin(saved);
      } else if (saved && state.members.length > 0) {
        // 名单里已经有成员、却没有这位：登录状态指向的成员已经不在名单里，按已退出登录处理，否则每次打开都会再记一次
        autoLoginDoneRef.current = true;
        recordLogoutReason('user_missing');
        clearLoginState();
        setNoticeTick(v => v + 1);
      }
      // 名单还是空的（本机数据副本还没取回来、或者上次没有保存成功）：先保留登录状态，等名单到达后再判断一次。
      // 以前在这里直接清除登录状态，结果副本写入失败的设备每次刷新都要重新登录。
    } catch (e) {
      console.error('[App] failed to restore login state:', e);
    }
  }, [state.members]);


  useEffect(() => {
    const interval = setInterval(() => {
      try {
        const st = readLoginState();
        if (st && !isLoginValid(st, isFeatureOn('login'))) {
          recordLogoutReason('expired');
          clearLoginState();
          try { localStorage.removeItem('tbh-login-attempts'); } catch {}
          window.location.reload();
        }
      } catch {}
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  function checkRateLimit(): boolean {
    const now = Date.now();
    if (now < lockUntil) {
      const remain = Math.ceil((lockUntil - now) / 1000);
      setError(`登录尝试过于频繁，请 ${remain} 秒后再试`);
      return false;
    }
    return true;
  }
  function recordFailedAttempt() {
    const key = 'tbh-login-attempts';
    try {
      const raw = localStorage.getItem(key);
      const attempts: number[] = raw ? JSON.parse(raw) : [];
      attempts.push(Date.now());
      const cutoff = Date.now() - 5 * 60 * 1000;
      const recent = attempts.filter(t => t > cutoff);
      localStorage.setItem(key, JSON.stringify(recent));
      if (recent.length >= 5) {
        setLockUntil(Date.now() + 5 * 60 * 1000);
        setError('登录失败次数过多，已锁定 5 分钟');
      }
    } catch (e) { console.error('[App] rate limit recording failed:', e); }
  }

  function handleLogin() {
    if (loginPending) return;
    setError('');
    if (!checkRateLimit()) return;
    const q = search.trim().toLowerCase().replace(/\s/g, '');
    if (!q) { setError('请输入姓名、手机号、微信号或邮箱'); return; }
    if (q.length < 2) { setError('输入过短，请至少输入2个字符'); return; }
    const found = state.members.find(m => {
      if (m.name && m.name.toLowerCase().replace(/\s/g, '') === q) return true;
      if (m.nickname && m.nickname.toLowerCase().replace(/\s/g, '') === q) return true;
      if (m.phone && m.phone.replace(/\s/g, '') === q) return true;
      if (m.wechatId && m.wechatId.toLowerCase().replace(/\s/g, '') === q) return true;
      if (m.email && m.email.toLowerCase().replace(/\s/g, '') === q) return true;
      return false;
    });
    if (!found) { recordFailedAttempt(); setError('未找到匹配的成员，请检查输入或注册新账号'); return; }
    setLoginPending(true);
    // User found — check teams
    const userTeams = state.teamMembers.filter(tm => tm.memberId === found.id);
    if (userTeams.length === 0) {
      // No team — go to team selection
      gateThen(found.id, () => {
        setVerifiedUserId(found.id);
        dispatch({ type: 'SET_CURRENT_USER', payload: found.id });
        setStep('team');
        setLoginPending(false);
      });
      return;
    }
    if (userTeams.length === 1) {
      // Single team — auto-join
      gateThen(found.id, () => finalizeLogin(found.id, userTeams[0].teamId));
      return;
    }
    // Multiple teams — let user choose
    gateThen(found.id, () => {
      setVerifiedUserId(found.id);
      dispatch({ type: 'SET_CURRENT_USER', payload: found.id });
      setStep('team');
    });
    setLoginPending(false);
  }

  async function handleWechatLogin() {
    if (loginPending) return;
    setError('');
    if (!wechatInput.trim()) { setError('请输入企业微信号'); return; }
    setLoginPending(true);
    const memberId = await wechatOAuthLogin(wechatInput.trim(), state.members);
    if (memberId) {
      const userTeams = state.teamMembers.filter(tm => tm.memberId === memberId);
      gateThen(memberId, () => {
        if (userTeams.length === 1) { finalizeLogin(memberId, userTeams[0].teamId); return; }
        setVerifiedUserId(memberId);
        dispatch({ type: 'SET_CURRENT_USER', payload: memberId });
        setStep('team');
      });
    } else {
      setError('未找到匹配的成员，请检查企业微信号或先注册');
    }
    setLoginPending(false);
  }

  async function handlePhoneLogin() {
    if (loginPending) return;
    setError('');
    if (!phoneInput.trim()) { setError('请输入手机号'); return; }
    if (!/^1\d{10}$/.test(phoneInput.trim())) { setError('手机号格式不正确'); return; }
    if (!otp.trim() || !/^\d{6}$/.test(otp.trim())) { setError('请输入6位验证码'); return; }
    setLoginPending(true);
    const memberId = await phoneOtpLogin(phoneInput.trim(), otp.trim(), state.members);
    if (memberId) {
      const userTeams = state.teamMembers.filter(tm => tm.memberId === memberId);
      gateThen(memberId, () => {
        if (userTeams.length === 1) { finalizeLogin(memberId, userTeams[0].teamId); return; }
        setVerifiedUserId(memberId);
        dispatch({ type: 'SET_CURRENT_USER', payload: memberId });
        setStep('team');
      });
    } else {
      setError('验证码错误或手机号未注册');
    }
    setLoginPending(false);
  }

  async function handleEmailLogin() {
    if (loginPending) return;
    setError('');
    if (!magicEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(magicEmail.trim())) { setError('请输入正确的邮箱地址'); return; }
    setLoginPending(true);
    const memberId = await emailMagicLink(magicEmail.trim(), state.members);
    if (memberId) {
      const userTeams = state.teamMembers.filter(tm => tm.memberId === memberId);
      gateThen(memberId, () => {
        if (userTeams.length === 1) { finalizeLogin(memberId, userTeams[0].teamId); return; }
        setVerifiedUserId(memberId);
        dispatch({ type: 'SET_CURRENT_USER', payload: memberId });
        setStep('team');
      });
    } else {
      setError('邮箱未注册，请先注册或使用其他方式登录');
    }
    setLoginPending(false);
  }

  function handleRegister() {
    setError('');
    if (!name.trim() || name.trim().length > 20) { setError('请输入姓名（最多20字）'); return; }
    if (!phone.trim() && !wechatId.trim()) { setError('请输入手机号或微信号（至少一项）'); return; }
    const exists = state.members.find(m =>
      (phone.trim() && m.phone === phone.trim()) ||
      (wechatId.trim() && m.wechatId === wechatId.trim())
    );
    if (exists) {
      gateThen(exists.id, () => {
        setVerifiedUserId(exists.id);
        dispatch({ type: 'SET_CURRENT_USER', payload: exists.id });
        const userTeams = state.teamMembers.filter(tm => tm.memberId === exists.id);
        if (userTeams.length === 1) {
          finalizeLogin(exists.id, userTeams[0].teamId);
          return;
        }
        setStep('team');
      });
      return;
    }
    const newId = genId('m');
    dispatch({ type: 'ADD_MEMBER', payload: { id: newId, name: name.trim(), nickname: name.trim(), phone: phone.trim(), wechatId: wechatId.trim(), email: email.trim(), role: 'member' as const, department: '', avatar: name.trim().charAt(0).toUpperCase(), status: 'active' as const, permissions: [], teamId: '__default__' } });
    // 新注册的成员同样要经过账号密码这一步，通过之后再去选择团队
    gateThen(newId, () => {
      try { if (isFeatureOn('login')) persistLogin(newId, '', keepOn ? keepChoice : 'none'); else { localStorage.setItem(LOGIN_KEY, newId); localStorage.setItem('tbh-login-time', String(Date.now())); } } catch {}
      setVerifiedUserId(newId);
      dispatch({ type: 'SET_CURRENT_USER', payload: newId });
      dispatch({ type: 'SET_VIEWING_MEMBER', payload: newId });
      setStep('team');
    }, { role: 'member' });
  }

  /**
   * 登录自主：确认是哪位成员之后，如果这台设备上为他设过密码，必须先验证密码，验证通过才继续后面的步骤。
   * 所有登录方式（姓名搜索、手机验证码、邮箱、注册时匹配到已有成员）都要经过这里，
   * 否则没有所属团队的成员会在「选择团队」这一步被直接当作已登录，密码验证就被绕过了。
   *
   * 账号密码（所有设备一致）：本机密码之后是账号密码这一步，需要密码的成员输入密码或设置密码之后才继续。
   * 注册的新成员也经过这里；刚添加的成员此时还不在成员名单里，所以由 member 参数直接给出他的角色。
   *
   * 通行凭证：账号密码之后、继续后面的步骤之前先取得凭证（见 ticketThen），取不到时不继续。
   */
  function gateThen(userId: string, next: () => void, member?: { role?: string | null }) {
    // 新的一次登录尝试：之前输入过的密码不再沿用
    acctPassword.current = '';
    acctAsked.current = false;
    // 身份确认（两道密码都已通过，或者没有设密码）并且取得通行凭证之后，记录本人的「保持登录」选择。
    // 所有登录方式都会经过这里，包括没有所属团队、需要先选择或创建团队的成员。
    const proceed = () => {
      try { if (isFeatureOn('login')) persistLogin(userId, '', keepOn ? keepChoice : 'none'); } catch {}
      next();
    };
    const who = member ?? state.members.find(m => m.id === userId);
    const withAccount = () => accountGateThen(userId, who, () => ticketThen(userId, who, proceed));
    if (isFeatureOn('login') && hasDevicePassword(userId)) { afterPw.current = withAccount; setPwInput(''); setPwError(''); setPwGate({ userId }); setLoginPending(false); return; }
    withAccount();
  }
  /**
   * 账号密码（所有设备一致）：需要密码的成员，输入密码或设置密码通过之后才继续。
   * 查不到密码状态（网络故障、云端函数缺失）时不阻止登录，按原来的方式继续，进入应用后给出一条提示，
   * 以免需要密码的第一天所有人都无法登录。
   */
  function accountGateThen(userId: string, member: { role?: string | null } | undefined, next: () => void) {
    if (!passwordRequired(member)) { next(); return; }
    if (acctBusy.current) return; // 同一时间只检查一次，避免连续点击登录时重复发起
    acctBusy.current = true;
    setLoginPending(true);
    fetchPasswordStatus(userId).then(status => {
      acctBusy.current = false;
      setLoginPending(false);
      if (status.kind === 'unavailable') { setLoginNotice(PASSWORD_UNAVAILABLE_NOTICE); next(); return; }
      afterAcct.current = next;
      acctAsked.current = true;
      setAcctGate({ userId, mode: status.kind === 'set' ? 'enter' : 'setup', forAdmin: false });
    });
  }
  /**
   * 账号密码这一步已经通过：接着走登录后面的步骤。通过时说明云端已经有这位成员的密码，
   * 在本机记下，以后打开应用就不用再等云端回答。输入的密码留给取得通行凭证时核对。
   */
  function passAccountGate(password: string) {
    if (acctGate) markPasswordChecked(acctGate.userId);
    acctPassword.current = password;
    finishAccountGate();
  }
  /** 账号密码这一步没有完成、但不拦截（提示已经由密码界面显示）：带着已经输入的密码（可能为空）继续 */
  function skipAccountGate(password: string) {
    acctPassword.current = password;
    finishAccountGate();
  }
  function finishAccountGate() {
    const go = afterAcct.current;
    setAcctGate(null);
    go();
  }
  /**
   * 取得通行凭证：向云端取得并保存到本机，取不到时返回失败。
   * 成功后马上让云端客户端重新创建并带上它，所以调用方在它完成之后的请求都会带上凭证。
   */
  async function requestTicket(userId: string, teamId: string): Promise<IssueTicketResult> {
    const result = await obtainTicket(userId, teamId, acctPassword.current);
    if (result.ok) refreshSupabaseHeaders();
    return result;
  }
  /**
   * 通行凭证：向云端取得凭证，之后才继续登录后面的步骤（next）。
   * 成员只属于一个团队时直接取得带团队的凭证；还没有团队、或者要在几个团队里选一个的，
   * 先取得不带团队的凭证（团队编号传空字符串），加入、创建或选定团队后在 finalizeLogin 里重新取得。
   * 账号密码这一步输入的密码一并交给云端核对。
   * 取不到凭证（包括网络错误）时不继续：留在登录页，说明暂时无法登录。
   */
  function ticketThen(userId: string, member: { role?: string | null } | undefined, next: () => void) {
    const seq = ++ticketSeq.current;
    const teams = state.teamMembers.filter(tm => tm.memberId === userId).map(tm => tm.teamId);
    setLoginPending(true);
    requestTicket(userId, teams.length === 1 ? teams[0] : '').then(result => {
      if (seq !== ticketSeq.current) return; // 期间又发起了一次登录：这次的结果不再使用
      setLoginPending(false);
      if (result.ok) { next(); return; }
      if (result.failure === 'password_required' && !acctAsked.current) {
        // 云端要求核对密码，而这次登录还没有请他输入过密码（例如设置了管理密码的管理员，或者刚才没有查到密码状态）：
        // 请他输入并核对，通过之后重新取得凭证
        acctAsked.current = true;
        afterAcct.current = () => ticketThen(userId, member, next);
        setAcctGate({ userId, mode: 'enter', forAdmin: member?.role === 'admin' });
        return;
      }
      setError(TICKET_UNAVAILABLE_TEXT);
    });
  }
  async function submitPassword() {
    if (!pwGate) return;
    const r = await verifyDevicePassword(pwGate.userId, pwInput);
    if (r === 'locked') setPwError('尝试次数过多，请 1 分钟后再试');
    else if (r === 'wrong') setPwError('密码不正确');
    else { const go = afterPw.current; setPwGate(null); go(); } // 密码正确，或密码已被取消
  }
  /**
   * 登录的最后一步：确认手里有这位成员在这个团队的通行凭证，然后进入应用。
   * 加入、创建或者选定团队之后，手里的凭证还不带团队：重新取得一张带团队编号的凭证。
   * 取不到时留在当前页面并说明原因，不进入应用。
   */
  async function finalizeLogin(userId: string, teamId: string) {
    const current = loadTicket();
    if (!(current && current.memberId === userId && current.teamId === teamId)) {
      const seq = ++ticketSeq.current;
      setLoginPending(true);
      const result = await requestTicket(userId, teamId);
      if (seq !== ticketSeq.current) return; // 期间又发起了一次：这次的结果不再使用
      setLoginPending(false);
      if (!result.ok) {
        setError(TICKET_UNAVAILABLE_TEXT);
        setTeamError(TICKET_UNAVAILABLE_TEXT);
        setRetryTeam(teamId);
        return;
      }
    }
    completeLogin(userId, teamId);
  }
  function completeLogin(userId: string, teamId: string) {
    acctPassword.current = ''; // 登录完成，不再保留输入过的密码
    dispatch({ type: 'SET_CURRENT_USER', payload: userId });
    // 登录状态是否保存成功：保存不上时这次登录照常有效，但要告诉本人下次打开需要重新登录
    let loginStateSaved = false;
    try {
      if (isFeatureOn('login')) loginStateSaved = persistLogin(userId, teamId, keepOn ? keepChoice : 'none');
      else { localStorage.setItem(LOGIN_KEY, userId); localStorage.setItem('tbh-login-time', String(Date.now())); localStorage.setItem(TEAM_KEY, teamId); loginStateSaved = true; }
    } catch {}
    if (!loginStateSaved || ticketSaveFailed()) setLoginNotice(LOGIN_STATE_SAVE_FAILED_NOTICE);
    // 登录成功：上一次回到登录页的记录不再需要（留着的话，下次停在登录页时会显示与当时无关的旧原因）
    clearLastLogoutRecord();
    const member = state.members.find(m => m.id === userId);
    dispatch({ type: 'SET_CURRENT_TEAM', payload: teamId });
    setCurrentTeamId(teamId);
    setRLSContext(teamId, userId);
    setSentryUser(userId, member?.name);
    // Login audit: write to audit_logs
    try {
      const sb = getSupabaseClient();
      if (sb) {
        sb.from('audit_logs').insert({
          table_name: 'members',
          record_id: userId,
          action: 'INSERT',
          new_data: { event: 'login', name: member?.name || '', role: member?.role || '' },
          performed_by: userId,
          team_id: teamId,
        }).then(() => {}, () => {});
      }
    } catch {}
    if (member && member.role === 'member') { dispatch({ type: 'SET_VIEWING_MEMBER', payload: userId }); }
    else { dispatch({ type: 'SET_VIEWING_MEMBER', payload: null }); }
    // 一次新的登录成功：地址栏里如果留着上次的页面，改为工作台（系统通知要求打开的页面保留）
    const landing = landingHash(window.location.hash, takeNotifyTarget());
    if (landing !== window.location.hash) window.location.hash = landing;
    onLogin(userId, true);
  }

  async function handleJoinTeam() {
    setTeamError('');
    setRetryTeam(null);
    if (!inviteCode.trim()) { setTeamError('请输入邀请码'); return; }
    if (!verifiedUserId) return;
    try {
      const sb = (await import('@/supabase/client')).getSupabaseClient();
      if (sb) {
        const { data, error } = await sb.rpc('join_team_by_code', { p_invite_code: inviteCode.trim(), p_member_id: verifiedUserId });
        if (error) { setTeamError('加入失败：' + error.message); return; }
        if (data?.error) { setTeamError(data.error); return; }
        if (data?.team_id) {
          finalizeLogin(verifiedUserId, data.team_id);
          return;
        }
      }
      setTeamError('加入失败，请检查邀请码');
    } catch (e: unknown) { setTeamError('加入失败：' + (e instanceof Error ? e.message : String(e))); }
  }

  async function handleCreateTeam() {
    setTeamError('');
    setRetryTeam(null);
    if (!newTeamName.trim() || newTeamName.trim().length > 30) { setTeamError('请输入团队名称（1-30字）'); return; }
    if (!verifiedUserId) return;
    try {
      const sb = (await import('@/supabase/client')).getSupabaseClient();
      if (sb) {
        const { data, error } = await sb.rpc('create_team', { p_name: newTeamName.trim(), p_owner_id: verifiedUserId, p_description: '' });
        if (error) { setTeamError('创建失败：' + error.message); return; }
        if (data?.team_id) {
          finalizeLogin(verifiedUserId, data.team_id);
          return;
        }
      }
      setTeamError('创建失败，请重试');
    } catch (e: unknown) { setTeamError('创建失败：' + (e instanceof Error ? e.message : String(e))); }
  }

  function handleSelectTeam(teamId: string) {
    setRetryTeam(null);
    if (verifiedUserId) finalizeLogin(verifiedUserId, teamId);
  }
  /** 加入、创建或选定团队之后没有取到凭证：点「重试」时只重新取凭证，不重复加入或创建团队 */
  function retryFinalize() {
    const teamId = retryTeam;
    setRetryTeam(null);
    setTeamError('');
    if (teamId && verifiedUserId) finalizeLogin(verifiedUserId, teamId);
  }

  // 账号密码（所有设备一致）：通过之前只显示这一步，不显示登录表单，也不进入「选择团队」
  if (acctGate) {
    return (
      <PasswordStep
        key={`${acctGate.userId}:${acctGate.mode}`}
        mode={acctGate.mode}
        userId={acctGate.userId}
        memberName={state.members.find(m => m.id === acctGate.userId)?.name}
        forAdmin={acctGate.forAdmin}
        onPass={passAccountGate}
        onSkip={skipAccountGate}
        onBack={() => setAcctGate(null)}
      />
    );
  }

  // Team selection step
  if (step === 'team') {
    const userTeams = state.teamMembers.filter(tm => tm.memberId === verifiedUserId);
    const teamsForUser = state.teams.filter(t => userTeams.some(tm => tm.teamId === t.id));
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-indigo-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary text-primary-foreground text-2xl font-bold mb-4 shadow-lg">TB</div>
            <h1 className="text-2xl font-bold text-foreground">选择团队</h1>
            <p className="text-sm text-muted-foreground mt-1">选择一个团队加入，或创建/加入新团队</p>
          </div>
          <div className="bg-card rounded-2xl shadow-xl border border-border p-6 space-y-4">
            {teamsForUser.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-muted-foreground">我的团队</h3>
                {teamsForUser.map(t => (
                  <button key={t.id} onClick={() => handleSelectTeam(t.id)} className="w-full flex items-center gap-3 p-3 rounded-xl border border-border hover:border-primary/30 hover:bg-primary/5 transition-all text-left">
                    <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center text-sm font-bold">{(t.avatar || t.name).charAt(0)}</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{t.name}</div>
                      <div className="text-xs text-muted-foreground">邀请码: {t.inviteCode}</div>
                    </div>
                    <ArrowRight size={16} className="text-muted-foreground" />
                  </button>
                ))}
              </div>
            )}
            {teamsForUser.length > 0 && <div className="border-t border-border" />}
            <div className="flex bg-muted rounded-lg p-0.5">
              <button onClick={() => setTeamMode('join')} className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-all ${teamMode === 'join' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}><Key size={14} />邀请码加入</button>
              <button onClick={() => setTeamMode('create')} className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-all ${teamMode === 'create' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}><Building2 size={14} />创建团队</button>
            </div>
            {teamMode === 'join' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-medium mb-1">团队邀请码</label>
                  <input className="w-full border border-border rounded-lg px-3 py-2.5 text-sm uppercase tracking-widest focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-center font-mono" placeholder="输入6位邀请码" value={inviteCode} onChange={e => setInviteCode(e.target.value.slice(0, 6))} maxLength={6} onKeyDown={e => e.key === 'Enter' && handleJoinTeam()} />
                </div>
                {teamError && <div className="text-sm text-red-500 bg-red-50 rounded-lg px-3 py-2">{teamError}</div>}
                <button onClick={handleJoinTeam} className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"><Key size={16} /> 加入团队</button>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-medium mb-1">团队名称</label>
                  <input className="w-full border border-border rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="输入团队名称" value={newTeamName} onChange={e => setNewTeamName(e.target.value)} maxLength={30} onKeyDown={e => e.key === 'Enter' && handleCreateTeam()} />
                </div>
                {teamError && <div className="text-sm text-red-500 bg-red-50 rounded-lg px-3 py-2">{teamError}</div>}
                <button onClick={handleCreateTeam} className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"><Building2 size={16} /> 创建团队</button>
              </div>
            )}
            {retryTeam && (
              <button type="button" data-testid="team-retry" onClick={retryFinalize} className="w-full min-h-[36px] rounded-lg border border-border py-2 text-sm hover:bg-muted">重试</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Auth step (login/register)
  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-indigo-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary text-primary-foreground text-2xl font-bold mb-4 shadow-lg">TB</div>
          <h1 className="text-2xl font-bold text-foreground">团队业务中台</h1>
          <p className="text-sm text-muted-foreground mt-1">Team Business Hub</p>
          {logoutNotice && <p data-testid="login-logout-reason" className="text-xs text-muted-foreground mt-2 text-left leading-relaxed">{logoutNotice}</p>}
        </div>
        <div className="bg-card rounded-2xl shadow-xl border border-border p-6 space-y-5">
          <div className="flex bg-muted rounded-lg p-0.5">
            <button onClick={() => { setMode('login'); setError(''); }} className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-md text-sm font-medium transition-all ${mode === 'login' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}>
              <LogIn size={16} /> 登录
            </button>
            <button onClick={() => { setMode('register'); setError(''); }} className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-md text-sm font-medium transition-all ${mode === 'register' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}>
              <UserPlus size={16} /> 注册
            </button>
          </div>
          <div className="space-y-3">
            {mode === 'login' ? (
              <>
                <div className="flex bg-muted rounded-lg p-0.5">
                  <button onClick={() => { setAuthMethod('search'); setError(''); }} className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition-all ${authMethod === 'search' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}>
                    <Search size={14} />搜索
                  </button>
                  <button onClick={() => { setAuthMethod('wechat'); setError(''); }} className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition-all ${authMethod === 'wechat' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}>
                    <MessageCircle size={14} />企微
                  </button>
                  <button onClick={() => { setAuthMethod('phone'); setError(''); }} className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition-all ${authMethod === 'phone' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}>
                    <Phone size={14} />手机
                  </button>
                  <button onClick={() => { setAuthMethod('email'); setError(''); }} className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition-all ${authMethod === 'email' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}>
                    <Mail size={14} />邮箱
                  </button>
                </div>
                {authMethod === 'search' && (
                  <div>
                    <label className="block text-sm font-medium mb-1">姓名 / 手机号 / 微信号 / 邮箱</label>
                    <div className="relative">
                      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <input className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="请输入姓名、手机号、微信号或邮箱" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleLogin()} />
                    </div>
                  </div>
                )}
                {authMethod === 'wechat' && (
                  <div>
                    <label className="block text-sm font-medium mb-1">企业微信号</label>
                    <div className="relative">
                      <MessageCircle size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <input className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="请输入企业微信号" value={wechatInput} onChange={e => setWechatInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleWechatLogin()} />
                    </div>
                  </div>
                )}
                {authMethod === 'phone' && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-sm font-medium mb-1">手机号</label>
                      <div className="relative">
                        <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <input className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="请输入手机号" value={phoneInput} onChange={e => setPhoneInput(e.target.value.replace(/\D/g, '').slice(0, 11))} maxLength={11} />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">验证码</label>
                      <input className="w-full border border-border rounded-lg px-3 py-2.5 text-sm tracking-widest text-center focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-mono" placeholder="6位验证码" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} maxLength={6} />
                    </div>
                  </div>
                )}
                {authMethod === 'email' && (
                  <div>
                    <label className="block text-sm font-medium mb-1">邮箱地址</label>
                    <div className="relative">
                      <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <input className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="请输入邮箱" value={magicEmail} onChange={e => setMagicEmail(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleEmailLogin()} />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-medium mb-1">姓名 *</label>
                  <input className="w-full border border-border rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="请输入您的姓名" value={name} onChange={e => setName(e.target.value)} maxLength={20} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">手机号</label>
                  <div className="relative">
                    <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="请输入手机号" value={phone} onChange={e => setPhone(e.target.value)} maxLength={11} />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">微信号</label>
                  <div className="relative">
                    <MessageCircle size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="请输入微信号" value={wechatId} onChange={e => setWechatId(e.target.value)} maxLength={50} />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">邮箱（选填）</label>
                  <div className="relative">
                    <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="请输入邮箱" value={email} onChange={e => setEmail(e.target.value)} maxLength={100} />
                  </div>
                </div>
              </div>
            )}
          </div>
          {error && <div className="text-sm text-red-500 bg-red-50 rounded-lg px-3 py-2">{error}</div>}
          <button onClick={mode === 'login' ? (authMethod === 'wechat' ? handleWechatLogin : authMethod === 'phone' ? handlePhoneLogin : authMethod === 'email' ? handleEmailLogin : handleLogin) : handleRegister} disabled={loginPending} className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
            {mode === 'login' ? (loginPending ? '登录中...' : '登录') : '注册'} <ArrowRight size={16} />
          </button>
          {isFeatureOn('login') && pwGate && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2" data-testid="pw-gate">
              <div className="text-sm font-medium text-left">请输入本机密码</div>
              <div className="text-xs text-muted-foreground text-left">你曾在这台设备上为这个账号设置过密码。</div>
              <input type="password" data-testid="pw-input" value={pwInput} onChange={e => setPwInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') submitPassword(); }} placeholder="本机密码" className="w-full border border-border rounded-lg px-3 py-2 text-sm" />
              {pwError && <div className="text-xs text-red-600 text-left" data-testid="pw-error">{pwError}</div>}
              <div className="flex gap-2">
                <button type="button" onClick={submitPassword} data-testid="pw-submit" className="flex-1 bg-blue-600 text-white rounded-lg py-2 text-sm">验证并进入</button>
                <button type="button" onClick={() => { setPwGate(null); setLoginPending(false); }} className="px-3 rounded-lg border border-border text-sm">返回</button>
              </div>
            </div>
          )}
          {isFeatureOn('login') && !pwGate && mode === 'login' && (
            <div className="space-y-1.5 text-left" data-testid="keep-login">
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" data-testid="keep-check" checked={keepOn} onChange={e => setKeepOn(e.target.checked)} />在这台设备上保持登录</label>
              {keepOn && <select data-testid="keep-select" value={keepChoice} onChange={e => setKeepChoice(e.target.value as KeepChoice)} className="w-full border border-border rounded-lg px-2 py-1.5 text-xs bg-card">{KEEP_OPTIONS.filter(o => o.k !== 'none').map(o => <option key={o.k} value={o.k}>{o.n}</option>)}</select>}
            </div>
          )}
          {mode === 'login' && (
            <p className="text-xs text-center text-muted-foreground">输入姓名、手机号、微信号或邮箱登录，首次使用请先注册</p>
          )}
        </div>
        <p className="text-center text-xs text-muted-foreground/50 mt-6">共 {state.members.length} 名团队成员 · {state.teams.length} 个团队</p>
      </div>
    </div>
  );
}

function AppInner({ loggedIn }: { loggedIn: string }) {
  const { state, dispatch } = useStore();
  const stateRef = useRef(state);
  stateRef.current = state;

  // Handle Web Share Target — other apps sharing content to TBH
  useShareTarget();

  // --- Lightweight hash-based URL routing ---
  // Hash format: #/dashboard, #/goals, #/tasks, etc.
  const PAGE_FROM_HASH = (hash: string): Page => {
    const p = hash.replace(/^#\/?/, '') as Page;
    const valid: Page[] = ['dashboard', 'goals', 'projects', 'tasks', 'insight', 'knowledge', 'admin', 'health', 'privacy', 'biz', 'agents', 'partner', 'help'];
    // 「伙伴」只在优化布局存在：现有布局下打开 #/partner，与打开其他无法识别的地址一样显示工作台
    if (p === 'partner' && getNavLayout() !== 'optimized') return 'dashboard';
    return valid.includes(p) ? p : 'dashboard';
  };
  const [currentPage, setCurrentPage] = useState<Page>(() => PAGE_FROM_HASH(window.location.hash));
  const navigateTo = useCallback((page: Page) => {
    window.location.hash = `#/${page}`;
  }, []);

  // Listen for hash changes (back/forward, URL sharing)
  useEffect(() => {
    const onHashChange = () => setCurrentPage(PAGE_FROM_HASH(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    // Sync initial hash
    if (!window.location.hash || window.location.hash === '#' || window.location.hash === '#/') {
      window.location.hash = '#/dashboard';
    }
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const [showConsent, setShowConsent] = useState(() => {
    try { return !localStorage.getItem('tbh-privacy-consented'); } catch { return true; }
  });

  // Start AI proactive push scan + Automaton once on login
  useEffect(() => {
    startAiPushScan(
      () => stateRef.current.tasks,
      () => stateRef.current.goals,
      () => stateRef.current.currentUser?.id ?? null,
    );
    // Automaton uses the dispatch bridge injected by StoreProvider via setAsyncDispatch
    startAutomaton(
      () => stateRef.current,
      (action: any) => { try { dispatch(action); } catch {} },
    );
    return () => { stopAiPushScan(); stopAutomaton(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn]);

  // Admin/manager default to team view (viewingMemberId = null), set during login
  // Member users default to personal view (viewingMemberId = own ID), set during login

  /**
   * 只对管理员开放的页面（管理中心、整体业务、Agent 协作、帮助与更新说明）。
   * 前三个在「个人聚焦与可见范围」开关打开后才限定管理员；「帮助与更新说明」始终只对管理员开放。
   * 其他角色直接访问地址时只看到一句说明，不加载页面内容，所以不会报错。
   */
  // 自愈：登录状态有效，但内存里的当前登录人还没有恢复出来（保存的数据里缺少它）时，在这里补上。
  // 不补的话，应用会以“没有登录人”的状态运行：权限判断、“我的”范围等功能都会不正常。
  // 只在登录状态和通行凭证都有效时补一次：登录状态已经过期时不能补，否则会与“过期后回到登录页”的检查互相触发、来回不停。
  const healedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!loggedIn || state.currentUser || healedForRef.current === loggedIn) return;
    if (!state.members.some(m => m.id === loggedIn)) return;
    if (!isLoginValid(readLoginState(), isFeatureOn('login')) || !loadTicket()) return;
    healedForRef.current = loggedIn;
    dispatch({ type: 'SET_CURRENT_USER', payload: loggedIn });
  }, [loggedIn, state.currentUser, state.members, dispatch]);

  function adminOnlyPage(page: 'admin' | 'biz' | 'agents' | 'help', pageElement: ReactNode) {
    return canOpenPage(state.currentUser, page) ? pageElement : <AdminOnlyNotice />;
  }

  function renderPage() {
    switch (currentPage) {
      case 'dashboard': return <Dashboard onPageChange={(p: string) => navigateTo(p as Page)} />;
      case 'goals': return <Goals />;
      case 'projects': return <Projects />;
      case 'tasks': return <Tasks />;
      case 'insight': return <Insight />;
      case 'knowledge': return <Knowledge />;
      case 'admin': return adminOnlyPage('admin', <Admin />);
      case 'health': return <Health />;
      case 'privacy': return <PrivacyPage onBack={() => navigateTo('dashboard')} />;
      case 'help': return adminOnlyPage('help', <HelpPage />);
      case 'biz': return adminOnlyPage('biz', <BusinessLoopPage />);
      case 'agents': return adminOnlyPage('agents', <AgentHubPage />);
      // 「伙伴」只在优化布局渲染；现有布局下万一地址是 #/partner，按工作台显示
      case 'partner': return getNavLayout() === 'optimized' ? <Partner /> : <Dashboard onPageChange={(p: string) => navigateTo(p as Page)} />;
      default: return <Dashboard onPageChange={(p: string) => navigateTo(p as Page)} />;
    }
  }

  const currentUser = useMemo(() => state.members.find(m => m.id === loggedIn), [state.members, loggedIn]);

    return (
    <>
      <DegradedBanner />
      {/* 登录后的一条不显眼的提示，例如密码功能暂时不可用、已按原方式登录 */}
      <LoginNoticeBar />
      {showConsent && (
        <Suspense fallback={null}>
          <ConsentDialog
            onAccept={() => setShowConsent(false)}
            onDecline={() => {
              setShowConsent(false);
              // Decline: still allow basic use but log
              console.warn('[Privacy] User declined privacy consent');
            }}
          />
        </Suspense>
      )}
      <Suspense fallback={null}><AssistantBridge /></Suspense>
      <Layout currentPage={currentPage} onPageChange={navigateTo} currentUser={currentUser}>
        <Suspense fallback={<div className="flex items-center justify-center h-64 text-muted-foreground text-sm">加载中...</div>}>
          <PageErrorBoundary key={currentPage} name={navLabel(currentPage)}>
            {renderPage()}
          </PageErrorBoundary>
        </Suspense>
      </Layout>
    </>
  );
}

/** 当前地址是不是供应商链接页面（#/q/随机串）；是的话返回其中的随机串。地址变化时跟着更新 */
function useSupplierShareToken(): string | null {
  const [token, setToken] = useState<string | null>(() => supplierShareTokenFromHash(window.location.hash));
  useEffect(() => {
    const onHashChange = () => setToken(supplierShareTokenFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  return token;
}

import { startThemeRootSync } from '@/hooks/useTheme';
import { setPersonalDataOwner } from '@/lib/assistant/personal';

function App() {
  // Initialize Sentry on first load
  useEffect(() => { initSentry(); }, []);

  // Initialize Capacitor native features (no-op in PWA/browser)
  useEffect(() => { initNativeFeatures(); }, []);

  // SW 更新自愈：版本标记 + 可见性触发 + 控制权变更重载（三层防御）
  // 替代原先单一的 controllerchange 监听，解决"僵尸 SW 锁定旧 bundle"问题
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    initSwUpdateGuard().then((fn) => { cleanup = fn; });
    return () => { cleanup?.(); };
  }, []);

  // D7: Deep link — handle NAVIGATE messages from SW (notificationclick)
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'NAVIGATE' && event.data.url) {
        const url = event.data.url;
        // Convert SW URL to hash-based route: /task/xxx -> #tasks, /goal/xxx -> #goals
        const page = url.includes('/goal') ? 'goals' : url.includes('/project') ? 'projects' : url.includes('/task') ? 'tasks' : null;
        if (page) {
          window.location.hash = `#/${page}`;
          // 还没有登录时先记住通知要打开的页面，登录后仍然进入这个页面，不被「回到工作台」覆盖
          rememberNotifyTarget(`#/${page}`);
          // Dispatch item navigation after a short delay for page to load
          const itemId = url.split('/').pop();
          if (itemId) {
            const itemType = url.includes('/goal') ? 'goal' : url.includes('/project') ? 'project' : 'task';
            setTimeout(() => window.dispatchEvent(new CustomEvent('tbh-nav-item', { detail: { id: itemId, type: itemType } })), 300);
          }
        }
      }
      // Handle notification quick actions (complete / snooze from notification action buttons)
      if (event.data?.type === 'NOTIFICATION_ACTION') {
        const { action, url: actionUrl } = event.data;
        if (action === 'complete' && actionUrl) {
          const taskId = actionUrl.split('/').pop();
          if (taskId) {
            // Dispatch task completion via custom event
            window.dispatchEvent(new CustomEvent('tbh-quick-action', { detail: { action: 'complete', taskId } }));
          }
        }
        // For 'snooze' — navigate to task detail for manual follow-up
        if (action === 'snooze' && actionUrl) {
          const page = actionUrl.includes('/goal') ? 'goals' : actionUrl.includes('/project') ? 'projects' : 'tasks';
          window.location.hash = `#/${page}`;
          rememberNotifyTarget(`#/${page}`);
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, []);

  // 供应商打开链接时：只显示供应商页面，不显示登录页，也不显示登录后的界面。
  // 团队的状态仓库不挂载，所以不会连接云端、下载团队数据，也不会启动需要团队数据的后台任务
  const supplierToken = useSupplierShareToken();

  return supplierToken === null ? (
    <StoreProvider>
      <AppShell />
    </StoreProvider>
  ) : (
    <Suspense fallback={<div className="flex items-center justify-center min-h-screen text-sm text-muted-foreground">正在打开…</div>}>
      <PageErrorBoundary name="供应商链接">
        <SupplierSharePage token={supplierToken} />
      </PageErrorBoundary>
    </Suspense>
  );
}

/** Wrapper inside StoreProvider: handles login state + localStorage migration + store sync */
function AppShell() {
  // Migrate old localStorage key
  useEffect(() => {
    try {
      const oldId = localStorage.getItem('tbh-current-user-id');
      if (oldId && !localStorage.getItem(LOGIN_KEY)) {
        localStorage.setItem(LOGIN_KEY, oldId);
      }
      localStorage.removeItem('tbh-current-user-id');
    } catch {}
  }, []);

  const { state: appState, dispatch } = useStore();
  const currentUserId = appState.currentUser?.id || null;
  // 登录自主：登录状态有本人选择的有效期（不保持 / 1 天 / 7 天 / 30 天）。
  // 应用会从本地数据直接恢复当前用户，所以必须在这里检查是否已过期，到期即退出；功能关闭时保持原来的做法。
  useEffect(() => {
    if (!isFeatureOn('login') || !currentUserId) return;
    const check = () => {
      // 登录状态无效就退出，包括登录状态已经不存在的情况（选择了“不保持”后重新打开、或在这台设备的其他标签页退出了登录）
      const st = readLoginState();
      if (!isLoginValid(st, true)) {
        recordLogoutReason(st ? 'expired' : 'state_missing');
        clearLoginState();
        dispatch({ type: 'SET_CURRENT_USER', payload: null });
      }
    };
    check();
    const timer = setInterval(check, 60000);
    window.addEventListener('focus', check);
    return () => { clearInterval(timer); window.removeEventListener('focus', check); };
  }, [currentUserId, dispatch]);
  // 登录自主开启时，登录状态可能在会话存储里（「不保持」），所以从统一的位置读取
  // 应用启动时就把主题和施耐德2027 的图层写到页面根元素上，不依赖界面上是否显示了某个组件
  useEffect(() => startThemeRootSync(), []);
  // 以前「管理员查看成员界面」留在本机的记录已经不再需要，打开应用时清除
  useEffect(() => { clearLegacyMemberViews(); }, []);
  // 向浏览器申请「持久存储」：Chromium 内核的浏览器会因此不在磁盘空间紧张时自动清理本机存储（登录状态、设置都保存在这里）。
  // Safari 等不支持的浏览器没有影响。
  useEffect(() => {
    try {
      void Promise.resolve().then(() => navigator.storage.persist()).catch(() => { /* 不支持或被拒绝时忽略 */ });
    } catch { /* 不支持时忽略 */ }
  }, []);
  const [loggedIn, setLoggedIn] = useState<string | null>(() => { try { return isFeatureOn('login') ? (readLoginState()?.userId ?? null) : localStorage.getItem(LOGIN_KEY); } catch { return null; } });
  // 成长值、待处理清单等个人数据按账号保存：登录、切换用户、退出登录时更新归属。
  // 在渲染时直接设置，不放进副作用：这样同一次渲染里读取个人数据的面板就能读到本人名下的数据，
  // 不会出现「刚登录时清单是空的，要等下一次刷新才出来」的情况
  setPersonalDataOwner(loggedIn);
  // 每次界面提交完成后再设置一次作为保险：即使某次渲染被放弃，归属也会与已显示的界面保持一致
  useEffect(() => { setPersonalDataOwner(loggedIn); }, [loggedIn]);

  // Sync loggedIn with store: when currentUser changes (e.g. logout, or switching users), update localStorage + loggedIn
  // 注意：应用刚启动、内存里还没有恢复出登录人时，currentUserId 也是空的。这时不能清除登录标识，
  // 否则登录页还没来得及恢复登录，标识就先被清掉了（结果就是每次打开都要重新登录）。
  // 只有“之前有登录人、后来变成没有”（也就是退出登录）时才清除。
  const hadUserRef = useRef(false);
  useEffect(() => {
    if (currentUserId) {
      hadUserRef.current = true;
      // 选择「不保持」时，登录标识只写入会话存储，并清掉本地存储里的旧标识，保证关闭浏览器后即退出
      const sessionOnly = isFeatureOn('login') && getKeepChoice() === 'none';
      try {
        (sessionOnly ? sessionStorage : localStorage).setItem(LOGIN_KEY, currentUserId);
        (sessionOnly ? localStorage : sessionStorage).removeItem(LOGIN_KEY);
      } catch {}
    } else if (hadUserRef.current) {
      hadUserRef.current = false;
      try { localStorage.removeItem(LOGIN_KEY); sessionStorage.removeItem(LOGIN_KEY); } catch {}
    }
    setLoggedIn(currentUserId);
  }, [currentUserId]);

  // 恢复登录状态时的检查：本机没有有效的通行凭证（例如更新到需要凭证的版本之后、凭证已经过期），按已退出登录处理：
  // 清除登录状态、回到登录页，重新登录时会取得新的凭证。只在恢复登录状态（登录的成员变化）时检查一次。
  const ticketValid = useMemo(() => loggedIn === null || loadTicket() !== null, [loggedIn]);
  useEffect(() => {
    if (ticketValid) return;
    recordLogoutReason('ticket_missing');
    clearLoginState();
    dispatch({ type: 'SET_CURRENT_USER', payload: null });
    setLoggedIn(null);
  }, [ticketValid, dispatch]);

  // 账号密码（所有设备一致）：刚在登录页完成登录的成员，账号密码已经在登录流程里处理过，进入应用时不再重复检查；
  // 刷新页面恢复登录状态的不带这个标记，进入应用前由 SessionPasswordGate 检查是否还没有设置密码
  const [passwordHandled, setPasswordHandled] = useState<string | null>(null);
  const signedInMember = loggedIn ? appState.members.find(m => m.id === loggedIn) : undefined;

  if (!loggedIn || !ticketValid) {
    return <LoginScreen onLogin={(id, handled) => { setPasswordHandled(handled ? id : null); setLoggedIn(id); }} />;
  }
  return (
    <SessionPasswordGate
      userId={loggedIn}
      role={signedInMember?.role}
      memberName={signedInMember?.name}
      handled={passwordHandled === loggedIn}
      onPassed={() => setPasswordHandled(null)}
    >
      {() => (
        <FeatureFlagProvider teamId={appState.currentTeamId}>
          <AppInner loggedIn={loggedIn} />
        </FeatureFlagProvider>
      )}
    </SessionPasswordGate>
  );
}

export default App;
