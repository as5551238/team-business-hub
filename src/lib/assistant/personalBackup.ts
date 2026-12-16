/**
 * TBH · 个人成长数据的导出与导入
 *
 * 成长值、做成的事、与伙伴的对话次数、个人目标、习惯打卡、倒计时、提醒这些数据只保存在本人设备上，按成员分开存放。
 * 换设备时可以在这里导出一份备份文件，再到新设备上导入。文件里只有本人编号对应的数据，不包含其他人的。
 */
import { PERSONAL_PREFIX } from '@/lib/personalSpace';

export const PERSONAL_BACKUP_KIND = 'tbh-personal-backup';
export const PERSONAL_BACKUP_VERSION = 1;
/** 「成员编号:成长值」这类按成员分开保存的数据 */
const PER_MEMBER_PREFIXES = ['tbh-growth', 'tbh-wins', 'tbh-partner-talks'] as const;
/** tbh-personal-{类别}-{成员编号} 形式的数据 */
const PERSONAL_NAMES = ['goals', 'habits', 'countdowns', 'nudge'] as const;

export interface PersonalBackup {
  kind: typeof PERSONAL_BACKUP_KIND;
  v: number;
  memberId: string;
  exportedAt: string;
  /** 本机存储的键名 → 内容（文字） */
  items: Record<string, string>;
}

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** 某位成员的个人数据在本机使用的全部键名 */
export function personalKeysOf(memberId: string): string[] {
  if (!memberId) return [];
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i) as string;
    if (PER_MEMBER_PREFIXES.some(p => key === `${p}:${memberId}`)) keys.push(key);
    else if (PERSONAL_NAMES.some(n => key === `${PERSONAL_PREFIX}${n}-${memberId}`)) keys.push(key);
  }
  return keys.sort();
}

/** 导出某位成员的个人数据 */
export function exportPersonalData(memberId: string, now: Date = new Date()): PersonalBackup {
  const items: Record<string, string> = {};
  for (const key of personalKeysOf(memberId)) { const v = read(key); if (v !== null) items[key] = v; }
  return { kind: PERSONAL_BACKUP_KIND, v: PERSONAL_BACKUP_VERSION, memberId, exportedAt: now.toISOString(), items };
}

/** 把导出的内容变成可下载的文件 */
export function downloadPersonalBackup(memberId: string, now: Date = new Date()): string | null {
  if (typeof document === 'undefined') return null;
  const backup = exportPersonalData(memberId, now);
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const day = now.toISOString().slice(0, 10);
  a.href = url;
  a.download = `tbh-个人成长备份-${day}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return a.download;
}

export interface PersonalImportResult { ok: boolean; error?: string; imported: number; skipped: number }

/**
 * 导入备份：只接受本格式的文件；备份里的数据按「当前登录人」重新存放（换账号或换设备后都能导入），
 * 只覆盖个人成长相关的数据，不碰其他内容。内容不是合法 JSON 的条目跳过。
 */
export function importPersonalData(text: string, currentMemberId: string): PersonalImportResult {
  let backup: unknown;
  try { backup = JSON.parse(text); } catch { return { ok: false, error: '这个文件不是有效的备份文件', imported: 0, skipped: 0 }; }
  if (!backup || typeof backup !== 'object') return { ok: false, error: '这个文件不是有效的备份文件', imported: 0, skipped: 0 };
  const b = backup as Partial<PersonalBackup>;
  if (b.kind !== PERSONAL_BACKUP_KIND || typeof b.memberId !== 'string' || !b.items || typeof b.items !== 'object') {
    return { ok: false, error: '这个文件不是 TBH 导出的个人成长备份', imported: 0, skipped: 0 };
  }
  if (!currentMemberId) return { ok: false, error: '请先登录再导入', imported: 0, skipped: 0 };
  let imported = 0;
  let skipped = 0;
  for (const [key, value] of Object.entries(b.items)) {
    if (typeof value !== 'string') { skipped++; continue; }
    // 只认备份里属于导出人自己的键，并把成员编号换成当前登录人
    const perMember = PER_MEMBER_PREFIXES.find(p => key === `${p}:${b.memberId}`);
    const personal = PERSONAL_NAMES.find(n => key === `${PERSONAL_PREFIX}${n}-${b.memberId}`);
    if (!perMember && !personal) { skipped++; continue; }
    try {
      JSON.parse(value);
      localStorage.setItem(perMember ? `${perMember}:${currentMemberId}` : `${PERSONAL_PREFIX}${personal}-${currentMemberId}`, value);
      imported++;
    } catch { skipped++; }
  }
  return { ok: true, imported, skipped };
}
