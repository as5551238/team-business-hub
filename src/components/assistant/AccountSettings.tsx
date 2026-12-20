/**
 * 「账号与登录」设置（登录自主）
 *
 * - 登录方式：免密（原来的做法），或为本机设置密码（可修改、可取消）。
 * - 自动登录：不保持（关闭浏览器后即退出）、1 天、7 天、30 天。
 * - 退出登录。
 * 只在「登录自主」开关打开时显示；放在每位成员都能打开的「隐私与设置」里。
 */
import { useState } from 'react';
import { downloadPersonalBackup, importPersonalData } from '@/lib/assistant/personalBackup';
import { useStore } from '@/store/useStore';
import { isFeatureOn, useAssistantFeatures } from '@/lib/assistant/core';
import { KEEP_OPTIONS, getKeepChoice, applyKeepChoice, hasDevicePassword, setDevicePassword, clearDevicePassword, clearLoginState, recordLogoutReason, passwordProblem, type KeepChoice } from '@/lib/assistant/loginPrefs';
import { discardTicket } from '@/lib/appTicket';
import { refreshSupabaseHeaders } from '@/supabase/client';

export function AccountSettings({ onLogout }: { onLogout?: () => void }) {
  const { state, dispatch } = useStore();
  const [, bump] = useState(0);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const user = state.currentUser;
  if (!isFeatureOn('login') || !user) return null;
  const uid = user.id;
    const hasPw = hasDevicePassword(uid);
  const keep = getKeepChoice();

  async function save() {
    const problem = passwordProblem(pw);
    if (problem) { setMsg(problem); return; }
    setBusy(true); setMsg('');
    try { await setDevicePassword(uid, pw); setPw(''); setMsg(hasPw ? '本机密码已修改' : '已设置本机密码，下次登录需要输入'); }
    catch (e) { setMsg(e instanceof Error ? e.message : '设置失败，请重试'); }
    setBusy(false); bump(v => v + 1);
  }
  function remove() { clearDevicePassword(uid); setMsg('已取消本机密码，恢复免密登录'); bump(v => v + 1); }
  // 退出登录：作废并清除本机的通行凭证（作废失败也没有关系），之后的请求不再带上它；再清除登录状态
  function logout() { try { recordLogoutReason('explicit'); } catch {} try { discardTicket(); } catch {} try { refreshSupabaseHeaders(); } catch {} clearLoginState(); dispatch({ type: 'SET_CURRENT_USER', payload: null }); onLogout?.(); }

  return (
    <div className="space-y-3" data-testid="account-settings">
      <div className="text-sm font-semibold">账号与登录</div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span>登录方式：</span>
        <span className="px-1.5 rounded" style={{ background: hasPw ? '#ede9fe' : '#f1f5f9', color: hasPw ? '#6d28d9' : '#475569' }}>{hasPw ? '本机密码' : '免密'}</span>
        <input type="password" data-testid="account-pw-input" value={pw} onChange={e => setPw(e.target.value)} placeholder={hasPw ? '输入新密码' : '设置密码（至少 4 位）'} className="min-h-[44px] md:min-h-0 border border-border rounded-lg px-2 py-1 text-xs w-44" autoComplete="new-password" />
        <button className="min-h-[44px] md:min-h-0 text-xs px-3 py-1 rounded-lg text-white disabled:opacity-50" style={{ background: '#1e40af' }} data-testid="account-pw-save" disabled={busy || !pw} onClick={save}>{hasPw ? '修改密码' : '设置密码'}</button>
        {hasPw && <button className="text-xs px-3 py-1 rounded-lg border border-border" data-testid="account-pw-clear" onClick={remove}>取消本机密码</button>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span>在这台设备上自动登录：</span>
        <select data-testid="account-keep" value={keep} onChange={e => { applyKeepChoice(e.target.value as KeepChoice); bump(v => v + 1); }} className="min-h-[44px] md:min-h-0 border border-border rounded-lg px-2 py-1 text-xs bg-card">
          {KEEP_OPTIONS.map(o => <option key={o.k} value={o.k}>{o.n}</option>)}
        </select>
      </div>
      <div className="text-xs rounded-lg p-2" style={{ background: '#fffbeb', color: '#92400e' }}>
        本机密码只对这台设备的浏览器有效：换一台设备，或者清除浏览器数据后，需要重新设置；它也不能阻止别人用别的设备输入你的姓名进入。
        它能防止同一台电脑上的误入，但挡不住懂技术的人。共用电脑建议设置密码，并选择「不保持」。要让所有设备一致，需要接入扫码或验证码登录（后续阶段）。
      </div>
      {msg && <div className="text-xs" style={{ color: '#047857' }} data-testid="account-msg">{msg}</div>}
      <div><button className="min-h-[44px] md:min-h-0 text-xs px-3 py-1 rounded-lg border border-border" data-testid="account-logout" onClick={logout}>退出登录</button></div>
      {isFeatureOn('teamBackup') && (
        <div className="space-y-2 pt-2 border-t border-border" data-testid="personal-backup">
          <div className="text-sm font-semibold">我的成长数据备份</div>
          <div className="text-xs text-muted-foreground">成长值、做成的事、个人目标、习惯打卡等只保存在这台设备上。换设备时先在这里导出一份，再到新设备上导入。</div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="text-xs px-3 py-1.5 rounded-lg border border-border min-h-[44px] md:min-h-[36px] cursor-pointer" data-testid="personal-backup-export" onClick={() => { downloadPersonalBackup(uid); setMsg('已导出我的成长数据备份'); bump(v => v + 1); }}>导出备份</button>
            <label className="text-xs px-3 py-1.5 rounded-lg border border-border min-h-[36px] inline-flex items-center cursor-pointer">
              导入备份
              <input type="file" accept="application/json,.json" className="hidden" data-testid="personal-backup-import" onChange={async e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                // 导入会覆盖这台设备上本人现有的成长数据，且不能撤销：先确认，并自动先导出一份当前数据
                if (!window.confirm('导入会用备份文件里的内容覆盖这台设备上你现在的成长数据（成长值、做成的事、个人目标、习惯打卡等）。导入前会先自动导出一份当前数据。确定要导入吗？')) return;
                downloadPersonalBackup(uid);
                const result = importPersonalData(await file.text(), uid);
                setMsg(result.ok ? `已导入 ${result.imported} 项成长数据${result.skipped ? `，跳过 ${result.skipped} 项` : ''}` : result.error || '导入失败');
                bump(v => v + 1);
                if (result.ok && result.imported) { try { window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); } catch { /* 忽略 */ } }
              }} />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

/** 放在「隐私与设置」里的区块；新增功能关闭时不显示 */
export function AccountSettingsSection() {
  const { master } = useAssistantFeatures();
  if (!master || !isFeatureOn('login')) return null;
  return <div className="mb-6" data-testid="account-settings-section"><AccountSettings /></div>;
}
