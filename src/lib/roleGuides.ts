/**
 * 按角色的上手指南（只放数据，不依赖界面）
 *
 * 员工、经理、管理员各一份，内容是分步骤的文字说明。经理的指南与员工基本相同，
 * 另加一步「查看所负责项目的进展」；管理员另有团队整体、团队节奏和管理设置的说明。
 * 文字要写使用者在界面上能找到的名称；两种布局名称不同的地方，把两个名称都写出来。
 * 布局的名称与界面上一致：现有布局、新布局（试用）（见 lib/navLayout 的 NAV_LAYOUT_LABELS）。
 */

export type GuideRole = 'member' | 'manager' | 'admin';

export interface RoleGuide {
  role: GuideRole;
  /** 标签上显示的名称 */
  label: string;
  /** 一句话说明这份指南适合谁、讲什么 */
  summary: string;
  /** 分步骤的说明 */
  steps: readonly string[];
}

/** 员工的五个步骤 */
const MEMBER_STEPS: readonly string[] = [
  '看今天先做什么：打开工作台（手机上是「今日」），先看排在最前面的事情。新布局（试用）里叫「今日焦点」，现有布局里叫「我的业务优先级」；点一条任务，可以直接在当前页面打开并处理。',
  '处理自己的任务：打开「任务中心」，这里是与本人有关的任务，默认是清单视图。点开一条任务可以更新状态、写评论，做完的标记为完成。',
  '记录质量问题：打开「知识库」，选择「质量问题库」，点「新建记录」，按提示逐项填写。手机上可以先用「快速录入」记下不良区分、产线和问题描述，之后再补充完整。',
  '查看自己的目标和项目：打开「目标」和「项目中心」，这里只显示与本人有关的内容；点开一条可以看到进展和下面的任务。',
  '遇到问题：打开「帮助与更新说明」，每次更新在这里都有说明；有问题或建议，用「提交反馈」告诉管理员。',
];

/** 经理比员工多的一步，放在「处理自己的任务」之后 */
const MANAGER_PROJECT_STEP = '查看所负责项目的进展：打开「项目中心」，点开自己负责的项目，查看完成进度、下面的任务和「跟踪记录」；有新的进展可以记在跟踪记录里。';

export const ROLE_GUIDES: readonly RoleGuide[] = [
  {
    role: 'member',
    label: '员工',
    summary: '5 分钟上手：看今天要做的事、处理任务、记录质量问题。',
    steps: MEMBER_STEPS,
  },
  {
    role: 'manager',
    label: '经理',
    summary: '个人界面与员工相同，另外需要查看所负责项目的进展。',
    steps: [...MEMBER_STEPS.slice(0, 2), MANAGER_PROJECT_STEP, ...MEMBER_STEPS.slice(2)],
  },
  {
    role: 'admin',
    label: '管理员',
    summary: '团队整体、团队节奏、风险，以及成员和功能的管理。',
    steps: [
      '查看团队整体：新布局（试用）在左侧栏（手机在「更多」里）切换到「管理者视角」；现有布局在「任务」页顶部选择「团队整体」。切回「我的视角」或「我的」，就只看自己的事。',
      '掌握团队节奏和风险：工作台里有「业务现况」「风险智能」「后续计划」「甘特图」等标签，可以按需查看；「报告」页面有各类统计。',
      '管理成员和指标：打开「管理中心」（新布局（试用）里是左侧栏底部的「设置」），里面有团队、KPI、风险雷达、团队负载、复盘跟踪等页签。',
      '配置流程和自动化：「管理中心」的「流程自动化」可以设置状态流转规则和自动化规则，例如新任务自动分配给谁。',
      '按需开关新功能：在「管理中心」的「设置」里有「新功能开关」，可以逐项打开或关闭新增的功能；关闭后界面恢复成原来的样子。',
      '关注成员的反馈：成员在「帮助与更新说明」里提交的反馈会出现在通知里（右上角的小铃铛）；每次更新的内容也记录在「帮助与更新说明」里。',
    ],
  },
];

/** 没有指定角色时先看哪一份 */
export const DEFAULT_GUIDE_ROLE: GuideRole = 'member';

/** 某位成员应该先看哪一份指南：员工看员工的，经理和负责人看经理的，管理员看管理员的 */
export function guideRoleFor(role: string | null | undefined): GuideRole {
  if (role === 'admin') return 'admin';
  if (role === 'manager' || role === 'leader') return 'manager';
  return DEFAULT_GUIDE_ROLE;
}

/** 取某一份指南；角色不认识时返回员工的 */
export function guideForRole(role: string | null | undefined): RoleGuide {
  const key = guideRoleFor(role);
  return ROLE_GUIDES.find(g => g.role === key) ?? ROLE_GUIDES[0];
}
