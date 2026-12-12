/**
 * 伙伴页的对话区（优化布局）
 *
 * 对照演示（TBH回归初衷总纲Demo.html）里 viewBuddy 上半部分的「和伙伴说话」卡片：
 * 标题、右侧说明、一行模型按钮（.srcs 里的 .src，选中的带 .on）、对话记录（.chat 里的 .msg，本人发的带 .me）、
 * 输入行（.ask）。结构、类名和文字沿用演示。
 *
 * 回复是真实的，走应用原有的对话路径（与 AiHomepageChat 相同）：
 * 发送 → parseIntent（lib/ai/intentParser，内部调用 callLLM 请求大模型）→ 按意图分三种情况：
 * - 自由对话：chatWithLLM（同一个文件）→ callLLM（lib/ai/llmService）→ 大模型接口
 * - 查询：executeIntent → executeAiAction（lib/ai/aiAgentSystem）。查询只读、不改任何数据，结果直接写进对话
 * - 操作：同上生成动作，先显示出来，本人点「确认执行」之后才交给 store
 * 原有对话组件的约束都保留：等回复时不能再发送；当前助手没有权限的操作不执行；
 * 「AI 设置」里的开关、接口超时和缓存都在原来的函数里，这里不另加判断。
 *
 * 模型按钮：应用里切换模型的地方是「设置」里的「AI 设置」（改的是供应商和模型名称），
 * 但对话路径请求大模型时固定按「简单任务」选模型，设置里的模型名称对对话不生效，应用里也没有本地模型。
 * 所以这三个按钮只在界面上记下当前选的是哪一个，不会改变实际回答的模型。
 */
import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { useStore } from '@/store/useStore';
import type { Action } from '@/store/types';
import { getPreferredAgent } from '@/lib/ai/aiAgentSystem';
import { chatWithLLM, executeIntent, parseIntent } from '@/lib/ai/intentParser';
import { trackAIChat, trackAIIntent } from '@/store/behaviorTracking';
import { analysisPayload, analysisText } from './DemoChatText';
import { countKpis } from './DemoBoardData';
import { localDayText } from './DemoShared';
import { recordPartnerTalk } from '@/lib/assistant/partnerTalks';

interface ChatMessage {
  id: number;
  who: 'me' | 'buddy';
  text: string;
  /** 等本人确认的操作是什么（「我准备执行：」后面的文字） */
  plan?: string;
  /** 确认后才交给 store 的动作（来自 executeIntent） */
  pending?: Action | Action[];
  confirm?: 'pending' | 'executed' | 'cancelled';
  isError?: boolean;
}

/** 模型切换按钮上的三个选项（演示原文） */
const MODELS = ['模型甲', '模型乙', '本地模型'];
/** 对话记录显示最近几条（演示里是最近 5 条） */
const SHOW_COUNT = 5;
const PLACEHOLDER = '试试：帮我写周报 / 我为什么先做审核报告';
/** 意图不够明确时的一句说明 */
const VAGUE_TEXT = '我理解你想做一件事，但还不清楚具体内容。可以说明白一些，例如「创建任务：完成首页设计，优先级A」。';
/** 出错时显示的一句说明 */
const FAIL_TEXT = '伙伴这次没有回答。请稍后再试；如果一直失败，请到「设置」里的「AI 设置」检查。';

/** 出错的回复用演示配色里的红色 */
const ERROR_STYLE = { background: 'var(--red-soft)', color: 'var(--red)' } as const;
/** 演示里气泡内的按钮是白底的 */
const BUBBLE_BUTTON_STYLE = { background: '#fff' } as const;
/** 回复里的换行保留下来（大模型的回答常常分几行） */
const MESSAGE_STYLE = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } as const;

interface DemoChatProps {
  /** 开场第一句（见 DemoChatText 的 chatOpening）；为空时不显示开场那一条 */
  opening: string;
  /** 本人确认并执行了一项操作之后，记进「伙伴做过什么」 */
  log?: (text: string) => void;
}

export function DemoChat({ opening, log }: DemoChatProps) {
  const { state, dispatch } = useStore();
  // 当前助手：与应用原有对话组件的默认取法相同（上次用得最多的那位），这里不提供切换
  const agent = useMemo(() => getPreferredAgent(), []);
  const [model, setModel] = useState(MODELS[0]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  // 是否正在等回复。除了界面状态，这里也记一份：连着点两次发送时，第二次在界面更新之前就能被拦下
  const busy = useRef(false);
  const nextId = useRef(1);

  function push(message: Omit<ChatMessage, 'id'>) {
    setMessages(prev => [...prev, { ...message, id: nextId.current++ }]);
  }

  function patch(id: number, changes: Partial<ChatMessage>) {
    setMessages(prev => prev.map(message => (message.id === id ? { ...message, ...changes } : message)));
  }

  async function send() {
    const text = input.trim();
    if (!text || busy.current) return;
    busy.current = true;
    setTyping(true);
    setInput('');

    // 发给大模型的历史对话：这条消息之前的各轮（出错的提示不算对话）
    const history = messages
      .filter(message => !message.isError)
      .map(message => ({ role: message.who === 'me' ? 'user' as const : 'assistant' as const, content: message.text }));
    recordPartnerTalk();
    push({ who: 'me', text });

    try {
      const intent = await parseIntent(text, {
        itemType: 'task',
        itemTitle: '',
        itemDescription: `团队共有${state.tasks.length}个任务、${state.goals.length}个目标、${state.projects.length}个项目，其中${countKpis(state.tasks, localDayText(new Date())).overdue}个逾期`,
      });
      trackAIIntent(intent.type, intent.actionId, intent.confidence, intent.source, intent.fallback);

      if (intent.type === 'chat') {
        const reply = intent.reply
          ?? await chatWithLLM(text, history, {
            itemType: 'task',
            itemTitle: '全局对话',
            itemDescription: `团队数据：${state.tasks.length}任务/${state.goals.length}目标/${state.projects.length}项目`,
          });
        push({ who: 'buddy', text: reply });
        trackAIChat(text.length, 'chat');
        return;
      }

      // 想做某个操作或查询
      if (intent.fallback) {
        push({ who: 'buddy', text: VAGUE_TEXT });
        trackAIChat(text.length, intent.type);
        return;
      }
      if (!intent.actionId) {
        push({ who: 'buddy', text: '我没有认出你想做的是哪件事，可以换个更明确的说法。' });
        return;
      }
      if (!agent.allowedActions.includes(intent.actionId)) {
        push({ who: 'buddy', text: `这件事我暂时做不了（识别为：${intent.actionId}）。` });
        return;
      }

      const { action, description } = executeIntent(intent, state, { itemId: '', itemType: 'task' });
      if (!action || (Array.isArray(action) && action.length === 0)) {
        push({ who: 'buddy', text: '这次没有生成可以执行的操作，可以换个更明确的说法。' });
        return;
      }
      if (!Array.isArray(action)) {
        if ('error' in action) {
          push({ who: 'buddy', text: description, isError: true });
          return;
        }
        // 查询只读：直接把结果告诉本人，不需要确认，也不交给 store
        const analysis = analysisPayload(action);
        if (analysis) {
          push({ who: 'buddy', text: analysisText(analysis) });
          trackAIChat(text.length, 'query');
          return;
        }
      }

      // 会改动数据的操作：先给本人看，确认后才执行
      const plan = description.replace(/^已/, '');
      push({ who: 'buddy', text: `我准备执行：${plan}`, plan, pending: action, confirm: 'pending' });
      trackAIChat(text.length, 'action');
    } catch (err) {
      console.error('[DemoChat] 回复失败:', err);
      push({ who: 'buddy', text: FAIL_TEXT, isError: true });
      trackAIChat(text.length, 'error');
    } finally {
      busy.current = false;
      setTyping(false);
    }
  }

  function confirm(id: number) {
    const message = messages.find(item => item.id === id);
    if (!message?.pending || message.confirm !== 'pending') return;
    const actions = Array.isArray(message.pending) ? message.pending : [message.pending];
    actions.forEach(action => dispatch(action));
    patch(id, { confirm: 'executed', text: `已执行：${message.plan ?? ''}` });
    log?.(`按你的确认，${message.plan ?? '执行了一项操作'}`);
  }

  function cancel(id: number) {
    const message = messages.find(item => item.id === id);
    if (message?.confirm !== 'pending') return;
    patch(id, { confirm: 'cancelled' });
  }

  /** 回车发送。用输入法选字时按下的回车不算（那时 isComposing 为真，或者按键码是 229） */
  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    void send();
  }

  // 与演示相同：开场那一条和后面的对话放在一起，只显示最近几条
  const shown: ChatMessage[] = [...(opening ? [{ id: 0, who: 'buddy' as const, text: opening }] : []), ...messages].slice(-SHOW_COUNT);

  return (
    <div className="card">
      <div className="card-h">
        <h2>和伙伴说话</h2>
        <span className="hint">换个模型，记忆不丢</span>
      </div>
      <div className="srcs">
        {MODELS.map(name => (
          <button
            key={name}
            type="button"
            className={model === name ? 'src on' : 'src'}
            aria-pressed={model === name}
            onClick={() => setModel(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="chat" role="log" aria-live="polite" aria-busy={typing}>
        {shown.map(message => (
          <div
            key={message.id}
            className={message.who === 'me' ? 'msg me' : 'msg'}
            style={message.isError ? { ...MESSAGE_STYLE, ...ERROR_STYLE } : MESSAGE_STYLE}
          >
            {message.text}
            {message.confirm === 'pending' && (
              <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn sm"
                  style={{ ...BUBBLE_BUTTON_STYLE, color: 'var(--accent)', borderColor: 'var(--accent)' }}
                  onClick={() => confirm(message.id)}
                >
                  确认执行
                </button>
                <button type="button" className="btn sm" style={BUBBLE_BUTTON_STYLE} onClick={() => cancel(message.id)}>
                  取消
                </button>
              </div>
            )}
            {message.confirm === 'cancelled' && <div style={{ marginTop: 6, fontSize: 12 }}>已取消，未执行</div>}
          </div>
        ))}
        {typing && (
          <div className="msg" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Loader2 size={13} aria-hidden="true" className="animate-spin" />
            伙伴在想…
          </div>
        )}
      </div>
      <div className="ask">
        <input
          aria-label="和伙伴说话"
          placeholder={PLACEHOLDER}
          value={input}
          onChange={event => setInput(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={typing}
        />
        <button type="button" className="btn pri" onClick={() => void send()} disabled={!input.trim() || typing}>
          发送
        </button>
      </div>
    </div>
  );
}
