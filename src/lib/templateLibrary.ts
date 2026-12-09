/**
 * 模版库 · 内容数据（知识库「模版」子模块）
 *
 * 这里只放数据和小工具函数，不依赖界面。
 * - 五个阶段、六个「按问题找」、17 个分析模型和每个模型的草稿示例，文字取自已确认的演示
 *   （TBH知识库模版子模块方案Demo.html），内容保持一致。
 * - 8 个内置工作模版的阶段和使用说明在这里；模板本身的内容（目标、项目）来自模板市场的同一份目录
 *   （见 templateDeploy.ts），不在这里重复。
 * - 团队自己的模板来自 state.templates，这里只放按类型给出的默认说明。
 * 模型说明、案例均为原创文字；来源标注尚未在线核对，实施前需要逐项核对（见方案第九节）。
 */

import type { Template } from '@/types';
import type { BuiltinTemplateId } from './templateDeploy';

export type StageKey = 'frame' | 'decide' | 'do' | 'tell' | 'review';

export interface Stage {
  key: StageKey;
  name: string;
  /** 这个阶段要回答的问题 */
  question: string;
}

export const STAGES: readonly Stage[] = [
  { key: 'frame', name: '一、想清楚', question: '现在遇到了什么问题？原因在哪里？' },
  { key: 'decide', name: '二、定下来', question: '先做哪一件？资源投到哪里？' },
  { key: 'do', name: '三、做出来', question: '怎样执行？问题出在哪个环节？' },
  { key: 'tell', name: '四、讲明白', question: '怎样把结论讲清楚、让人做决定？' },
  { key: 'review', name: '五、复盘推广', question: '效果如何？怎样推广到全团队？' },
];

/** 领域筛选：all 不限；team 是团队自己的模板 */
export type CategoryKey = 'all' | 'business' | 'education' | 'personal' | 'startup' | 'team';

export const CATEGORY_OPTIONS: readonly (readonly [CategoryKey, string])[] = [
  ['all', '全部领域'],
  ['business', '企业管理'],
  ['education', '教育学习'],
  ['personal', '个人生活'],
  ['startup', '创业创新'],
  ['team', '我的自定义模板'],
];

export type QuestionId = 'q-drop' | 'q-first' | 'q-new' | 'q-org' | 'q-tell' | 'q-check';

export interface Question {
  id: QuestionId;
  question: string;
  /** 这个问题对应的模型 */
  modelIds: readonly ModelId[];
}

export const QUESTIONS: readonly Question[] = [
  {
    id: 'q-drop',
    question: '业绩下滑，怎么找原因？',
    modelIds: ['tree', 'mece', 'pareto', 'bridge'],
  },
  {
    id: 'q-first',
    question: '事情太多，先做哪一件？',
    modelIds: ['matrix', 'horizon'],
  },
  {
    id: 'q-new',
    question: '要不要进入新市场？资源投给哪块业务？',
    modelIds: ['nine', 'horizon', 'scp'],
  },
  {
    id: 'q-org',
    question: '变革为什么推不动？',
    modelIds: ['seven', 'influence'],
  },
  {
    id: 'q-tell',
    question: '怎样把分析讲清楚、让人做决定？',
    modelIds: ['pyramid', 'story', 'scqa'],
  },
  {
    id: 'q-check',
    question: '这项计划或战略靠不靠谱？',
    modelIds: ['hypothesis', 'tests'],
  },
];

export type ModelId = 'scqa' | 'mece' | 'tree' | 'hypothesis' | 'horizon' | 'matrix' | 'nine' | 'pareto' | 'bridge' | 'driver' | 'seven' | 'scp' | 'journey' | 'pyramid' | 'story' | 'influence' | 'tests';

/** mck：麦肯锡开发或发表；common：麦肯锡常用，但并非其原创 */
export type ModelSource = 'mck' | 'common';

export const SOURCE_LABELS: Record<ModelSource, string> = {
  mck: '麦肯锡开发或发表',
  common: '麦肯锡常用，非其原创',
};

/** 操作区的七种界面 */
export type EngineKind = 'form' | 'tree' | 'cols' | 'zones' | 'score' | 'list' | 'check';

export interface TemplateField {
  key: string;
  label: string;
  hint: string;
}

/** 模型模版：空白结构的定义 */
export type TemplateSpec =
  | { kind: 'form'; fields: readonly TemplateField[] }
  | { kind: 'tree'; root: string }
  | { kind: 'cols'; cols: readonly TemplateField[] }
  | { kind: 'zones'; rows: readonly string[]; columns: readonly string[] }
  | { kind: 'score'; items: readonly TemplateField[] }
  | { kind: 'list'; columns: readonly [string, string]; mode: 'pct' | 'sum' }
  | { kind: 'check'; items: readonly { key: string; label: string }[] };

export interface AnalysisModel {
  id: ModelId;
  stage: StageKey;
  name: string;
  en: string;
  source: ModelSource;
  /** 来源说明 */
  origin: string;
  /** 归入哪些「按问题找」 */
  questions: readonly QuestionId[];
  /** 适用的对象，用于关键词查找 */
  objects: readonly string[];
  intro: string;
  /** 使用步骤，每步附一句提醒 */
  steps: readonly (readonly [string, string])[];
  misuse: string;
  /** 案例中的人物和数字均为虚构 */
  caseStudy: { title: string; story: string };
  spec: TemplateSpec;
  /** 模型模版的结构说明 */
  templateNotes: readonly string[];
}

export const MODELS: readonly AnalysisModel[] = [
  {
    id: 'scqa',
    stage: 'frame',
    name: 'SCQA 开场结构',
    en: 'Situation – Complication – Question – Answer',
    source: 'common',
    origin: '麦肯锡常用，在《金字塔原理》一书中被系统阐述',
    questions: ['q-tell'],
    objects: ['问题'],
    intro: '用四句话把“为什么要谈这件事”讲清楚：情境、冲突、疑问、答案。适合在汇报开头、项目立项、写问题说明时使用，让对方在最短时间内明白事情的原委和你的结论。',
    steps: [
      ['写情境：对方本来就认同的事实或背景', '只写对方知道的，不要在这里展开细节'],
      ['写冲突：出现了什么变化、障碍或风险', '这是引起对方注意的关键一句'],
      ['提出疑问：由前面的情境和冲突自然引出的问题', '一句话，不要带答案'],
      ['给出答案：你对这个问题的核心回答', '先说结论，细节留到后面'],
    ],
    misuse: '常见误用：把情境写得很长；冲突里夹着答案；疑问和答案对不上。',
    caseStudy: {
      title: '质量部向厂长提出“先集中检验资源，再决定是否增员”',
      story: '情境：客户每年审核两次，来料批次比上年增加两成。冲突：近三个月出现 4 起漏检，导致客户投诉。疑问：怎样在不大幅增加成本的前提下减少漏检？答案：把检验力量集中到 3 类高风险物料，预计三个月内投诉减少一半，再决定是否增员。',
    },
    spec: {
      kind: 'form',
      fields: [
        { key: 's', label: '情境（对方认同的事实）', hint: '例如：客户每年审核两次' },
        { key: 'c', label: '冲突（出现了什么变化或风险）', hint: '例如：近三个月出现 4 起漏检' },
        { key: 'q', label: '疑问（由此引出的问题）', hint: '一句话' },
        { key: 'a', label: '答案（你的核心结论）', hint: '先说结论' },
      ],
    },
    templateNotes: ['情境：背景事实', '冲突：变化或风险', '疑问：要回答的问题', '答案：核心结论'],
  },
  {
    id: 'mece',
    stage: 'frame',
    name: 'MECE 原则',
    en: 'Mutually Exclusive, Collectively Exhaustive',
    source: 'mck',
    origin: '麦肯锡提出',
    questions: ['q-drop'],
    objects: ['问题'],
    intro: '拆分问题时做到“相互独立、完全穷尽”：各部分之间不重叠，合在一起没有遗漏。它不是一张单独的表，而是检查逻辑树、分类、方案是否严密的一把尺子。',
    steps: [
      ['先确定拆分的维度，例如按来源、按流程环节、按时间', '一次只用一个维度'],
      ['按这个维度把问题拆成几部分', '每一层用同一个维度'],
      ['检查是否重叠：有没有一件事同时属于两个部分', '有重叠就换维度或重新划分'],
      ['检查是否遗漏：把各部分合起来，是否等于原来的整体', '可以加“其他”，但里面的内容不能太多'],
    ],
    misuse: '常见误用：同一层里混用两个维度；为了追求穷尽列出很多没有意义的类别。',
    caseStudy: {
      title: '拆解“客户投诉增多”',
      story: '按投诉来源拆成来料、制程、包装运输、服务响应四类，彼此不重叠；再逐类按严重程度细分。统计后发现制程类占 62%，于是把主要精力放在制程。',
    },
    spec: { kind: 'tree', root: '要拆解的问题' },
    templateNotes: ['第一层：问题本身', '第二层：按一个维度拆出的几个部分', '第三层：每个部分的进一步细分', '右侧自查：是否重叠、是否遗漏'],
  },
  {
    id: 'tree',
    stage: 'frame',
    name: '逻辑树',
    en: 'Issue / Logic Tree',
    source: 'common',
    origin: '麦肯锡常用方法',
    questions: ['q-drop'],
    objects: ['问题', '业务'],
    intro: '把一个问题像树一样逐层拆开，直到每一根枝条都可以单独分析和落实。常见的有三种：问“为什么”的问题树、找原因的原因树、比较做法的决策树。',
    steps: [
      ['把问题写成一句明确的话，放在树根', '包含对象、时间和指标'],
      ['选择拆分维度，拆出第一层分支', '每个分支互不重叠'],
      ['对重要分支继续向下拆', '一般拆到第三层即可'],
      ['标出数据支持或经验判断的关键分支', '把资源集中到这些分支上'],
      ['把需要行动的分支转成任务', '在本演示中可以直接转成任务'],
    ],
    misuse: '常见误用：不同分支的颗粒度相差很大；拆到过细而无法分析。',
    caseStudy: {
      title: '分析“交期延误率从 5% 上升到 9%”',
      story: '第一层按流程拆成：排产、采购、生产、发货。数据表明采购环节延误占比最高，继续拆成供应商延期、来料不合格两类；再拆发现两家新供应商的来料不合格占了大头，于是安排对这两家供应商进行辅导审核。',
    },
    spec: { kind: 'tree', root: '要分析的问题' },
    templateNotes: ['树根：问题', '第一层：主要环节或类别', '第二、三层：具体原因', '标记：有数据支持的关键分支'],
  },
  {
    id: 'hypothesis',
    stage: 'frame',
    name: '假设驱动',
    en: 'Hypothesis-driven Problem Solving',
    source: 'common',
    origin: '麦肯锡常用方法',
    questions: ['q-check'],
    objects: ['问题', '业务'],
    intro: '在时间有限时，先根据现有信息提出一个初步的答案（假设），再围绕它收集证据：证实就深化，证伪就换一个假设。它能让分析始终围绕“要回答什么”，而不是漫无目的地收集资料。',
    steps: [
      ['写出你的初步答案', '必须是一句可以被证明或推翻的话'],
      ['写出支持这个答案的三条主要依据', '来自经验、数据或访谈'],
      ['列出还缺少哪些信息、怎样获取', '优先获取成本低的'],
      ['验证并记录结果', '证据不支持时，及时更换假设'],
    ],
    misuse: '常见误用：先有结论再只找支持它的证据；假设写得太模糊，无法验证。',
    caseStudy: {
      title: '查找某产品不良率上升的原因',
      story: '初步假设：不良率上升与两周前更换的一批原材料有关。依据：更换时间与不良上升时间吻合；不良集中在同一工序。需要补充的信息：两批材料的检验记录对比。核对后发现新批次的某个参数偏上限，调整进货标准后不良率回落。',
    },
    spec: {
      kind: 'form',
      fields: [
        { key: 'h', label: '初步答案（假设）', hint: '一句可以被验证的话' },
        { key: 'e', label: '主要依据', hint: '每行一条' },
        { key: 'n', label: '还缺什么信息、怎样获取', hint: '每行一条' },
        { key: 'r', label: '验证结果与结论', hint: '证实、证伪，以及下一步' },
      ],
    },
    templateNotes: ['假设', '依据', '待验证的信息', '结论'],
  },
  {
    id: 'horizon',
    stage: 'decide',
    name: '三层面增长',
    en: 'Three Horizons of Growth',
    source: 'mck',
    origin: '麦肯锡提出',
    questions: ['q-first', 'q-new'],
    objects: ['业务'],
    intro: '把要做的事分成三个层面：第一层面守护并改善当前的业务，第二层面培育新兴业务，第三层面开创未来的机会。用它检查资源是否只顾眼前，或者过度押注远方。',
    steps: [
      ['列出团队正在做的全部业务或事项', '先不分类，全部列出'],
      ['把维持当前收入和效率的事项放进第一层面', '通常是当前最主要的工作'],
      ['把近期已经有起色、可以做大的事项放进第二层面', '需要投入更多资源'],
      ['把还处于探索阶段的机会放进第三层面', '允许失败'],
      ['检查三个层面的投入比例是否合理', '没有固定比例，关键是三个层面都有安排'],
    ],
    misuse: '常见误用：把第三层面的事项当成第二层面来考核短期结果。',
    caseStudy: {
      title: '质量部门规划三年的工作重心',
      story: '第一层面：稳定出货检验、降低漏检。第二层面：把质量管理从事后检验推进到过程预防，开展制程能力提升项目。第三层面：探索用生产数据提前预警质量风险。部门据此决定把两成精力投入到第二层面。',
    },
    spec: {
      kind: 'cols',
      cols: [
        { key: 'h1', label: '第一层面：守护和改善当前业务', hint: '当前的主要工作' },
        { key: 'h2', label: '第二层面：发展新兴业务', hint: '已有起色、可以做大' },
        { key: 'h3', label: '第三层面：开创未来机会', hint: '探索性的事项' },
      ],
    },
    templateNotes: ['第一层面：当前业务', '第二层面：新兴业务', '第三层面：未来机会'],
  },
  {
    id: 'matrix',
    stage: 'decide',
    name: '影响—难度矩阵',
    en: 'Impact / Effort Matrix',
    source: 'common',
    origin: '通用工具，麦肯锡常用，并非其原创',
    questions: ['q-first'],
    objects: ['问题', '业务', '个人'],
    intro: '把手头的几件事按“影响大不大”和“难不难”放进四个格子里，用来决定先做什么。做法简单，适合团队一起排序。',
    steps: [
      ['把候选项逐条写出来', '五到十项为宜'],
      ['逐项判断影响大小和实施难度', '用数据或经验，不凭感觉'],
      ['把每一项放进对应的格子', '先选中事项，再点击格子'],
      ['先做“影响大、难度小”的事；安排专人处理“影响大、难度大”的事', '“影响小”的事可以暂缓或交给他人'],
    ],
    misuse: '常见误用：所有事都被评为“影响大”；难度只考虑成本，不考虑所需时间。',
    caseStudy: {
      title: '质量部安排本季度五项工作',
      story: '“高风险物料加严检验”影响大、难度小，立即执行。“修订检验标准”影响大、难度大，安排专人负责。“增加办公设备”影响小、难度小，顺带处理。“全员质量培训”影响小、难度大，本季度暂缓。',
    },
    spec: {
      kind: 'zones',
      rows: ['难度大', '难度小'],
      columns: ['影响小', '影响大'],
    },
    templateNotes: ['横轴：影响小 → 影响大', '纵轴：难度大 → 难度小', '事项放进对应的格子'],
  },
  {
    id: 'nine',
    stage: 'decide',
    name: 'GE-麦肯锡九宫格',
    en: 'GE–McKinsey Nine-Box Matrix',
    source: 'mck',
    origin: '麦肯锡开发',
    questions: ['q-new'],
    objects: ['业务'],
    intro: '用“市场吸引力”和“自身竞争实力”两个维度，把多项业务或产品放进九个格子里，帮助决定把资源投给谁、维持谁、退出谁。',
    steps: [
      ['列出需要比较的业务或产品', '三到九项'],
      ['给每一项的市场吸引力打分：市场规模、增长、竞争程度', '分成低、中、高'],
      ['给每一项的自身实力打分：份额、技术、成本、质量', '分成弱、中、强'],
      ['把每一项放进九宫格', '左下角优先投入，右上角考虑维持或退出'],
      ['检查投入是否与判断一致', '据此调整资源分配'],
    ],
    misuse: '常见误用：打分没有依据；只做一次，不随市场变化更新。',
    caseStudy: {
      title: '一家小厂比较四条产品线',
      story: 'A 产品市场吸引力和自身实力都高，加大投入；B 产品市场吸引力高但实力一般，先补能力；C 产品市场萎缩但自身有优势，维持并控制投入；D 产品两项都低，逐步退出。厂里据此把明年的设备预算投向 A 产品。',
    },
    spec: {
      kind: 'zones',
      rows: ['实力强', '实力中', '实力弱'],
      columns: ['吸引力低', '吸引力中', '吸引力高'],
    },
    templateNotes: ['横轴：市场吸引力（低 / 中 / 高）', '纵轴：自身竞争实力（强 / 中 / 弱）', '业务或产品放进对应的格子'],
  },
  {
    id: 'pareto',
    stage: 'do',
    name: '80/20 分析',
    en: 'Pareto Analysis',
    source: 'common',
    origin: '通用方法（帕累托原则），麦肯锡常用，并非其原创',
    questions: ['q-drop'],
    objects: ['业务', '问题'],
    intro: '多数问题往往来自少数原因。把各类原因按数量从大到小排列，算出累计占比，找出最值得先处理的几类。',
    steps: [
      ['确定要统计的问题和分类方式', '分类方式要互不重叠'],
      ['统计每类的数量并从大到小排列', '至少统计一个月的数据'],
      ['计算累计占比', '本演示会自动计算'],
      ['找出累计占比达到八成左右的几类', '它们就是重点'],
      ['只针对这几类制定措施', '不要同时处理所有类别'],
    ],
    misuse: '常见误用：分类过粗；数据量太小，结论不可靠。',
    caseStudy: {
      title: '统计一个月内的 126 起来料不合格',
      story: '按不合格类型排列：尺寸超差 52 起、外观划伤 34 起、材质证明缺失 21 起、包装破损 12 起、其他 7 起。前三类累计占 85%，于是先针对这三类与供应商约定改进措施。',
    },
    spec: {
      kind: 'list',
      columns: ['原因类别', '数量（起）'],
      mode: 'pct',
    },
    templateNotes: ['第一列：原因类别', '第二列：数量', '自动计算：占比和累计占比'],
  },
  {
    id: 'bridge',
    stage: 'do',
    name: '指标桥',
    en: 'Bridge / Waterfall Analysis',
    source: 'common',
    origin: '麦肯锡常用方法',
    questions: ['q-drop'],
    objects: ['业务'],
    intro: '把一个指标从“期初”到“期末”的变化，拆成几项各自造成的影响，一项一项搭成一座桥。它能清楚回答“指标为什么变了”。',
    steps: [
      ['写下期初值和期末值', '两个值的统计口径要一致'],
      ['列出造成变化的各项因素', '每一项单独估算影响'],
      ['检查各项影响之和是否等于总变化', '不相等说明有遗漏或重复'],
      ['把影响最大的两项作为主要结论', '通常两项就解释了大部分变化'],
    ],
    misuse: '常见误用：各项的影响有重叠；统计口径前后不一致。',
    caseStudy: {
      title: '分析质量成本从 20 万元上升到 26 万元',
      story: '期初 20 万元。其中：返工增加 4 万元，客户索赔增加 2.5 万元，检验费用减少 0.5 万元。期末 26 万元。返工是最大的来源，于是把返工作为下一阶段的改善重点。',
    },
    spec: {
      kind: 'list',
      columns: ['变动项', '金额（万元）'],
      mode: 'sum',
    },
    templateNotes: ['第一行：期初值', '中间各行：每项变动（增加为正、减少为负）', '最后一行：期末值', '自动计算：逐项累计'],
  },
  {
    id: 'driver',
    stage: 'do',
    name: '价值驱动树',
    en: 'Value Driver Tree',
    source: 'common',
    origin: '麦肯锡常用方法',
    questions: ['q-drop'],
    objects: ['业务'],
    intro: '把最终关心的结果（例如利润或合格率）逐层拆成可以采取措施的具体因素，形成一棵树，用来找到最有效的着力点。',
    steps: [
      ['把最终结果写在最上方', '例如利润、合格率、交付准时率'],
      ['按计算关系拆成下一层', '例如：利润 = 收入 − 成本'],
      ['继续拆到可以采取措施的具体因素', '例如：成本中的返工成本'],
      ['用数据标出差距最大的几个因素', '它们就是改善的重点'],
    ],
    misuse: '常见误用：拆到无法获取数据的因素；只拆不排优先级。',
    caseStudy: {
      title: '提高某车间的利润率',
      story: '利润拆成收入和成本，成本拆成材料、人工、制造费用，制造费用再拆出返工成本。数据显示返工成本比同行业高出约三分之一，改善重点落在降低返工上。',
    },
    spec: { kind: 'tree', root: '最终指标' },
    templateNotes: ['树根：最终结果', '中间层：计算关系的分解', '末端：可以采取措施的因素'],
  },
  {
    id: 'seven',
    stage: 'do',
    name: '麦肯锡 7S',
    en: 'McKinsey 7S Framework',
    source: 'mck',
    origin: '麦肯锡开发',
    questions: ['q-org'],
    objects: ['组织'],
    intro: '从战略、结构、制度、风格、员工、技能、共同价值观七个方面检视一个组织，看它们是否彼此一致。推行变革效果不好时，常常是某几个方面没有跟上。',
    steps: [
      ['逐项给七个方面的现状打分', '一到五分，凭团队共识'],
      ['把每项分数写出来', '本演示会画出各项的分数'],
      ['找出分数明显偏低的项目', '它们就是短板'],
      ['检查各项目标状态是否一致', '例如战略变了，制度和技能是否跟着变'],
      ['针对短板制定改进措施', '一次集中解决一到两项'],
    ],
    misuse: '常见误用：只关注“硬件”（战略、结构、制度），忽视“软件”（风格、员工、技能、价值观）。',
    caseStudy: {
      title: '推行“首件必检”制度三个月，执行率只有一半',
      story: '七项打分：战略 4 分、结构 4 分、制度 3 分、风格 2 分、员工 3 分、技能 2 分、共同价值观 3 分。短板是风格和技能：班组长自己没有带头执行，新员工也不熟悉检验方法。改进措施是班组长带头示范，并安排新员工实际操作练习。两个月后执行率提高到九成。',
    },
    spec: {
      kind: 'score',
      items: [
        { key: 'strategy', label: '战略', hint: '方向和目标是否清楚' },
        { key: 'structure', label: '结构', hint: '分工和汇报关系是否合理' },
        { key: 'systems', label: '制度', hint: '流程和规定是否支持目标' },
        { key: 'style', label: '风格', hint: '管理者的做事方式' },
        { key: 'staff', label: '员工', hint: '人员数量和状态' },
        { key: 'skills', label: '技能', hint: '是否具备所需能力' },
        { key: 'values', label: '共同价值观', hint: '团队共同认可的准则' },
      ],
    },
    templateNotes: ['七项逐项打分（一到五分）', '自动显示：各项分数', '自动显示：最弱的一项'],
  },
  {
    id: 'scp',
    stage: 'do',
    name: 'SCP 行业分析',
    en: 'Structure – Conduct – Performance',
    source: 'common',
    origin: '源自经济学研究，咨询公司常用，并非麦肯锡原创',
    questions: ['q-new'],
    objects: ['业务'],
    intro: '从“行业结构”“企业行为”“经营绩效”三个方面及其相互影响来理解一个行业，帮助判断进入某个市场是否有利。',
    steps: [
      ['描述行业结构：竞争者数量、客户集中度、进入难度', '用数据说明'],
      ['观察企业在这样的结构下通常怎样行动', '例如价格、质量、服务的做法'],
      ['看这些行动带来怎样的绩效', '关注利润水平和稳定性'],
      ['判断自己进入后能否改变或适应这种结构', '这是最终要回答的问题'],
    ],
    misuse: '常见误用：三个方面各写各的，没有分析它们之间的关系。',
    caseStudy: {
      title: '考虑是否进入某类汽车零部件市场',
      story: '行业结构：客户集中在少数几家整车厂，进入需要通过长时间认证。企业行为：现有供应商普遍靠稳定质量和快速响应取胜，价格竞争较少。绩效：合格供应商的利润率稳定。判断：公司的质量水平达标，主要门槛是认证周期，决定先从非关键零件切入。',
    },
    spec: {
      kind: 'cols',
      cols: [
        { key: 's', label: '行业结构', hint: '竞争者、客户、进入难度' },
        { key: 'c', label: '企业行为', hint: '价格、质量、服务等做法' },
        { key: 'p', label: '经营绩效', hint: '利润、增长、稳定性' },
      ],
    },
    templateNotes: ['行业结构', '企业行为', '经营绩效'],
  },
  {
    id: 'journey',
    stage: 'do',
    name: '消费者决策旅程',
    en: 'Consumer Decision Journey',
    source: 'mck',
    origin: '麦肯锡发表',
    questions: [],
    objects: ['客户'],
    intro: '把客户从产生需求到最终成为推荐者的过程，分成考虑、评估、购买、体验、拥护几个环节，用来找出在哪一个环节最能赢得客户。对企业客户同样适用。',
    steps: [
      ['按环节梳理客户实际经历的步骤', '先访谈或观察，不要凭想象'],
      ['找出客户在每个环节最在意什么', '列出关键触点'],
      ['看自己团队在哪些环节做得好、哪些薄弱', '有客户反馈数据更有说服力'],
      ['把资源投入到最薄弱且最影响决定的环节', '通常是一两个环节'],
    ],
    misuse: '常见误用：只关注“购买”环节，忽视体验和推荐。',
    caseStudy: {
      title: '一家小厂希望获得更多回头客',
      story: '梳理发现：客户在评估环节最看重样品是否按时交付，在体验环节最在意反馈速度。公司在样品按时交付方面表现一般，于是设立“样品三个工作日内发出”的规定，半年后回头客比例明显提高。',
    },
    spec: {
      kind: 'cols',
      cols: [
        { key: 'c1', label: '考虑', hint: '客户怎样产生需求、想到谁' },
        { key: 'c2', label: '评估', hint: '客户比较哪些方面' },
        { key: 'c3', label: '购买', hint: '下单过程是否顺畅' },
        { key: 'c4', label: '体验', hint: '使用过程中的感受' },
        { key: 'c5', label: '拥护', hint: '客户是否愿意推荐' },
      ],
    },
    templateNotes: ['考虑', '评估', '购买', '体验', '拥护'],
  },
  {
    id: 'pyramid',
    stage: 'tell',
    name: '金字塔原理',
    en: 'The Pyramid Principle',
    source: 'mck',
    origin: '麦肯锡提出',
    questions: ['q-tell'],
    objects: ['问题', '业务'],
    intro: '把结论放在最上面，下面用几组相互独立、合起来完整的理由支撑，每组理由再由具体事实支撑。读的人可以在最短时间内抓住重点，也可以按需往下看细节。',
    steps: [
      ['用一句话写出核心结论', '结论必须明确回答问题'],
      ['写出支撑结论的三到五条主要理由', '理由之间不重叠'],
      ['为每条理由补充事实和数据', '一层只回答上一层的一个问题'],
      ['从上到下读一遍，检查是否连贯', '每一层都能回答“为什么会这样”'],
    ],
    misuse: '常见误用：先铺陈大量背景再给结论；理由之间互相包含。',
    caseStudy: {
      title: '向厂长汇报“为什么需要增加一台检测设备”',
      story: '核心结论：建议下季度添置一台检测设备。理由一：现有设备满负荷，高峰期样品要排队两天。理由二：外送检测每次成本高且周期长。理由三：新设备一年可收回投入。每条理由下面附上具体数据。厂长在一分钟内就了解了全貌并做出决定。',
    },
    spec: { kind: 'tree', root: '核心结论（一句话）' },
    templateNotes: ['顶层：核心结论', '第二层：三到五条主要理由', '第三层：支撑每条理由的事实和数据'],
  },
  {
    id: 'story',
    stage: 'tell',
    name: '故事线与“So What”',
    en: 'Storyboard and “So What”',
    source: 'common',
    origin: '麦肯锡常用方法',
    questions: ['q-tell'],
    objects: ['问题', '业务'],
    intro: '把一页页的分析串成一个有开头、有冲突、有答案、有行动请求的故事；每分析完一项都追问一句“这说明什么”，避免汇报只罗列事实。',
    steps: [
      ['按情境、冲突、疑问、答案写出故事主线', '可以借助 SCQA 开场结构'],
      ['把每页分析对应到主线的相应位置', '没有对应位置的内容删掉'],
      ['对每页追问“这说明什么”，把结论写成标题', '不要用“分析结果”这类没有信息的标题'],
      ['最后明确希望对方做什么决定', '行动请求要具体'],
    ],
    misuse: '常见误用：把所有做过的工作都放进去；每页只有图表没有结论。',
    caseStudy: {
      title: '汇报降低不良率的改进方案',
      story: '故事主线：情境是车间不良率长期在 3% 左右；冲突是本月上升到 5%；疑问是原因是什么、怎么办；答案是主要来自两台老旧设备，建议安排检修并调整参数。每页标题直接写结论，例如“八成的不良来自 3 号和 5 号设备”。最后请厂长批准停机检修两天。',
    },
    spec: {
      kind: 'cols',
      cols: [
        { key: 's', label: '情境', hint: '背景事实' },
        { key: 'c', label: '冲突', hint: '发生了什么变化' },
        { key: 'q', label: '疑问', hint: '需要回答的问题' },
        { key: 'a', label: '答案与关键论据', hint: '结论和支撑它的分析' },
        { key: 'r', label: '行动请求', hint: '希望对方做什么决定' },
      ],
    },
    templateNotes: ['情境', '冲突', '疑问', '答案与关键论据', '行动请求'],
  },
  {
    id: 'influence',
    stage: 'review',
    name: '变革影响模型',
    en: 'The Influence Model',
    source: 'mck',
    origin: '麦肯锡提出',
    questions: ['q-org'],
    objects: ['组织'],
    intro: '员工之所以愿意按新的方式做事，通常需要四个条件同时具备：看到领导带头做、自己理解并认同、制度和机制支持、具备所需的能力。推行变革收效不佳时，用它逐项检查缺了什么。',
    steps: [
      ['列出正在推行的变革', '一句话说明'],
      ['逐项检查四个条件：领导是否以身作则、员工是否理解认同、制度是否支持、能力是否具备', '有证据才算是具备'],
      ['找出缺失或薄弱的条件', '多数失败的原因在后三项'],
      ['针对薄弱条件采取措施', '例如调整考核办法、提供培训'],
      ['推行一段时间后再检查一次', '变革需要持续跟进'],
    ],
    misuse: '常见误用：只做培训，不调整制度；领导自己不做，只要求员工做。',
    caseStudy: {
      title: '推广新的过程巡检表，一个月后使用率不足三成',
      story: '检查四个条件：领导带头——班组长没有按表巡检；理解认同——员工认为这只是多一道手续；制度支持——巡检结果没有任何用途；能力——多数员工会用。结论是前三个条件都不具备。措施：班组长带头、说明用途、把巡检结果用于每日例会。',
    },
    spec: {
      kind: 'cols',
      cols: [
        { key: 'a', label: '树立榜样', hint: '领导和意见带头是否以身作则' },
        { key: 'b', label: '理解与认同', hint: '员工是否理解并认同为什么要改' },
        { key: 'c', label: '制度与机制', hint: '考核、流程、工具是否支持新做法' },
        { key: 'd', label: '能力建设', hint: '员工是否具备所需的能力' },
      ],
    },
    templateNotes: ['树立榜样', '理解与认同', '制度与机制', '能力建设'],
  },
  {
    id: 'tests',
    stage: 'review',
    name: '战略十测',
    en: 'Ten Tests of Strategy',
    source: 'mck',
    origin: '麦肯锡提出',
    questions: ['q-check'],
    objects: ['业务'],
    intro: '用十个问题检验一项战略或计划是否站得住，例如它能否让企业在市场上胜出、优势能否持续、是否考虑了不确定性、是否已经转化为行动计划等。（十条的表述为我们的概括，实施前会核对原始出处。）',
    steps: [
      ['逐条阅读十个问题', '每条回答“是”或“否”'],
      ['对回答“否”的条目写出原因', '这是需要补课的地方'],
      ['看“否”集中在哪些方面', '集中出现说明问题较大'],
      ['补强之后再测一次', '战略调整后应重新检验'],
    ],
    misuse: '常见误用：为了得到高分而勉强回答“是”。',
    caseStudy: {
      title: '检验“两年内把某产品做成行业前三”的战略',
      story: '十条中有四条回答“否”：没有说明靠什么持续领先、没有考虑主要客户流失的风险、对市场份额的假设缺少依据、还没有形成分阶段的行动计划。管理团队据此补充了应对方案，并把目标改为先进入前五。',
    },
    spec: {
      kind: 'check',
      items: [
        { key: 't1', label: '这项战略能否让企业在市场上胜出' },
        { key: 't2', label: '与竞争对手相比，是否处于领先位置' },
        { key: 't3', label: '优势是否能够持续，不容易被模仿' },
        { key: 't4', label: '是否发挥了企业真正擅长的地方' },
        { key: 't5', label: '是否充分考虑了不确定性' },
        { key: 't6', label: '是否在坚持与灵活之间取得平衡' },
        { key: 't7', label: '是否识别出必须成立的关键假设' },
        { key: 't8', label: '判断是否受到主观偏好的影响' },
        { key: 't9', label: '团队是否有决心付诸行动' },
        { key: 't10', label: '是否已经转化为具体的行动计划' },
      ],
    },
    templateNotes: ['十条问题，逐条回答“是”或“否”', '自动统计：回答“是”的条数'],
  }
];

/** 演示里的草稿示例（内容为虚构，需要本人确认或修改）。字段名沿用演示 */
export type DraftExample =
  | { v: Record<string, string> }
  | { nodes: { id: string; p: string | null; text: string }[]; sel: string }
  | { cards: { id: string; col: string; text: string }[] }
  | { items: { id: string; text: string; zone: string }[]; sel: string | null }
  | { s: Record<string, number> }
  | { rows: { id: string; l: string; v: string }[] }
  | { c: Record<string, 0 | 1> };

export const DRAFTS: Record<ModelId, DraftExample> = {
  scqa: {
    v: {
      s: '客户每年审核两次，来料批次比上年增加两成。',
      c: '近三个月出现 4 起漏检，导致客户投诉。',
      q: '怎样在不大幅增加成本的前提下减少漏检？',
      a: '把检验力量集中到 3 类高风险物料，预计三个月内投诉减少一半，再决定是否增员。',
    },
  },
  mece: {
    nodes: [
      { id: 'r', p: null, text: '客户投诉增多' },
      { id: 'a', p: 'r', text: '来料问题' },
      { id: 'b', p: 'r', text: '制程问题' },
      { id: 'c', p: 'r', text: '包装运输问题' },
      { id: 'd', p: 'r', text: '服务响应问题' },
      { id: 'b1', p: 'b', text: '设备参数漂移' },
      { id: 'b2', p: 'b', text: '员工操作不规范' },
    ],
    sel: 'r',
  },
  tree: {
    nodes: [
      { id: 'r', p: null, text: '交期延误率从 5% 上升到 9%' },
      { id: 'a', p: 'r', text: '排产环节' },
      { id: 'b', p: 'r', text: '采购环节' },
      { id: 'c', p: 'r', text: '生产环节' },
      { id: 'd', p: 'r', text: '发货环节' },
      { id: 'b1', p: 'b', text: '供应商延期' },
      { id: 'b2', p: 'b', text: '来料不合格' },
    ],
    sel: 'b2',
  },
  hypothesis: {
    v: { h: '不良率上升与两周前更换的一批原材料有关。', e: '更换时间与不良上升时间吻合\n不良集中在同一工序', n: '对比两批材料的检验记录', r: '（待填写）' },
  },
  horizon: {
    cards: [
      { id: 'x1', col: 'h1', text: '稳定出货检验、降低漏检' },
      { id: 'x2', col: 'h2', text: '从事后检验推进到过程预防' },
      { id: 'x3', col: 'h3', text: '探索用生产数据提前预警质量风险' },
    ],
  },
  matrix: {
    items: [
      { id: 'i1', text: '高风险物料加严检验', zone: '' },
      { id: 'i2', text: '修订检验标准', zone: '' },
      { id: 'i3', text: '增加办公设备', zone: '' },
    ],
    sel: 'i1',
  },
  nine: {
    items: [
      { id: 'i1', text: 'A 产品', zone: '' },
      { id: 'i2', text: 'B 产品', zone: '' },
      { id: 'i3', text: 'C 产品', zone: '' },
      { id: 'i4', text: 'D 产品', zone: '' },
    ],
    sel: 'i1',
  },
  pareto: {
    rows: [
      { id: 'g1', l: '尺寸超差', v: '52' },
      { id: 'g2', l: '外观划伤', v: '34' },
      { id: 'g3', l: '材质证明缺失', v: '21' },
      { id: 'g4', l: '包装破损', v: '12' },
      { id: 'g5', l: '其他', v: '7' },
    ],
  },
  bridge: {
    rows: [
      { id: 'g1', l: '期初质量成本', v: '20' },
      { id: 'g2', l: '返工增加', v: '4' },
      { id: 'g3', l: '客户索赔增加', v: '2.5' },
      { id: 'g4', l: '检验费用减少', v: '-0.5' },
      { id: 'g5', l: '期末质量成本', v: '26' },
    ],
  },
  driver: {
    nodes: [
      { id: 'r', p: null, text: '车间利润' },
      { id: 'a', p: 'r', text: '收入' },
      { id: 'b', p: 'r', text: '成本' },
      { id: 'b1', p: 'b', text: '材料成本' },
      { id: 'b2', p: 'b', text: '人工成本' },
      { id: 'b3', p: 'b', text: '制造费用' },
      { id: 'b31', p: 'b3', text: '返工成本' },
    ],
    sel: 'b31',
  },
  seven: {
    s: { strategy: 4, structure: 4, systems: 3, style: 2, staff: 3, skills: 2, values: 3 },
  },
  scp: {
    cards: [
      { id: 'x1', col: 's', text: '客户集中在少数几家，进入需要长期认证' },
      { id: 'x2', col: 'c', text: '供应商靠稳定质量和快速响应取胜' },
      { id: 'x3', col: 'p', text: '合格供应商利润率稳定' },
    ],
  },
  journey: {
    cards: [
      { id: 'x1', col: 'c2', text: '最看重样品是否按时交付' },
      { id: 'x2', col: 'c4', text: '最在意反馈速度' },
    ],
  },
  pyramid: {
    nodes: [
      { id: 'r', p: null, text: '建议下季度添置一台检测设备' },
      { id: 'a', p: 'r', text: '现有设备满负荷，样品排队两天' },
      { id: 'b', p: 'r', text: '外送检测成本高、周期长' },
      { id: 'c', p: 'r', text: '新设备一年可收回投入' },
    ],
    sel: 'r',
  },
  story: {
    cards: [
      { id: 'x1', col: 's', text: '车间不良率长期在 3% 左右' },
      { id: 'x2', col: 'c', text: '本月上升到 5%' },
      { id: 'x3', col: 'q', text: '原因是什么、怎么办' },
      { id: 'x4', col: 'a', text: '八成不良来自 3 号和 5 号设备' },
      { id: 'x5', col: 'r', text: '请批准停机检修两天' },
    ],
  },
  influence: {
    cards: [
      { id: 'x1', col: 'a', text: '班组长没有按表巡检' },
      { id: 'x2', col: 'b', text: '员工认为这只是多一道手续' },
      { id: 'x3', col: 'c', text: '巡检结果没有任何用途' },
      { id: 'x4', col: 'd', text: '多数员工会用' },
    ],
  },
  tests: {
    c: { t1: 1, t3: 0, t7: 0, t9: 1, t10: 0 },
  },
};

/* ==================== 工作模版 ==================== */

export type WorkKind = 'builtin' | 'team';

/** 内置项目模板的使用说明；模板内容以模板市场的目录为准 */
export interface BuiltinWorkMeta {
  stage: StageKey;
  intro: string;
  steps: readonly string[];
  example: string;
}

export const BUILTIN_WORK_META: Record<BuiltinTemplateId, BuiltinWorkMeta> = {
  'tpl-okr-quarterly': {
    stage: 'decide',
    intro: '按季度设定目标与关键结果，并跟踪完成情况。',
    steps: ['打开后查看模板包含的目标和项目', '点击「一键部署」，生成到团队的目标和项目里', '按本季度实际情况修改名称、负责人和截止时间'],
    example: '质量部在季度初部署，得到 2 个目标和 2 个跟踪项目。',
  },
  'tpl-personal-growth': {
    stage: 'decide',
    intro: '把个人成长目标拆成可执行的计划。',
    steps: ['查看模板内容', '一键部署后改成自己的目标', '定期回顾进度'],
    example: '新入职的检验员部署后，得到一份可以按自己岗位调整的成长计划。',
  },
  'tpl-startup-mvp': {
    stage: 'decide',
    intro: '用最小的投入验证一个想法是否可行。',
    steps: ['查看模板内容', '一键部署', '把项目分配给成员，并在项目里添加验证任务'],
    example: '评估一套新的巡检方式是否值得推广。',
  },
  'tpl-product-launch': {
    stage: 'do',
    intro: '管理一次产品发布从准备到上线的全部事项。',
    steps: ['查看模板内容', '一键部署', '按发布时间在项目里添加任务并设置截止时间'],
    example: '新品试产转量产时使用。',
  },
  'tpl-manufacturing-qc': {
    stage: 'do',
    intro: '建立从来料到出货的品质管理项目。',
    steps: ['查看模板内容', '一键部署', '指定各环节负责人'],
    example: '一家 80 人的工厂部署后，得到来料检验、制程管控、客诉分析三个项目。',
  },
  'tpl-team-onboarding': {
    stage: 'do',
    intro: '帮助新成员按步骤完成入职。',
    steps: ['查看模板内容', '一键部署', '为新成员分配项目，并添加入职任务'],
    example: '新员工入职第一周使用。',
  },
  'tpl-course-project': {
    stage: 'review',
    intro: '管理一门课程从设计到上线的流程。',
    steps: ['查看模板内容', '一键部署', '安排讲师和时间'],
    example: '内部培训课程上线时使用。',
  },
  'tpl-finance-risk': {
    stage: 'review',
    intro: '建立风险识别与控制项目。',
    steps: ['查看模板内容', '一键部署', '补充本团队的风险点'],
    example: '梳理应收账款风险时使用。',
  },
};

/** 团队自己的模板：按类型归入阶段，并给出默认说明（模板自己的简介优先） */
export type TeamTemplateType = Template['type'];

export const TEAM_TEMPLATE_DEFAULTS: Record<TeamTemplateType, BuiltinWorkMeta> = {
  goal: {
    stage: 'decide',
    intro: '团队自己保存的目标模板，可以从它创建目标。',
    steps: ['查看模版内容', '点「从模板创建」，确认名称和说明', '创建后到目标页补充关键结果和期限'],
    example: '每月复制一份，作为当月的改善目标。',
  },
  project: {
    stage: 'do',
    intro: '团队自己保存的项目模板，可以从它创建项目。',
    steps: ['查看模版内容', '点「从模板创建」，确认名称和说明', '创建后到项目页指定负责人和时间'],
    example: '每年初复制一份，作为本年度的供应商审核项目。',
  },
  task: {
    stage: 'do',
    intro: '团队自己保存的任务模板，可以从它创建一项任务。',
    steps: ['查看模版内容', '点「从模板创建」，直接生成一项任务', '创建后到任务页指定负责人和截止时间'],
    example: '处理客户投诉时，用它创建一项 8D 报告任务。',
  },
  document: {
    stage: 'tell',
    intro: '团队自己保存的文档模板，可以用它新建笔记。',
    steps: ['查看模版内容', '点「用此模板新建笔记」', '到笔记里填写具体内容'],
    example: '周会记录。',
  },
};

/* ==================== 小工具 ==================== */

const MODEL_INDEX: ReadonlyMap<string, AnalysisModel> = new Map(MODELS.map(m => [m.id, m]));

export function getModel(id: string): AnalysisModel | undefined {
  return MODEL_INDEX.get(id);
}

export function stageName(key: string): string {
  return STAGES.find(s => s.key === key)?.name ?? '';
}

export function categoryName(key: CategoryKey): string {
  return CATEGORY_OPTIONS.find(c => c[0] === key)?.[1] ?? '';
}
