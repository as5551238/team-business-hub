import { describe, it, expect } from 'vitest';
import type { Notification, Task } from '@/types';
import {
  HELP_PREFIX, HELP_CLAIMED_PREFIX, HELP_DUE_DAYS,
  addDays, dayKey,
  isHelpRequest, isClaimedHelpRequest, isClaimableHelpRequest, helpContent, openHelpRequests,
  createHelpRequestPayload, claimHelpRequest,
  RECOGNITION_PREFIX,
  recognitionMessage, buildRecognitionNotifications, isRecognition, recognitionRole,
  receivedRecognitions, recentRecognitions,
} from './interactions';

// ── 测试数据 ──

const task = (overrides: Partial<Task> = {}): Task => ({
  id: 't1', title: '普通任务', description: '', projectId: null, goalId: null, parentId: null,
  status: 'todo', priority: 'medium', leaderId: 'u1', supporterIds: [], tags: [], category: '',
  appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null,
  subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  teamId: '__default__', discussionThreadId: null, summary: '',
  createdAt: '2026-12-08T01:00:00.000Z', updatedAt: '2026-12-08T01:00:00.000Z',
  ...overrides,
});

const help = (overrides: Partial<Task> = {}) => task({ title: `${HELP_PREFIX}帮我核对一下报价单`, leaderId: 'u2', tags: ['求助'], dueDate: '2026-12-15', ...overrides });

const notification = (overrides: Partial<Notification> = {}): Notification => ({
  id: 'n1', type: 'assigned', title: '你被指派了新事项', message: '你被指派为「某任务」的负责人',
  relatedId: '', relatedType: 'task', memberId: 'u1', read: false, createdAt: '2026-12-08T01:00:00.000Z',
  ...overrides,
});

const NOW = new Date('2026-12-08T10:00:00+08:00');
const INPUT = {
  recipientId: 'u1', recipientName: '张三',
  senderId: 'u2', senderName: '李四',
  type: '帮了大忙' as const,
  note: '帮我改好了报告',
  context: { type: 'project' as const, id: 'p1', title: '供应商审核项目' },
  today: '2026-12-08',
  createdAt: '2026-12-08T02:00:00.000Z',
};

describe('日期小工具', () => {
  it('dayKey 取本地日历日', () => {
    expect(dayKey(new Date(2026, 0, 5, 0, 10))).toBe('2026-01-05');
  });

  it('addDays 跨月、跨年都正确；格式不对时原样返回', () => {
    expect(addDays('2026-12-08', 7)).toBe('2026-12-15');
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2026-02-26', 7)).toBe('2026-03-05');
    expect(addDays('2026-12-08', -7)).toBe('2026-12-01');
    expect(addDays('不是日期', 7)).toBe('不是日期');
  });
});

describe('求助的识别', () => {
  it('标题以「求助：」或「已认领·求助：」开头的才是求助', () => {
    expect(isHelpRequest(help())).toBe(true);
    expect(isHelpRequest(help({ title: `${HELP_CLAIMED_PREFIX}帮我核对一下报价单` }))).toBe(true);
    expect(isHelpRequest(task())).toBe(false);
    expect(isHelpRequest(task({ title: '关于求助的说明' }))).toBe(false);
    expect(isHelpRequest(null)).toBe(false);
  });

  it('标题已改成「已认领」，或参与人里已经有人，都算已认领', () => {
    expect(isClaimedHelpRequest(help())).toBe(false);
    expect(isClaimedHelpRequest(help({ title: `${HELP_CLAIMED_PREFIX}帮我核对一下报价单` }))).toBe(true);
    expect(isClaimedHelpRequest(help({ supporterIds: ['u3'] }))).toBe(true);
    expect(isClaimedHelpRequest(help({ supporterIds: [] }))).toBe(false);
  });

  it('还在等人认领：是求助、没有删除、没有完成或取消、还没有人认领', () => {
    expect(isClaimableHelpRequest(help())).toBe(true);
    expect(isClaimableHelpRequest(help({ status: 'done' }))).toBe(false);
    expect(isClaimableHelpRequest(help({ status: 'cancelled' }))).toBe(false);
    expect(isClaimableHelpRequest(help({ deletedAt: '2026-12-08T00:00:00.000Z' }))).toBe(false);
    expect(isClaimableHelpRequest(help({ supporterIds: ['u3'] }))).toBe(false);
    expect(isClaimableHelpRequest(task())).toBe(false);
  });

  it('求助内容 = 去掉标题前缀', () => {
    expect(helpContent(help())).toBe('帮我核对一下报价单');
    expect(helpContent(help({ title: `${HELP_CLAIMED_PREFIX}帮我核对一下报价单` }))).toBe('帮我核对一下报价单');
  });

  it('待认领的求助列表只含还在等人的，新的在前', () => {
    const list = openHelpRequests([
      help({ id: 'old', createdAt: '2026-12-01T01:00:00.000Z' }),
      help({ id: 'new', createdAt: '2026-12-07T01:00:00.000Z' }),
      help({ id: 'claimed', supporterIds: ['u3'] }),
      help({ id: 'done', status: 'done' }),
      task({ id: 'plain' }),
    ]);
    expect(list.map(t => t.id)).toEqual(['new', 'old']);
    expect(openHelpRequests(undefined)).toEqual([]);
  });
});

describe('发起求助', () => {
  it('创建的是一条任务：标题带「求助：」，负责人是发起人，未完成，7 天后截止，标签里有「求助」', () => {
    const payload = createHelpRequestPayload({ content: '  帮我核对一下报价单  ', requesterId: 'u2', today: '2026-12-08', teamId: 'team-1' });
    expect(payload.title).toBe(`${HELP_PREFIX}帮我核对一下报价单`);
    expect(payload.leaderId).toBe('u2');
    expect(payload.status).toBe('todo');
    expect(payload.dueDate).toBe(addDays('2026-12-08', HELP_DUE_DAYS));
    expect(payload.dueDate).toBe('2026-12-15');
    expect(payload.tags).toEqual(['求助']);
    expect(payload.supporterIds).toEqual([]);
    expect(payload.goalId).toBeNull();
    expect(payload.projectId).toBeNull();
    expect(payload.teamId).toBe('team-1');
    // 直接交给 ADD_TASK，字段齐全
    expect(Object.keys(payload)).toEqual(expect.arrayContaining(['description', 'priority', 'startDate', 'subtasks', 'blockedBy']));
  });

  it('内容最多 60 个字', () => {
    const payload = createHelpRequestPayload({ content: '长'.repeat(80), requesterId: 'u2', today: '2026-12-08', teamId: '' });
    expect(payload.title).toBe(`${HELP_PREFIX}${'长'.repeat(60)}`);
  });
});

describe('认领求助', () => {
  it('把认领人加进参与人，标题前缀改成「已认领·求助：」；不改其他字段', () => {
    const before = help({ supporterIds: ['u9'] });
    const { id, updates } = claimHelpRequest(before, 'u1');
    expect(id).toBe('t1');
    expect(updates.supporterIds).toEqual(['u9', 'u1']);
    expect(updates.title).toBe(`${HELP_CLAIMED_PREFIX}帮我核对一下报价单`);
    expect(Object.keys(updates).sort()).toEqual(['supporterIds', 'title']);
    // 不改动传入的任务
    expect(before.supporterIds).toEqual(['u9']);
    expect(before.title).toBe(`${HELP_PREFIX}帮我核对一下报价单`);
  });

  it('同一个人不会重复加入；标题已经是「已认领」时不会再加一层前缀', () => {
    const once = claimHelpRequest(help(), 'u1');
    const again = claimHelpRequest(help({ supporterIds: once.updates.supporterIds, title: once.updates.title as string }), 'u1');
    expect(again.updates.supporterIds).toEqual(['u1']);
    expect(again.updates.title).toBe(`${HELP_CLAIMED_PREFIX}帮我核对一下报价单`);
  });

  it('认领后，这条求助不再出现在待认领列表里', () => {
    const { updates } = claimHelpRequest(help(), 'u1');
    expect(isClaimableHelpRequest({ ...help(), ...updates })).toBe(false);
  });
});

describe('认可的格式', () => {
  it('内容形如「认可 · 类型：某某某 —— 某某某（关于某项目）：一句话说明」', () => {
    expect(recognitionMessage(INPUT)).toBe('认可 · 帮了大忙：张三 —— 李四（关于供应商审核项目）：帮我改好了报告');
  });

  it('没有关联项目、没有说明时，后面两段不写', () => {
    expect(recognitionMessage({ ...INPUT, note: '', context: null })).toBe('认可 · 帮了大忙：张三 —— 李四');
    expect(recognitionMessage({ ...INPUT, context: null })).toBe('认可 · 帮了大忙：张三 —— 李四：帮我改好了报告');
    expect(recognitionMessage({ ...INPUT, note: '   ' })).toBe('认可 · 帮了大忙：张三 —— 李四（关于供应商审核项目）');
  });
});

describe('送出认可', () => {
  it('生成两条通知：一条给对方，一条留给送出的人自己；内容相同，收件人不同', () => {
    const [toRecipient, toSender] = buildRecognitionNotifications(INPUT);
    expect(toRecipient.memberId).toBe('u1');
    expect(toSender.memberId).toBe('u2');
    expect(toRecipient.message).toBe(toSender.message);
    expect(toRecipient.message.startsWith(RECOGNITION_PREFIX)).toBe(true);
    expect(toRecipient.id).not.toBe(toSender.id);
    expect(toRecipient.title).toBe('李四 送你一份认可');
    expect(toSender.title).toBe('你送给 张三 一份认可');
  });

  it('类型只用代码里已有的 assigned，云端白名单也允许', () => {
    for (const n of buildRecognitionNotifications(INPUT)) {
      expect(n.type).toBe('assigned');
      expect(n.read).toBe(false);
      expect(n.createdAt).toBe(INPUT.createdAt);
    }
  });

  it('关联的项目写进通知，点开通知可以直接找到它；没有关联时留空', () => {
    const [withContext] = buildRecognitionNotifications(INPUT);
    expect(withContext.relatedType).toBe('project');
    expect(withContext.relatedId).toBe('p1');
    const [without] = buildRecognitionNotifications({ ...INPUT, context: null });
    expect(without.relatedType).toBe('task');
    expect(without.relatedId).toBe('');
    const [goalContext] = buildRecognitionNotifications({ ...INPUT, context: { type: 'goal', id: 'g1', title: 'Q1 目标' } });
    expect(goalContext.relatedType).toBe('goal');
    expect(goalContext.message).toContain('（关于Q1 目标）');
  });

  it('同样的一份认可，通知 id 固定：重复送不会产生第二条；换了说明或日期则是新的一条', () => {
    const first = buildRecognitionNotifications(INPUT).map(n => n.id);
    expect(buildRecognitionNotifications({ ...INPUT, createdAt: '2026-12-08T09:00:00.000Z' }).map(n => n.id)).toEqual(first);
    expect(buildRecognitionNotifications({ ...INPUT, note: '另一个原因' }).map(n => n.id)).not.toEqual(first);
    expect(buildRecognitionNotifications({ ...INPUT, today: '2026-12-09' }).map(n => n.id)).not.toEqual(first);
    expect(buildRecognitionNotifications({ ...INPUT, recipientId: 'u9', recipientName: '王五' }).map(n => n.id)).not.toEqual(first);
  });

  it('不能给自己送认可', () => {
    expect(buildRecognitionNotifications({ ...INPUT, recipientId: 'u2', recipientName: '李四' })).toEqual([]);
    expect(buildRecognitionNotifications({ ...INPUT, recipientId: '' })).toEqual([]);
  });
});

describe('认可的筛选', () => {
  const received = (id: string, createdAt: string, memberId = 'u1') => notification({ id: `nrcv_2026-12-08_${id}`, type: 'assigned', title: '李四 送你一份认可', message: '认可 · 帮了大忙：张三 —— 李四', memberId, createdAt });
  const sentCopy = (id: string, createdAt: string) => notification({ id: `nrcs_2026-12-08_${id}`, title: '你送给 王五 一份认可', message: '认可 · 谢谢：王五 —— 张三', memberId: 'u1', createdAt });

  it('内容以「认可 · 」开头的通知才是认可', () => {
    expect(isRecognition(received('a', '2026-12-08T01:00:00.000Z'))).toBe(true);
    expect(isRecognition(notification({ title: '认可 · 很专业：张三 —— 李四', message: '' }))).toBe(true);
    expect(isRecognition(notification())).toBe(false);
    expect(isRecognition(notification({ message: '感谢认可 · 继续加油' }))).toBe(false);
    expect(isRecognition(null)).toBe(false);
  });

  it('按通知 id 区分「我收到的」和「我送出的」；不是认可的返回 null', () => {
    expect(recognitionRole(received('a', '2026-12-08T01:00:00.000Z'))).toBe('received');
    expect(recognitionRole(sentCopy('a', '2026-12-08T01:00:00.000Z'))).toBe('sent');
    expect(recognitionRole(notification())).toBeNull();
    // 内容是认可、但 id 不是约定格式：按收到的处理，不漏掉
    expect(recognitionRole(notification({ id: 'n_abc', message: '认可 · 谢谢：张三 —— 李四' }))).toBe('received');
  });

  it('「收到的认可」只列别人送给我的，新的在前；自己送出时留给自己的那一份不算', () => {
    const list = receivedRecognitions([
      received('old', '2026-12-01T01:00:00.000Z'),
      sentCopy('mine', '2026-12-07T01:00:00.000Z'),
      received('new', '2026-12-07T01:00:00.000Z'),
      received('other', '2026-12-06T01:00:00.000Z', 'u9'),
      notification({ id: 'plain', message: '你被指派为「某任务」的负责人' }),
    ], 'u1');
    expect(list.map(n => n.id)).toEqual(['nrcv_2026-12-08_new', 'nrcv_2026-12-08_old']);
    expect(receivedRecognitions(undefined, 'u1')).toEqual([]);
    expect(receivedRecognitions([received('a', '2026-12-08T01:00:00.000Z')], undefined)).toEqual([]);
  });

  it('「本周的认可」统计最近 7 天内送给任何人的认可，新的在前；每份认可只出现一次', () => {
    // NOW = 2026-12-08T02:00:00Z；7 天前 = 2026-12-01T02:00:00Z，之后送的才算
    const list = recentRecognitions([
      received('old', '2026-12-01T01:00:00.000Z'),
      received('today', '2026-12-08T01:00:00.000Z'),
      sentCopy('copyOfToday', '2026-12-08T01:00:00.000Z'),
      received('toSomeoneElse', '2026-12-07T01:00:00.000Z', 'u7'),
      received('sixDaysAgo', '2026-12-02T01:00:00.000Z'),
      notification({ id: 'plain' }),
    ], NOW);
    expect(list.map(n => n.id)).toEqual(['nrcv_2026-12-08_today', 'nrcv_2026-12-08_toSomeoneElse', 'nrcv_2026-12-08_sixDaysAgo']);
  });

  it('7 天的边界：正好 7 天前的算在内，再早一分钟的不算', () => {
    const edge = new Date(NOW.getTime() - 7 * 86400000).toISOString();
    const inside = recentRecognitions([received('edge', edge)], NOW);
    const outside = recentRecognitions([received('before', new Date(new Date(edge).getTime() - 60000).toISOString())], NOW);
    expect(inside).toHaveLength(1);
    expect(outside).toHaveLength(0);
  });
});
