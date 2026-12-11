/**
 * 账号密码（所有设备一致）的几块界面：
 * - PasswordStep：登录时的「设置登录密码」和「请输入登录密码」；也用于管理员输入自己的管理密码。
 * - SessionPasswordGate：已经保持登录的人打开应用时，需要密码但还没有设置的，先设置再进入。
 * - AdminPasswordStep：管理员在团队页设置或修改自己的管理密码。
 * - LoginNoticeBar：登录后显示的一条不显眼的提示（例如密码功能暂时不可用，已按原方式登录）。
 * 开关关闭时，不检查成员是否设置了密码，这些界面也不会主动出现；
 * 但云端要求核对密码才肯发给通行凭证时（例如设置了管理密码的管理员），仍然会显示「请输入密码」。
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  PASSWORD_MAX_LENGTH, PASSWORD_SAVE_FAILED_NOTICE, PASSWORD_UNAVAILABLE_NOTICE,
  checkPassword, hasPasswordChecked, markPasswordChecked, passwordProblem, passwordRequired, savePassword, fetchPasswordStatus,
} from '@/lib/accountPassword';

/* ================= 登录后的提示 ================= */

let noticeText: string | null = null;
const noticeListeners = new Set<() => void>();
function subscribeNotice(listener: () => void): () => void { noticeListeners.add(listener); return () => { noticeListeners.delete(listener); }; }
function readNotice(): string | null { return noticeText; }
/** 显示（或清除）一条与登录有关的提示 */
export function setLoginNotice(text: string | null): void { noticeText = text; noticeListeners.forEach(l => l()); }

const NOTICE_MS = 8000;
export function LoginNoticeBar() {
  const text = useSyncExternalStore(subscribeNotice, readNotice, readNotice);
  useEffect(() => {
    if (!text) return;
    const timer = setTimeout(() => setLoginNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  if (!text) return null;
  // 手机端底部有导航栏（56 像素，另加刘海屏的安全区），提示放在导航栏上方；电脑端放在右下方
  return (
    <div
      role="status"
      data-testid="login-notice"
      className="fixed left-1/2 -translate-x-1/2 md:left-auto md:right-4 md:translate-x-0 z-50 flex items-center gap-2 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-card/95 px-4 py-1.5 text-xs text-muted-foreground shadow-md bottom-[calc(4rem_+_env(safe-area-inset-bottom,0px))] md:bottom-4"
    >
      <span>{text}</span>
      <button type="button" data-testid="login-notice-close" onClick={() => setLoginNotice(null)} className="min-h-[36px] px-2 text-foreground hover:text-primary">知道了</button>
    </div>
  );
}

/* ================= 全屏卡片（与登录页同一风格） ================= */

/**
 * cover 为 true 时盖在整个页面上面（用在应用里面的界面，例如管理员的管理密码）；
 * 否则占满整个窗口（用在还没有进入应用的时候）
 */
function Shell({ title, subtitle, testId, cover, children }: { title: string; subtitle?: string; testId: string; cover?: boolean; children: ReactNode }) {
  return (
    <div className={`${cover ? 'fixed inset-0 z-50 overflow-y-auto' : 'min-h-screen'} bg-gradient-to-br from-blue-50 via-white to-indigo-50 flex items-center justify-center p-4`} data-testid={testId}>
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary text-primary-foreground text-2xl font-bold mb-4 shadow-lg">TB</div>
          <h1 className="text-2xl font-bold text-foreground">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
        </div>
        <div className="bg-card rounded-2xl shadow-xl border border-border p-6 space-y-5">{children}</div>
      </div>
    </div>
  );
}

/* ================= 设置密码 / 输入密码 ================= */

export type PasswordStepMode = 'setup' | 'enter';

interface PasswordStepProps {
  mode: PasswordStepMode;
  userId: string;
  memberName?: string;
  /**
   * 管理员输入自己的管理密码（云端要求核对它才发给通行凭证）。
   * 这时界面上的文字写「管理密码」；管理员现在没有管理密码时不需要输入，也不会转到设置密码。
   */
  forAdmin?: boolean;
  /**
   * 密码已经设置，或者输入的密码正确：可以继续。
   * 参数是输入的密码（设置时是刚设置的新密码），调用方取得通行凭证时要把它交给云端核对。
   */
  onPass: (password: string) => void;
  /**
   * 这一步没有完成，但原因不在成员输入的密码上（云端找不到这位成员、云端调用不可用等）：
   * 不拦截，由调用方按原来的方式继续。提示文字由这里负责显示。
   * 参数是已经输入的密码（没有输入时是空字符串），由调用方决定要不要带着它继续。
   */
  onSkip: (password: string) => void;
  /** 返回上一步：「输入密码」时回到登录页换一个账号；「设置登录密码」时不强迫设置 */
  onBack?: () => void;
  /** 返回按钮上的文字，不传时是「返回」 */
  backLabel?: string;
}

const inputCls = 'w-full border border-border rounded-lg px-3 py-2.5 text-sm min-h-[36px] focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary';
const submitCls = 'w-full min-h-[36px] bg-primary text-primary-foreground rounded-lg py-2.5 text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const backCls = 'w-full min-h-[36px] rounded-lg border border-border py-2 text-sm hover:bg-muted';
const errorCls = 'text-sm text-red-500 bg-red-50 rounded-lg px-3 py-2 text-left';

export function PasswordStep({ mode, userId, memberName, forAdmin = false, onPass, onSkip, onBack, backLabel }: PasswordStepProps) {
  const [view, setView] = useState<PasswordStepMode>(mode);
  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  async function submit() {
    if (busy) return;
    setError('');
    if (view === 'setup') {
      const problem = passwordProblem(password);
      if (problem) { setError(problem); return; }
      if (password !== confirmPwd) { setError('两次输入的密码不一致'); return; }
    } else if (!password) {
      setError(forAdmin ? '请输入管理密码' : '请输入登录密码');
      return;
    }
    setBusy(true);
    const result = view === 'setup' ? await savePassword(userId, password) : await checkPassword(userId, password);
    if (!alive.current) return;
    setBusy(false);
    if (result.kind === 'ok') { onPass(password); return; }
    if (view === 'setup') {
      // 只有密码本身的问题才请成员修改
      if (result.kind === 'bad_password') { setError(passwordProblem(password) || `密码需为 6 到 ${PASSWORD_MAX_LENGTH} 位`); return; }
      // 设置密码时不需要旧密码；云端仍要求旧密码，说明这位成员已经有密码了（例如刚在别的设备上设置过）
      if (result.kind === 'old_password_wrong') { setError('这位成员已经设置了登录密码，请刷新页面后输入密码登录'); return; }
      // 其余的失败（云端找不到这位成员，例如刚注册、记录还没有同步；云端调用不可用等）都不是密码的问题，
      // 不能把人挡在外面：不拦截，按原来的方式继续，并提示下次还会再提醒
      setLoginNotice(PASSWORD_SAVE_FAILED_NOTICE);
      onSkip(password);
      return;
    }
    if (result.kind === 'unavailable') { setLoginNotice(PASSWORD_UNAVAILABLE_NOTICE); onSkip(password); return; }
    if (result.kind === 'none') {
      // 管理员现在没有管理密码（例如刚被清除）：不需要输入，也不用设置，直接继续
      if (forAdmin) { onPass(''); return; }
      // 这位成员现在没有密码（例如刚被管理员重置）：转到设置密码
      setNotice('登录密码已被重置，请重新设置');
      setPassword('');
      setView('setup');
      return;
    }
    setError(result.kind === 'locked' ? `尝试次数过多，请 ${result.waitSeconds} 秒后再试` : '密码不正确');
  }

  const setup = view === 'setup';
  const passwordName = forAdmin ? '管理密码' : '登录密码';
  return (
    <Shell
      testId="acct-step"
      title={setup ? '设置登录密码' : `请输入${passwordName}`}
      subtitle={memberName || undefined}
    >
      {setup && (
        <div className="text-sm text-muted-foreground text-left space-y-1" data-testid="acct-setup-note">
          <p>从 12 月 14 日起，登录需要输入密码。</p>
          <p>这个密码在所有设备上通用，请牢记。</p>
          <p>在你设置密码之前，别人也能用你的姓名登录，并替你设置密码。请尽快设置好自己的密码。</p>
        </div>
      )}
      {notice && <div className="text-sm text-amber-700 bg-amber-50 rounded-lg px-3 py-2 text-left" data-testid="acct-notice">{notice}</div>}
      <div>
        <label htmlFor="acct-password" className="block text-sm font-medium mb-1 text-left">{setup ? '登录密码（6 到 64 位）' : passwordName}</label>
        <input
          id="acct-password"
          type="password"
          data-testid="acct-password"
          autoComplete={setup ? 'new-password' : 'current-password'}
          className={inputCls}
          placeholder={setup ? '请输入密码' : `请输入${passwordName}`}
          value={password}
          onChange={e => setPassword(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit(); }}
        />
      </div>
      {setup && (
        <div>
          <label htmlFor="acct-confirm" className="block text-sm font-medium mb-1 text-left">再输入一次</label>
          <input
            id="acct-confirm"
            type="password"
            data-testid="acct-confirm"
            autoComplete="new-password"
            className={inputCls}
            placeholder="请再次输入密码"
            value={confirmPwd}
            onChange={e => setConfirmPwd(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') submit(); }}
          />
        </div>
      )}
      {error && <div className={errorCls} role="alert" data-testid="acct-error">{error}</div>}
      <button type="button" data-testid="acct-submit" disabled={busy} onClick={submit} className={submitCls}>
        {busy ? '处理中...' : setup ? '设置并继续' : '验证并进入'}
      </button>
      {onBack && (
        <button type="button" data-testid="acct-back" onClick={onBack} className={backCls}>
          {backLabel ?? '返回'}
        </button>
      )}
    </Shell>
  );
}

/* ================= 管理员的管理密码 ================= */

interface AdminPasswordStepProps {
  /** 管理员本人的成员编号，管理密码保存在这个编号下面 */
  userId: string;
  memberName?: string;
  /** 是否已经设置过管理密码；null 表示暂时查不到，这时不能设置，只能稍后再试 */
  hasPassword: boolean | null;
  /** 保存成功 */
  onSaved: () => void;
  /** 回到团队页 */
  onBack: () => void;
}

/**
 * 管理员设置或修改自己的管理密码。管理密码用于重置成员密码；设置之后，管理员登录时也要输入它
 * （取得通行凭证时云端要核对它）。没有设置时，管理员登录不需要密码。
 * 这里保存不成功时不能像登录时那样跳过（没有管理密码就不能重置成员密码），所以只说明原因，请管理员稍后再试。
 */
export function AdminPasswordStep({ userId, memberName, hasPassword, onSaved, onBack }: AdminPasswordStepProps) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  async function submit() {
    if (busy || hasPassword === null) return;
    setError('');
    if (hasPassword && !current) { setError('请输入当前的管理密码'); return; }
    const problem = passwordProblem(password);
    if (problem) { setError(problem); return; }
    if (password !== confirmPwd) { setError('两次输入的密码不一致'); return; }
    setBusy(true);
    const result = await savePassword(userId, password, hasPassword ? current : undefined);
    if (!alive.current) return;
    setBusy(false);
    setCurrent('');
    if (result.kind === 'ok') { onSaved(); return; }
    setError(
      result.kind === 'bad_password' ? (passwordProblem(password) || `密码需为 6 到 ${PASSWORD_MAX_LENGTH} 位`)
        : result.kind === 'old_password_wrong' ? '当前的管理密码不正确'
          : result.kind === 'locked' ? `管理密码输错次数过多，请 ${result.waitSeconds} 秒后再试`
            : '暂时无法保存管理密码，请稍后再试',
    );
  }

  const changing = hasPassword === true;
  return (
    <Shell testId="admin-password-step" cover title={changing ? '修改管理密码' : '设置管理密码'} subtitle={memberName || undefined}>
      <p className="text-sm text-muted-foreground text-left" data-testid="admin-password-note">管理密码只用于重置成员密码，管理员登录时不需要密码。设置管理密码之后，登录时也要输入它。</p>
      {hasPassword === null ? (
        <>
          <div className={errorCls} role="alert">暂时无法确认你是否已经设置管理密码，请稍后再试</div>
          <button type="button" data-testid="admin-password-back" onClick={onBack} className={backCls}>返回</button>
        </>
      ) : (
        <>
          {changing && (
            <div>
              <label htmlFor="admin-password-current" className="block text-sm font-medium mb-1 text-left">当前的管理密码</label>
              <input
                id="admin-password-current"
                type="password"
                data-testid="admin-password-current"
                autoComplete="current-password"
                className={inputCls}
                placeholder="请输入当前的管理密码"
                value={current}
                onChange={e => setCurrent(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') submit(); }}
              />
            </div>
          )}
          <div>
            <label htmlFor="admin-password-new" className="block text-sm font-medium mb-1 text-left">{changing ? '新的管理密码（6 到 64 位）' : '管理密码（6 到 64 位）'}</label>
            <input
              id="admin-password-new"
              type="password"
              data-testid="admin-password-new"
              autoComplete="new-password"
              className={inputCls}
              placeholder="请输入密码"
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') submit(); }}
            />
          </div>
          <div>
            <label htmlFor="admin-password-confirm" className="block text-sm font-medium mb-1 text-left">再输入一次</label>
            <input
              id="admin-password-confirm"
              type="password"
              data-testid="admin-password-confirm"
              autoComplete="new-password"
              className={inputCls}
              placeholder="请再次输入密码"
              value={confirmPwd}
              onChange={e => setConfirmPwd(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') submit(); }}
            />
          </div>
          {error && <div className={errorCls} role="alert" data-testid="admin-password-error">{error}</div>}
          <button type="button" data-testid="admin-password-submit" disabled={busy} onClick={submit} className={submitCls}>
            {busy ? '处理中...' : '保存'}
          </button>
          <button type="button" data-testid="admin-password-back" onClick={onBack} className={backCls}>返回</button>
        </>
      )}
    </Shell>
  );
}

/* ================= 恢复登录状态时的检查 ================= */

interface SessionPasswordGateProps {
  /** 当前登录的成员 */
  userId: string;
  role?: string | null;
  memberName?: string;
  /** 刚才在登录页已经处理过账号密码：不再检查 */
  handled: boolean;
  /** 可以进入应用时调用一次 */
  onPassed: () => void;
  /** 可以进入应用时才渲染的内容 */
  children: () => ReactNode;
}

/**
 * 刷新页面后直接进入应用的人不经过登录页。从需要密码的那天起，如果这位成员还没有设置密码，
 * 先显示「设置登录密码」，设置成功后再进入应用；也可以选「稍后再说」先进入，下次打开时再提醒。
 * 已经设置的、管理员、开关关闭的、调用不可用的，都直接进入。
 * 已设置密码的人不需要在每次打开时重新输入。
 * 云端确认「已设置密码」后，本机会记下这位成员已经核对过，以后打开应用不再查询、直接进入。
 * 应用只在检查通过后才渲染，检查期间应用还没有启动。
 */
export function SessionPasswordGate({ userId, role, memberName, handled, onPassed, children }: SessionPasswordGateProps) {
  // 向云端查询得到的结论，只对查询时那位成员有效；换了成员（例如切换用户）要重新查询
  const [result, setResult] = useState<{ userId: string; stage: 'setup' | 'pass' } | null>(null);
  const startedFor = useRef<string | null>(null);
  const passedRef = useRef(onPassed);
  passedRef.current = onPassed;

  const own = result && result.userId === userId ? result.stage : null;
  // 本机记着这位成员已经核对过密码：不再等云端回答，直接进入
  const checked = handled || !passwordRequired({ role }) || hasPasswordChecked(userId);
  const stage: 'checking' | 'setup' | 'pass' = checked ? 'pass' : own ?? 'checking';

  useEffect(() => {
    // 登录流程里已经处理过：记下结论，标记清除后也不需要再查
    if (handled) { if (own !== 'pass') setResult({ userId, stage: 'pass' }); return; }
    if (stage !== 'checking' || startedFor.current === userId) return;
    startedFor.current = userId;
    fetchPasswordStatus(userId).then(status => {
      // 结论只取决于这位成员，期间界面重新渲染过也仍然有效。已设置密码或者调用不可用：直接进入
      if (status.kind === 'set') markPasswordChecked(userId);
      setResult({ userId, stage: status.kind === 'none' ? 'setup' : 'pass' });
    });
  }, [handled, own, stage, userId]);

  useEffect(() => { if (stage === 'pass') passedRef.current(); }, [stage]);

  if (stage === 'checking') {
    return <Shell testId="acct-checking" title="正在进入"><p className="text-sm text-muted-foreground text-center">正在检查登录密码...</p></Shell>;
  }
  if (stage === 'setup') {
    const pass = () => setResult({ userId, stage: 'pass' });
    // 这一步不强迫设置：保存不了、或者选择稍后再说，都先进入应用
    return <PasswordStep mode="setup" userId={userId} memberName={memberName} onPass={pass} onSkip={pass} onBack={pass} backLabel="稍后再说" />;
  }
  return <>{children()}</>;
}
