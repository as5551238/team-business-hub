/**
 * 隐私同意弹窗（首次使用时的第一个弹窗）
 *
 * 登录提速：同意隐私声明后直接进入应用，同时把两处新手引导记为已完成，不再接着弹出新手引导。
 * 不同意时不做任何标记；隐私同意本身保留（合规要求）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ConsentDialog } from './PrivacyPage';

const CONSENT_KEY = 'tbh-privacy-consented';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('隐私同意弹窗', () => {
  it('首次使用时显示欢迎说明和两个按钮', () => {
    render(<ConsentDialog onAccept={() => {}} onDecline={() => {}} />);
    expect(screen.getByText('欢迎来到团队业务中台')).toBeTruthy();
    expect(screen.getByRole('button', { name: '我已阅读并同意' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '不同意' })).toBeTruthy();
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull();
  });

  it('点「我已阅读并同意」：记下同意，两处新手引导记为已完成，并关闭弹窗', () => {
    const onAccept = vi.fn();
    render(<ConsentDialog onAccept={onAccept} onDecline={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '我已阅读并同意' }));
    expect(localStorage.getItem(CONSENT_KEY)).toBeTruthy();
    expect(localStorage.getItem('tbh-onboarded')).toBe('true');
    expect(localStorage.getItem('tbh-onboarding-done')).toBe('1');
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it('看完隐私政策正文后点「我已阅读并同意」，结果相同', () => {
    const onAccept = vi.fn();
    render(<ConsentDialog onAccept={onAccept} onDecline={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '隐私政策' }));
    fireEvent.click(screen.getByRole('button', { name: '我已阅读并同意' }));
    expect(localStorage.getItem(CONSENT_KEY)).toBeTruthy();
    expect(localStorage.getItem('tbh-onboarded')).toBe('true');
    expect(localStorage.getItem('tbh-onboarding-done')).toBe('1');
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it('点「不同意」：不记同意，也不改新手引导的标记', () => {
    const onAccept = vi.fn();
    const onDecline = vi.fn();
    render(<ConsentDialog onAccept={onAccept} onDecline={onDecline} />);
    fireEvent.click(screen.getByRole('button', { name: '不同意' }));
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull();
    expect(localStorage.getItem('tbh-onboarded')).toBeNull();
    expect(localStorage.getItem('tbh-onboarding-done')).toBeNull();
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });

  it('已经同意过的人不再看到弹窗', () => {
    localStorage.setItem(CONSENT_KEY, '1');
    const onAccept = vi.fn();
    render(<ConsentDialog onAccept={onAccept} onDecline={() => {}} />);
    expect(screen.queryByText('欢迎来到团队业务中台')).toBeNull();
    expect(onAccept).toHaveBeenCalled();
  });
});
