/**
 * 管理中心「团队原则」里的「恢复被云端覆盖的内容」（2026-12-19）：
 * 有可以恢复的备份时才显示；恢复会保存到团队，所以先请管理员确认，取消时不恢复。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { getPrinciples, savePrinciples } from '@/lib/assistant/agents';
import { restoreLocalBackup, TEAM_DATA_LOCAL_KEY } from '@/lib/assistant/teamCloud';

vi.mock('@/supabase/client', () => ({ getSupabaseClient: () => null }));

import { PrinciplesSection } from './AssistantAdmin';

const CUSTOM = [{ id: 'p1', title: '管理员自定义的原则', desc: '说明' }];
const CURRENT = [{ id: 'p2', title: '云端同步来的原则', desc: '说明' }];

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('teamMemory', true);
  savePrinciples(CUSTOM);
  // 同步时用云端内容覆盖了本机，覆盖前留了一份备份
  localStorage.setItem('tbh-team-data-local-backup:principles:1', JSON.stringify(CUSTOM));
  savePrinciples(CURRENT);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('管理中心：恢复被云端覆盖的内容', () => {
  it('有可以恢复的备份时显示入口，并写明是哪一类内容', () => {
    render(<PrinciplesSection bare />);
    expect(screen.getByTestId('team-data-restore').textContent).toContain('团队原则');
    expect(screen.getByTestId('team-data-restore-button').textContent).toBe('恢复被云端覆盖的内容');
  });

  it('没有可以恢复的备份时不显示入口', () => {
    localStorage.removeItem('tbh-team-data-local-backup:principles:1');
    render(<PrinciplesSection bare />);
    expect(screen.queryByTestId('team-data-restore')).toBeNull();
  });

  it('恢复会保存到团队：先请管理员确认；取消时不恢复', () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<PrinciplesSection bare />);
    fireEvent.click(screen.getByTestId('team-data-restore-button'));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(String(confirmSpy.mock.calls[0][0])).toContain('保存到团队');
    expect(getPrinciples()[0].id).toBe('p2');
    expect(screen.queryByTestId('team-data-restore-result')).toBeNull();
  });

  it('确认后恢复到上一个版本，页面上跟着更新，并说明可以继续往前找', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<PrinciplesSection bare />);
    fireEvent.click(screen.getByTestId('team-data-restore-button'));
    expect(JSON.parse(localStorage.getItem(TEAM_DATA_LOCAL_KEY.principles) || '[]')[0].id).toBe('p1');
    expect((screen.getByLabelText('原则1标题') as HTMLInputElement).value).toBe('管理员自定义的原则');
    expect(screen.getByTestId('team-data-restore-result').textContent).toContain('已恢复到上一个版本');
    expect(screen.getByTestId('team-data-restore-result').textContent).toContain('再点一次继续往前找');
  });

  it('恢复函数本身：有可以恢复的内容时返回 true，没有时返回 false', () => {
    expect(restoreLocalBackup('principles', { upload: false })).toBe(true);
    expect(getPrinciples()[0].id).toBe('p1');
    expect(restoreLocalBackup('principles', { upload: false })).toBe(false);
  });
});
