/**
 * 「本周和以后」卡片：列出谁的任务
 * 数据范围沿用工作台现有的规则（pages/dashboard/shared.tsx 的 useFilteredData），这里只替换数据来源。
 * - 管理员在团队整体视图下：整个团队的任务，每条写着负责人；已删除的不显示
 * - 管理员正在查看某位成员：只列这位成员的任务
 * - 其他人：只列自己负责或参与的任务，不写负责人
 * - 没有任务时显示空状态；点一条打开它的详情
 * - 「今天」按传入的日期算，不传时按本地的当前日期算
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { setFeature, setMaster, todayISO } from '@/lib/assistant/core';
import { addDays } from './weekAndBeyond';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

/** 卡片会读到的数据，只列用得到的字段 */
interface FakeTask {
  id: string;
  title: string;
  dueDate: string | null;
  status: string;
  priority: string;
  leaderId?: string | null;
  supporterIds?: string[];
  deletedAt?: string | null;
}
interface FakeMember { id: string; name: string; avatar: string; role: string; status: string }
interface FakeState {
  currentUser: { id: string; name: string; role: string } | null;
  viewingMemberId: string | null;
  members: FakeMember[];
  tasks: FakeTask[];
  goals: never[];
  projects: never[];
  comments: never[];
}

let mockState: FakeState;

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));

import WeekAndBeyondCard from './WeekAndBeyondCard';

const TODAY = todayISO(); // 按本地日期，与卡片不传「今天」时的口径一致
/** dueInDays 是几天以后到期；null 表示没有截止日期 */
const task = (id: string, dueInDays: number | null, extra: Partial<FakeTask> = {}): FakeTask => ({
  id, title: id, dueDate: dueInDays === null ? null : addDays(TODAY, dueInDays),
  status: 'todo', priority: 'medium', leaderId: 'li', supporterIds: [], ...extra,
});
const BOSS: FakeMember = { id: 'boss', name: '王管理', avatar: '王', role: 'admin', status: 'active' };
const LI: FakeMember = { id: 'li', name: '李雷', avatar: '李', role: 'member', status: 'active' };
const ZHAO: FakeMember = { id: 'zhao', name: '赵敏', avatar: '赵', role: 'member', status: 'active' };

/** 卡片里每一行的标题和负责人（不显示负责人时是 null） */
function rows() {
  return screen.getAllByTestId('week-and-beyond-item').map(row => ({
    title: within(row).getByTestId('week-and-beyond-item-title').textContent,
    owner: within(row).queryByTestId('week-and-beyond-item-owner')?.textContent ?? null,
  }));
}
const titles = () => rows().map(row => row.title);

function stateWith(user: FakeMember | null, viewingMemberId: string | null, tasks: FakeTask[]): FakeState {
  return { currentUser: user, viewingMemberId, members: [BOSS, LI, ZHAO], tasks, goals: [], projects: [], comments: [] };
}

beforeEach(() => {
  setMaster(true);
  setFeature('focus', true);
  mocks.dispatch.mockClear();
});
afterEach(() => { cleanup(); setFeature('focus', true); });

describe('管理员在团队整体视图下', () => {
  beforeEach(() => {
    mockState = stateWith(BOSS, null, [
      task('李雷五天后到期', 5),
      task('赵敏三天后到期', 3, { leaderId: 'zhao' }),
      task('王管理两天后到期', 2, { leaderId: 'boss' }),
      task('已经删除的任务', 1, { leaderId: 'zhao', deletedAt: `${TODAY}T00:00:00Z` }),
      task('已经完成的任务', 1, { leaderId: 'zhao', status: 'done' }),
      task('赵敏下个月到期', 30, { leaderId: 'zhao' }),
    ]);
  });

  it('列出整个团队的任务，先近 7 天内到期的（按到期日从早到晚），再列更晚的', () => {
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(titles()).toEqual(['王管理两天后到期', '赵敏三天后到期', '李雷五天后到期', '赵敏下个月到期']);
    expect(screen.getByTestId('week-and-beyond-soon')).toBeTruthy();
    expect(screen.getByTestId('week-and-beyond-later')).toBeTruthy();
  });

  it('每条写着负责人是谁', () => {
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(rows().map(row => row.owner)).toEqual(['王管理', '赵敏', '李雷', '赵敏']);
  });

  it('已经删除的任务不显示', () => {
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(screen.queryByText('已经删除的任务')).toBeNull();
    expect(screen.queryByText('已经完成的任务')).toBeNull();
  });

  it('标题旁注明这是整个团队的任务，并写出总数', () => {
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(screen.getByTestId('week-and-beyond-scope').textContent).toBe('整个团队');
    const header = screen.getByTestId('week-and-beyond-card').querySelector('h2')?.parentElement;
    expect(header?.textContent).toContain('4项');
  });

  it('点一条任务，打开它的详情', () => {
    const onOpenDetail = vi.fn();
    render(<WeekAndBeyondCard onOpenDetail={onOpenDetail} />);
    fireEvent.click(screen.getByText('赵敏三天后到期'));
    expect(onOpenDetail).toHaveBeenCalledTimes(1);
    expect(onOpenDetail).toHaveBeenCalledWith('赵敏三天后到期', 'task');
  });
});

describe('管理员正在查看某位成员', () => {
  it('只列出这位成员负责或参与的任务，不写负责人，也不注明整个团队', () => {
    mockState = stateWith(BOSS, 'zhao', [
      task('赵敏负责的', 3, { leaderId: 'zhao' }),
      task('赵敏参与的', 4, { leaderId: 'li', supporterIds: ['zhao'] }),
      task('李雷自己的', 2),
      task('王管理自己的', 1, { leaderId: 'boss' }),
    ]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(titles()).toEqual(['赵敏负责的', '赵敏参与的']);
    expect(rows().every(row => row.owner === null)).toBe(true);
    expect(screen.queryByTestId('week-and-beyond-scope')).toBeNull();
  });

  it('查看的是管理员自己时，同样只列与自己有关的任务', () => {
    mockState = stateWith(BOSS, 'boss', [
      task('王管理负责的', 3, { leaderId: 'boss' }),
      task('赵敏负责的', 2, { leaderId: 'zhao' }),
    ]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(titles()).toEqual(['王管理负责的']);
  });

  it('这位成员没有到期任务时显示空状态', () => {
    mockState = stateWith(BOSS, 'zhao', [task('李雷自己的', 2)]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(screen.queryByTestId('week-and-beyond-item')).toBeNull();
    expect(screen.getByText('今天以后暂时没有到期的事项')).toBeTruthy();
  });
});

describe('非管理员', () => {
  it('只列自己负责或参与的任务，不写负责人', () => {
    mockState = stateWith(LI, 'li', [
      task('自己负责的', 3),
      task('自己参与的', 4, { leaderId: 'zhao', supporterIds: ['li'] }),
      task('赵敏负责的', 2, { leaderId: 'zhao' }),
      task('王管理负责的', 5, { leaderId: 'boss' }),
    ]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(titles()).toEqual(['自己负责的', '自己参与的']);
    expect(screen.queryByTestId('week-and-beyond-item-owner')).toBeNull();
    expect(screen.queryByTestId('week-and-beyond-scope')).toBeNull();
  });

  it('即使处在团队整体视图下，也只列自己的任务', () => {
    mockState = stateWith(LI, null, [
      task('自己负责的', 3),
      task('赵敏负责的', 2, { leaderId: 'zhao' }),
    ]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(titles()).toEqual(['自己负责的']);
  });

  it('「个人聚焦」开关关闭、处在团队整体视图时，同样只列自己的任务', () => {
    setFeature('focus', false);
    mockState = stateWith(LI, null, [
      task('自己负责的', 3),
      task('赵敏负责的', 2, { leaderId: 'zhao' }),
    ]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(titles()).toEqual(['自己负责的']);
    expect(screen.queryByTestId('week-and-beyond-item-owner')).toBeNull();
  });

  it('自己没有到期任务时显示空状态', () => {
    mockState = stateWith(LI, 'li', [task('赵敏负责的', 2, { leaderId: 'zhao' })]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(screen.getByText('今天以后暂时没有到期的事项')).toBeTruthy();
  });
});

describe('「今天」按哪个日期算', () => {
  it('传入的「今天」是某个日期时，按它分组：今天到期的不列，明天起按近 7 天、更晚分成两组', () => {
    mockState = stateWith(LI, 'li', [
      task('今天到期', null, { dueDate: '2026-12-11' }),
      task('明天到期', null, { dueDate: '2026-12-12' }),
      task('第七天到期', null, { dueDate: '2026-12-18' }),
      task('第八天到期', null, { dueDate: '2026-12-19' }),
      task('明年到期', null, { dueDate: '2027-01-05' }),
    ]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} today="2026-12-11" />);
    const soon = within(screen.getByTestId('week-and-beyond-soon')).getAllByTestId('week-and-beyond-item-title').map(node => node.textContent);
    const later = within(screen.getByTestId('week-and-beyond-later')).getAllByTestId('week-and-beyond-item-title').map(node => node.textContent);
    expect(soon).toEqual(['明天到期', '第七天到期']);
    expect(later).toEqual(['第八天到期', '明年到期']);
    expect(screen.queryByText('今天到期')).toBeNull();
    // 时间说明也按传入的日期算
    expect(screen.getByText('明天')).toBeTruthy();
    expect(screen.getByText('7天后')).toBeTruthy();
    expect(screen.getByText('2027年1月5日')).toBeTruthy();
  });
});

describe('管理员在「个人聚焦」开关关闭时', () => {
  it('处在团队整体视图下，同样看到整个团队的任务并写着负责人', () => {
    setFeature('focus', false);
    mockState = stateWith(BOSS, null, [
      task('王管理负责的', 3, { leaderId: 'boss' }),
      task('赵敏负责的', 2, { leaderId: 'zhao' }),
    ]);
    render(<WeekAndBeyondCard onOpenDetail={() => {}} />);
    expect(titles()).toEqual(['赵敏负责的', '王管理负责的']);
    expect(rows().map(row => row.owner)).toEqual(['赵敏', '王管理']);
  });
});
