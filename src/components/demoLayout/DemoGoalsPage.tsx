/**
 * 目标（演示里的 viewGoals、dirCard、goalUpdates、kpiView、myBlock、linkPicker、wiz、newPg）
 *
 * 顶部切换「目标 / 指标」；团队目标列表里每条下面是「进展更新」（这条目标上的评论，用 store 已有的 ADD_COMMENT 发布）；
 * 「我的目标」只保存在本人设备上（lib/personalSpace），「方向一栏」也只保存在本设备（lib/directionBar）。
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { Goal } from '@/types';
import { useStore } from '@/store/useStore';
import { usePermissions } from '@/store/hooks';
import { QUICK_REPLY } from '@/components/goals/GoalUpdates';
import { getDirection, isDirectionOn, saveDirection, setDirectionOn, type DirectionContent } from '@/lib/directionBar';
import { addGrowthGoal, dismissNudge, habitStreak, toggleHabitToday, updateGrowthGoal, type GrowthGoal } from '@/lib/personalSpace';
import { DemoMask, DemoModal, DemoToast, Pbar } from './DemoUi';
import { demoToast } from './DemoShared';
import { useDemoPersonal, useDemoView, useEscapeClose } from './DemoBoardView';
import { CountdownRows, HabitDots } from './DemoBoardParts';
import { clampPercent, goalKpiLine, krTitles } from './DemoBoardData';
import { DemoBatchHead, DemoBatchToolbar, DemoRowCheckbox, useDemoBatch } from './DemoBatch';

const INPUT_STYLE = { width: '100%', border: '1px solid var(--line)', borderRadius: 9, padding: '7px 9px' } as const;
const SELECT_STYLE = { width: '100%', border: '1px solid var(--line)', borderRadius: 9, padding: '7px 9px' } as const;

/** 方向思考引导的三步（演示里的 WIZ） */
const WIZARD = [
  { key: 'vision', title: '愿景', question: '我们想成为一支怎样的团队？用一句话写下来。', tip: '从客户和团队两个角度想。' },
  { key: 'values', title: '价值观', question: '我们最看重的三条做事原则是什么？', tip: '用能指导取舍的话来写。' },
  { key: 'strategy', title: '三年战略', question: '未来三年，最重要的三件事是什么？', tip: '每一件都应该是可以推进、可以检查的。' },
] as const;

export default function DemoGoalsPage() {
  const view = useDemoView();
  const { mine } = view;
  const { can } = usePermissions();
  const [mainTab, setMainTab] = useState<'goal' | 'kpi'>('goal');
  const [dirOn, setDirOn] = useState(isDirectionOn);
  const [direction, setDirection] = useState<DirectionContent>(getDirection);
  const [wizardOpen, setWizardOpen] = useState(false);
  const closeWizard = () => setWizardOpen(false);
  useEscapeClose(wizardOpen, closeWizard);

  // 还没有完成、也没有取消的目标
  const openGoals = useMemo(() => view.goals.filter(goal => goal.status !== 'cancelled'), [view.goals]);
  // 列表批量操作（新）：受开关 batch 控制。开关打开且没有勾选「显示已完成」时，已完成的目标不显示；开关关闭时就是 openGoals
  const batch = useDemoBatch('goal', openGoals, can('goals_edit'), can('goals_delete'));
  const goals = batch.rows;
  const year = new Date().getFullYear();

  const tabs = (
    <div className="tabs" style={{ marginBottom: 12 }}>
      <button type="button" className={mainTab === 'goal' ? 'on' : undefined} onClick={() => setMainTab('goal')}>目标</button>
      <button type="button" className={mainTab === 'kpi' ? 'on' : undefined} onClick={() => setMainTab('kpi')}>指标（原管理中心的 KPI）</button>
    </div>
  );

  if (mainTab === 'kpi') {
    return (
      <>
        <h1>目标</h1>
        <p className="sub">原来的 KPI 页签并到这里，和目标放在一起看。</p>
        {tabs}
        <div className="card">
          <div className="card-h"><h2>团队指标</h2><span className="hint">和目标放在一起看</span></div>
          {/* 「指标」只看进度，不做批量操作，这里列出全部目标（与改动前相同） */}
          {openGoals.length === 0 && <div className="why">还没有目标。</div>}
          {openGoals.map(goal => (
            <div key={goal.id} className="kv">
              <span>{goal.title}<div className="why">{goalKpiLine(goal)}</div></span>
              <b>{clampPercent(goal.progress)}%</b>
            </div>
          ))}
        </div>
        <DemoToast />
      </>
    );
  }

  function toggleDirection() {
    const next = !dirOn;
    setDirectionOn(next);
    setDirOn(next);
  }

  return (
    <>
      <h1>目标</h1>
      <p className="sub">页面和做法保持不变。这里新增的内容都可以关闭，或者只对自己可见。</p>
      {tabs}
      {/* 列表批量操作（新）：标题下方是「显示已完成（N）」「全选」和「批量操作」；开关 batch 关闭时不显示 */}
      {batch.on && <DemoBatchHead batch={batch} />}
      <DemoBatchToolbar batch={batch} />
      <div className="card">
        <div className="card-h">
          <h2>团队目标（{year} 年度）</h2>
          <button type="button" role="switch" aria-checked={dirOn} className={'switch' + (dirOn ? ' on' : '')} onClick={toggleDirection}>
            <span className="sw" />方向一栏
          </button>
        </div>
        {dirOn ? (
          <>
            <div className="dir">
              <div className="dirc"><div className="t">愿景</div><p>{direction.vision || '还没有填写'}</p></div>
              <div className="dirc"><div className="t">价值观</div><p>{direction.values || '还没有填写'}</p></div>
              <div className="dirc"><div className="t">三年战略</div><p>{direction.strategy || '还没有填写'}</p></div>
            </div>
            <div style={{ marginTop: 10 }}>
              <button type="button" className="btn sm" onClick={() => setWizardOpen(true)}>用引导工具修改</button>
              {' '}
              <span className="why">它只是目标上方的说明，不参与进度计算</span>
            </div>
          </>
        ) : (
          <div className="why">「方向」一栏默认关闭。打开后，这里会显示愿景、价值观和三年战略。</div>
        )}
        <div style={{ marginTop: 12 }}>
          {goals.length === 0 && <div className="why">还没有目标。</div>}
          {goals.map(goal => (
            <GoalRow
              key={goal.id}
              goal={goal}
              canReply={!mine}
              onRowClick={batch.batchMode && batch.rowSelect ? batch.rowHandler(goal.id, () => {}) : undefined}
              rowClassName={batch.batchMode ? batch.rowClass(goal.id) : undefined}
              checkbox={batch.batchMode ? (
                <DemoRowCheckbox title={goal.title} selected={batch.isSelected(goal.id)} onToggle={() => batch.toggleSelect(goal.id)} />
              ) : undefined}
            />
          ))}
        </div>
      </div>

      {/* 「我的视角」显示自己的目标；「管理者视角」显示一张说明卡片 */}
      {mine ? <MyGoals /> : (
        <div className="card">
          <div className="card-h"><h2>管理者能看到什么</h2><span className="tag t-grow">管理者视角</span></div>
          <div className="why">成员的个人成长目标、习惯和生活内容，管理者都看不到。</div>
        </div>
      )}

      {/* 内容在关闭后保留到淡出结束；每次打开时重建，从已保存的方向开始 */}
      <DemoModal open={wizardOpen} onClose={closeWizard}>
        <DirectionWizard
          key={wizardOpen ? 'open' : 'closed'}
          initial={direction}
          onDone={content => { setDirection(content); closeWizard(); demoToast('方向已更新'); }}
        />
      </DemoModal>
      <DemoMask open={wizardOpen} onClose={closeWizard} />
      <DemoToast />
    </>
  );
}

/** 一条团队目标：标题、负责人、关键结果、进展更新、进度（演示里的 prow 和 goalUpdates）。进入批量模式后，行首多一个勾选框（checkbox） */
function GoalRow({ goal, canReply, checkbox, onRowClick, rowClassName }: { goal: Goal; canReply: boolean; checkbox?: ReactNode; onRowClick?: (event: React.MouseEvent<HTMLDivElement>) => void; rowClassName?: string }) {
  const { state, dispatch } = useStore();
  const me = state.currentUser;
  const [draft, setDraft] = useState('');
  const { comments } = state;
  const updates = useMemo(
    () => comments.filter(comment => comment.itemType === 'goal' && comment.itemId === goal.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [comments, goal.id],
  );
  const owner = state.members.find(member => member.id === goal.leaderId)?.name?.trim() || '未指定';
  const krs = krTitles(goal);
  const latest = updates[updates.length - 1];
  // 「回应一句」显示在最新一条进展旁边；最新一条是自己发的就不再显示
  const showReply = canReply && !!me && !!latest && latest.memberId !== me.id;

  function publish(content: string) {
    const text = content.trim();
    if (!me || !text) return;
    dispatch({
      type: 'ADD_COMMENT',
      payload: {
        itemId: goal.id, itemType: 'goal', memberId: me.id, memberName: me.name || '未知',
        content: text, mentionedMemberIds: [], isRead: false, followUpRequired: false, followUpStatus: 'none',
      },
    });
  }

  function submit() {
    publish(draft);
    setDraft('');
  }

  return (
    <div data-batch-row-id={goal.id} className={`prow ${rowClassName || ''}`} style={{ cursor: onRowClick ? 'pointer' : 'default' }} onClick={onRowClick}>
      {checkbox}
      <div className="t">
        <b>{goal.title}</b>
        <div className="krs">负责人 {owner} · 关键结果：{krs.length > 0 ? krs.join('；') : '还没有填写'}</div>
        <div style={{ marginTop: 6 }}>
          {updates.map(comment => (
            <div key={comment.id} className="why" style={{ padding: '3px 0', borderTop: '1px dashed var(--line)' }}>
              <b>{comment.memberId === me?.id ? `${comment.memberName}（我）` : comment.memberName}</b>：{comment.content}
            </div>
          ))}
          {showReply && (
            <div style={{ marginTop: 4 }}>
              <button type="button" className="btn sm" onClick={() => { publish(QUICK_REPLY); demoToast('已回应'); }}>回应一句</button>
            </div>
          )}
          {me ? (
            <div className="ask" style={{ marginTop: 4 }}>
              <input
                placeholder="写一句进展或困难"
                aria-label="写一句进展或困难"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) submit(); }}
              />
              <button type="button" className="btn pri sm" onClick={submit}>发布</button>
            </div>
          ) : (
            <div className="why">登录后可以发布进展。</div>
          )}
        </div>
      </div>
      <Pbar value={goal.progress} />
    </div>
  );
}

/** 我的目标（演示里的 myBlock）：成长目标 / 习惯与生活两个页签，只保存在本人设备上 */
function MyGoals() {
  const { state } = useStore();
  const { me } = useDemoView();
  const uid = me?.id ?? '';
  const personal = useDemoPersonal(uid);
  const [goalTab, setGoalTab] = useState<'grow' | 'life'>('grow');
  /** 正在选择挂接到哪个团队目标的成长目标 */
  const [linking, setLinking] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const closeCreate = () => setCreateOpen(false);
  useEscapeClose(createOpen, closeCreate);

  const teamGoals = state.goals;
  // 可以挂接的团队目标：还没有完成、也没有取消的
  const openGoals = useMemo(
    () => teamGoals.filter(goal => !goal.deletedAt && goal.status !== 'done' && goal.status !== 'cancelled'),
    [teamGoals],
  );
  const titleOf = (goalId: string | null) => (goalId ? teamGoals.find(goal => goal.id === goalId && !goal.deletedAt)?.title?.trim() ?? '' : '');
  const firstUnlinked = personal.goals.find(item => !titleOf(item.on));

  function confirmLink(id: string, goalId: string) {
    personal.setGoals(updateGrowthGoal(uid, id, { on: goalId || null }));
    setLinking(null);
    if (goalId) demoToast('你的成长和团队的方向对上了');
  }

  return (
    <>
      <div className="card">
        <div className="card-h"><h2>我的目标</h2><span className="tag t-grow">仅本人可见</span></div>
        <div className="tabs" style={{ marginBottom: 8 }}>
          <button type="button" className={goalTab === 'grow' ? 'on' : undefined} onClick={() => { setGoalTab('grow'); setLinking(null); }}>成长目标</button>
          <button type="button" className={goalTab === 'life' ? 'on' : undefined} onClick={() => { setGoalTab('life'); setLinking(null); }}>习惯与生活</button>
        </div>

        {goalTab === 'grow' ? (
          <>
            {personal.goals.length === 0 && <div className="why">还没有成长目标。</div>}
            {personal.goals.map(item => {
              const linkedTitle = titleOf(item.on);
              return (
                <div key={item.id} className="grow-item">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{item.title}</b>
                    <div className="why">
                      {linkedTitle ? `已挂到「${linkedTitle}」 · 管理者只能看到你挂了目标，看不到内容` : '还没有挂到团队目标'}
                    </div>
                    {linking === item.id && (
                      <LinkPicker goals={openGoals} onCancel={() => setLinking(null)} onConfirm={goalId => confirmLink(item.id, goalId)} />
                    )}
                  </div>
                  <Pbar value={item.progress} />
                  {!linkedTitle && <button type="button" className="btn sm" onClick={() => setLinking(item.id)}>挂接</button>}
                </div>
              );
            })}
            <div style={{ marginTop: 10 }}>
              <button type="button" className="btn sm" onClick={() => setCreateOpen(true)}>＋ 新建成长目标</button>
            </div>
            {personal.nudge && !!firstUnlinked && (
              <div className="sug">
                <div>把成长目标挂到团队目标上，你的学习和团队的方向就对上了。挂不挂由你决定，不挂也完全没有问题。</div>
                <div className="lv">只是一个建议 · 七天内最多提示一次</div>
                <div className="acts">
                  <button type="button" className="btn pri sm" onClick={() => setLinking(firstUnlinked.id)}>看看可以挂到哪里</button>
                  <button type="button" className="btn sm" onClick={() => { dismissNudge(uid, personal.today); personal.setNudge(false); }}>暂时不用</button>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            {personal.habits.length === 0 && personal.countdowns.length === 0 && <div className="why">还没有习惯或倒数日。</div>}
            {personal.habits.map(habit => (
              <div key={habit.id} className="grow-item">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{habit.name}</b>
                  <div className="why">{habit.target}</div>
                </div>
                <HabitDots habit={habit} today={personal.today} onToggle={() => personal.setHabits(toggleHabitToday(uid, habit.id, personal.today))} />
                <span className="pill">连续 {habitStreak(habit, personal.today)} 天</span>
              </div>
            ))}
            <CountdownRows countdowns={personal.countdowns} today={personal.today} />
            <div className="why" style={{ marginTop: 8 }}>习惯、倒数日和生活小目标只对自己可见，不计入任何团队统计。</div>
          </>
        )}
      </div>

      <DemoModal open={createOpen} onClose={closeCreate}>
        <NewGrowthGoal
          key={createOpen ? 'open' : 'closed'}
          uid={uid}
          goals={openGoals}
          onDone={(list, linked) => {
            if (list) personal.setGoals(list);
            closeCreate();
            if (list) demoToast(linked ? '已创建，你的成长和团队的方向对上了' : '已创建');
          }}
        />
      </DemoModal>
      <DemoMask open={createOpen} onClose={closeCreate} />
    </>
  );
}

/** 挂接到团队目标（演示里的 linkPicker） */
function LinkPicker({ goals, onCancel, onConfirm }: { goals: Goal[]; onCancel: () => void; onConfirm: (goalId: string) => void }) {
  const [pick, setPick] = useState(goals[0]?.id ?? '');
  return (
    <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <select
        style={{ border: '1px solid var(--line)', borderRadius: 9, padding: '5px 8px', maxWidth: '100%' }}
        value={pick}
        onChange={event => setPick(event.target.value)}
        aria-label="选择团队目标"
      >
        {goals.map(goal => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
      </select>
      <button type="button" className="btn pri sm" disabled={!pick} onClick={() => onConfirm(pick)}>确认挂接</button>
      <button type="button" className="btn sm" onClick={onCancel}>取消</button>
      {goals.length === 0 && <span className="why">现在没有可以挂接的团队目标。</span>}
    </div>
  );
}

/** 新建成长目标（演示里的 newPg） */
function NewGrowthGoal({ uid, goals, onDone }: {
  uid: string; goals: Goal[]; onDone: (list: GrowthGoal[] | null, linked: boolean) => void;
}) {
  const [title, setTitle] = useState('');
  const [link, setLink] = useState('');

  function create() {
    const text = title.trim();
    if (!text) {
      demoToast('先写目标名称');
      return;
    }
    onDone(addGrowthGoal(uid, { title: text, on: link || null }), !!link);
  }

  return (
    <>
      <h2>新建成长目标</h2>
      <div className="sec">
        <div className="why">目标名称</div>
        <input style={INPUT_STYLE} placeholder="完成内审员培训" value={title} onChange={event => setTitle(event.target.value)} aria-label="目标名称" />
      </div>
      <div className="sec">
        <div className="why">要不要挂到一个团队目标上？（可不挂）</div>
        <select style={SELECT_STYLE} value={link} onChange={event => setLink(event.target.value)} aria-label="挂到的团队目标">
          <option value="">暂不挂接</option>
          {goals.map(goal => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
        </select>
        <div className="why" style={{ marginTop: 6 }}>挂接后，管理者只能看到你挂了目标，看不到内容。</div>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button type="button" className="btn" onClick={() => onDone(null, false)}>取消</button>
        <button type="button" className="btn pri" onClick={create}>创建</button>
      </div>
    </>
  );
}

/** 方向思考引导（演示里的 wiz）：三步，最后一步保存并打开「方向一栏」 */
function DirectionWizard({ initial, onDone }: { initial: DirectionContent; onDone: (content: DirectionContent) => void }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<DirectionContent>(initial);
  const current = WIZARD[step];
  const last = step === WIZARD.length - 1;

  function next() {
    if (!last) {
      setStep(step + 1);
      return;
    }
    const content = { vision: answers.vision.trim(), values: answers.values.trim(), strategy: answers.strategy.trim() };
    saveDirection(content);
    setDirectionOn(true);
    onDone(content);
  }

  return (
    <>
      <h2>方向思考引导 · 第 {step + 1} 步，共 {WIZARD.length} 步</h2>
      <div className="sec">
        <h3>{current.title}</h3>
        <div style={{ margin: '6px 0' }}>{current.question}</div>
        <textarea
          className="ar"
          value={answers[current.key]}
          onChange={event => setAnswers(prev => ({ ...prev, [current.key]: event.target.value }))}
          aria-label={current.title}
        />
        <div className="why">{current.tip}</div>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
        {step > 0 && <button type="button" className="btn" onClick={() => setStep(step - 1)}>上一步</button>}
        <button type="button" className="btn pri" onClick={next}>{last ? '完成' : '下一步'}</button>
      </div>
    </>
  );
}
