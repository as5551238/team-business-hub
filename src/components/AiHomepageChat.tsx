/**
 * AI 首页对话主入口 — W3 核心组件
 *
 * 与 AiChatPanel 的区别：
 * - 不绑定特定 item，操作全局 state
 * - 支持全局意图：查看今日任务、生成晨间简报、风险报告等
 * - 输出驱动右侧面板实时更新（四象限/今日任务/报告）
 * - 占据首页左侧，是用户的主要交互入口
 */

import React, { useState, useRef, useEffect, useMemo, useCallback, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import { Button } from '@/components/ui/button';
import { Sparkles, Send, Bot, ChevronDown, Loader2, AlertCircle, LayoutDashboard, BarChart3, Shield, MoreHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { todayISO } from '@/lib/assistant/core';
import { recordPartnerTalk } from '@/lib/assistant/partnerTalks';
import { AI_AGENTS, AI_AGENT_MAP, getPreferredAgent } from '@/lib/ai/aiAgentSystem';
import type { AiAgentPersona } from '@/lib/ai/aiAgentSystem';
import { parseIntent, chatWithLLM, executeIntent } from '@/lib/ai/intentParser';
import type { ParsedIntent } from '@/lib/ai/intentParser';
import { executeAiAction } from '@/lib/ai/aiAgentSystem';
import { trackAIIntent, trackAIChat } from '@/store/behaviorTracking';

// ===== 类型 =====

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  agentId?: string;
  actionExecuted?: boolean;
  isError?: boolean;
  showFallback?: boolean;
  intentData?: ParsedIntent;
  /** 触发右侧面板切换的信号 */
  signalPanel?: 'quadrant' | 'today' | 'briefing' | 'report' | 'risk';
  /** 待人工确认的 AI 动作（对标 Slack「AI 生成内容人工复核」）：确认前不执行 */
  pendingAction?: unknown;
  confirmState?: 'pending' | 'executed' | 'cancelled';
}

export interface AiHomepageChatProps {
  /** 当 AI 操作完成后触发的面板切换回调 */
  onPanelChange?: (panel: 'quadrant' | 'today' | 'briefing' | 'report' | 'risk') => void;
  /** 当前活跃面板 */
  activePanel?: string;
  className?: string;
  /** 手机宽度：不显示顶部的标题栏和快捷提问，把它们和 tools 一起收进输入框旁的「更多」菜单 */
  compact?: boolean;
  /** 「更多」菜单里放在最前面的内容（例如助手页的建任务、记笔记等），参数用来在点完后关闭菜单 */
  tools?: (close: () => void) => ReactNode;
}

// ===== 全局快捷操作 =====

/** 手机上「更多」菜单里的行：文字不小于 12 像素，可点高度不小于 44 像素 */
const SHEET_ROW = 'w-full flex items-center gap-3 min-h-[48px] px-3 py-2 rounded-lg text-sm text-left hover:bg-muted active:bg-muted transition-colors';

const HOMEPAGE_QUICK_ACTIONS = [
  { label: '今日聚焦', prompt: '今天有什么需要关注的？', icon: LayoutDashboard, panel: 'today' as const },
  { label: '创建任务', prompt: '帮我创建一个任务', icon: Sparkles, panel: 'quadrant' as const },
  { label: '晨间简报', prompt: '生成本周的晨间聚焦简报', icon: BarChart3, panel: 'briefing' as const },
  { label: '风险报告', prompt: '分析当前的风险状况', icon: Shield, panel: 'risk' as const },
];

// ===== 组件 =====

export function AiHomepageChat({ onPanelChange, activePanel, className, compact = false, tools }: AiHomepageChatProps) {
  const { state, dispatch } = useStore();
  const [toolsOpen, setToolsOpen] = useState(false);
  const closeTools = useCallback(() => setToolsOpen(false), []);
  const defaultAgent = useMemo(() => getPreferredAgent(), []);
  const [currentAgent, setCurrentAgent] = useState<AiAgentPersona>(defaultAgent);
  const [showAgentPicker, setShowAgentPicker] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const chatHistory = useMemo(() => (
    messages
      .filter(m => m.role === 'user' || m.role === 'assistant')
      .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }))
  ), [messages]);

  // 全局上下文（不绑定特定 item）
  const globalContext = useMemo(() => {
    const taskCount = state.tasks.length;
    const goalCount = state.goals.length;
    const projectCount = state.projects.length;
    const overdueTasks = state.tasks.filter(t =>
      t.status !== 'done' && t.status !== 'cancelled' &&
      t.dueDate && t.dueDate < todayISO()
    ).length;
    return {
      totalTasks: taskCount,
      totalGoals: goalCount,
      totalProjects: projectCount,
      overdueTasks,
    };
  }, [state.tasks, state.goals, state.projects]);

  const handleSend = useCallback(async (overrideInput?: string, panelSignal?: ChatMessage['signalPanel']) => {
    const text = (overrideInput || input).trim();
    if (!text || isTyping) return;
    setInput('');
    setIsTyping(true);

    const userMsg: ChatMessage = { role: 'user', content: text, timestamp: Date.now() };
    recordPartnerTalk();
    setMessages(prev => [...prev, userMsg]);

    // 如果有面板信号，立即切换
    if (panelSignal && onPanelChange) {
      onPanelChange(panelSignal);
    }

    try {
      // 意图解析（全局模式：不传具体 item 上下文）
      const intent = await parseIntent(text, {
        itemType: 'task',
        itemTitle: '',
        itemDescription: `团队共有${globalContext.totalTasks}个任务、${globalContext.totalGoals}个目标、${globalContext.totalProjects}个项目，其中${globalContext.overdueTasks}个逾期`,
      });

      trackAIIntent(intent.type, intent.actionId, intent.confidence, intent.source, intent.fallback);

      // 根据意图类型处理
      if (intent.type === 'action' || intent.type === 'query') {
        if (intent.fallback) {
          setMessages(prev => [...prev, {
            role: 'assistant',
            content: `我理解你想做些操作，但需要更具体的信息。你可以：\n\n1. 说明具体内容（如"创建任务：完成首页设计，优先级A"）\n2. 使用快捷操作\n3. 填写下方表单`,
            timestamp: Date.now(),
            agentId: currentAgent.id,
            showFallback: true,
            intentData: intent,
          }]);
          trackAIChat(text.length, intent.type as 'action' | 'query');
        } else if (intent.actionId) {
          if (currentAgent.allowedActions.includes(intent.actionId)) {
            const { action, description } = executeIntent(intent, state, { itemId: '', itemType: 'task' });
            if (action && !('error' in action)) {
              // 人工确认门：AI 解析出的写操作先量示，用户确认后才执行
              const signal = intent.actionId.includes('goal') ? 'quadrant' :
                intent.actionId.includes('risk') || intent.actionId.includes('predict') ? 'risk' :
                intent.actionId.includes('report') || intent.actionId.includes('summary') ? 'report' : 'quadrant';
              setMessages(prev => [...prev, {
                role: 'assistant',
                content: `我准备执行：${description}`,
                timestamp: Date.now(),
                agentId: currentAgent.id,
                pendingAction: action,
                confirmState: 'pending',
                signalPanel: signal,
              }]);
              trackAIChat(text.length, 'action');
            } else {
              const errMsg = action && 'error' in action ? action.error : '执行失败';
              setMessages(prev => [...prev, {
                role: 'assistant',
                content: `⚠️ ${description}\n\n${errMsg}`,
                timestamp: Date.now(),
                agentId: currentAgent.id,
                isError: true,
              }]);
            }
          } else {
            setMessages(prev => [...prev, {
              role: 'assistant',
              content: `我（${currentAgent.name}）暂不支持此操作。识别为：${intent.actionId}`,
              timestamp: Date.now(),
              agentId: currentAgent.id,
            }]);
          }
        }
      } else if (intent.type === 'chat') {
        if (intent.reply) {
          setMessages(prev => [...prev, {
            role: 'assistant',
            content: intent.reply!,
            timestamp: Date.now(),
            agentId: currentAgent.id,
          }]);
        } else {
          const reply = await chatWithLLM(text, chatHistory, {
            itemType: 'task',
            itemTitle: '全局对话',
            itemDescription: `团队数据：${globalContext.totalTasks}任务/${globalContext.totalGoals}目标/${globalContext.overdueTasks}逾期`,
          });
          setMessages(prev => [...prev, {
            role: 'assistant',
            content: reply,
            timestamp: Date.now(),
            agentId: currentAgent.id,
          }]);
          trackAIChat(text.length, 'chat');
        }
      }
    } catch (err) {
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `处理时发生错误：${err instanceof Error ? err.message : '未知错误'}。请稍后重试。`,
        timestamp: Date.now(),
        agentId: currentAgent.id,
        isError: true,
      }]);
      trackAIChat(text.length, 'error');
    } finally {
      setIsTyping(false);
    }
  }, [input, isTyping, currentAgent, state, dispatch, globalContext, chatHistory, onPanelChange]);

  /** 用户确认后执行 AI 解析出的动作 */
  const confirmPending = useCallback((ts: number) => {
    let action: unknown; let signal: ChatMessage['signalPanel'];
    setMessages(prev => prev.map(m => {
      if (m.timestamp !== ts || !m.pendingAction) return m;
      action = m.pendingAction; signal = m.signalPanel;
      return { ...m, actionExecuted: true, confirmState: 'executed' as const, content: `✅ 已执行：${m.content.replace(/^我准备执行：/, '')}` };
    }));
    if (action) dispatch(action as any);
    if (onPanelChange && signal) onPanelChange(signal as 'quadrant' | 'today' | 'briefing' | 'report' | 'risk');
  }, [dispatch, onPanelChange]);

  /** 用户取消待确认动作（不执行任何写操作） */
  const cancelPending = useCallback((ts: number) => {
    setMessages(prev => prev.map(m => m.timestamp === ts ? { ...m, confirmState: 'cancelled' as const } : m));
  }, []);

  /** 点「更多」菜单里的一项：先关菜单，再做这件事 */
  const pick = useCallback((run: () => void) => { closeTools(); run(); }, [closeTools]);

  return (
    <div className={cn('flex flex-col h-full', className)}>
      {/* Header（手机上不显示：壳层顶栏写着「助手」，切换助手在「更多」菜单里） */}
      {!compact && <div className="flex items-center justify-between px-4 py-3 border-b border-border" data-testid="chat-header">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary" />
          <h2 className="text-sm font-semibold">AI 助手</h2>
        </div>
        <div className="relative">
          <button
            className="inline-flex items-center gap-1.5 px-2 py-1 text-xs rounded-lg border border-border hover:bg-muted transition-colors"
            onClick={() => setShowAgentPicker(!showAgentPicker)}
          >
            <span>{currentAgent.emoji}</span>
            <span className="font-medium">{currentAgent.name}</span>
            <ChevronDown size={12} />
          </button>
          {showAgentPicker && (
            <div className="absolute right-0 top-full mt-1 w-48 bg-card rounded-lg shadow-lg border border-border z-50 animate-slide-up">
              {AI_AGENTS.map(agent => (
                <button
                  key={agent.id}
                  className={cn(
                    'w-full text-left px-3 py-2 text-xs hover:bg-muted flex items-center gap-2',
                    agent.id === currentAgent.id && 'bg-primary/10 text-primary'
                  )}
                  onClick={() => { setCurrentAgent(agent); setShowAgentPicker(false); }}
                >
                  <span>{agent.emoji}</span>
                  <div>
                    <div className="font-medium">{agent.name}</div>
                    <div className="text-[10px] text-muted-foreground">{agent.description}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>}

      {/* Quick Actions（手机上收进「更多」菜单） */}
      {!compact && <div className="flex flex-wrap gap-1.5 px-4 pt-3" data-testid="chat-quick-actions">
        {HOMEPAGE_QUICK_ACTIONS.map(qa => (
          <button
            key={qa.label}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-full border border-border hover:bg-accent transition-colors cursor-pointer"
            onClick={() => handleSend(qa.prompt, qa.panel)}
            disabled={isTyping}
          >
            <qa.icon size={12} />
            {qa.label}
          </button>
        ))}
      </div>}

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
        {messages.length === 0 && (
          <div className="text-center py-8">
            <div className="text-2xl mb-2">{currentAgent.emoji}</div>
            <p className="text-sm text-muted-foreground">{currentAgent.greeting}</p>
            <p className="text-xs text-muted-foreground/70 mt-1">试试说"今天有什么需要关注的"或"创建一个新任务"</p>
          </div>
        )}
        {messages.map((msg) => (
          <div key={msg.timestamp} className={cn('flex gap-2', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
            {msg.role === 'assistant' && (
              <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0 text-xs">
                {AI_AGENT_MAP.get(msg.agentId || '')?.emoji || '🤖'}
              </div>
            )}
            <div className={cn(
              'max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap',
              msg.role === 'user'
                ? 'bg-primary text-primary-foreground'
                : msg.actionExecuted || msg.confirmState === 'executed'
                  ? 'bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800'
                  : msg.confirmState === 'pending'
                    ? 'bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800'
                  : msg.isError
                    ? 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800'
                    : 'bg-muted'
            )}>
              {msg.content}
              {/* pendingAction 的类型是 unknown，先转成布尔值再参与条件渲染 */}
              {!!msg.pendingAction && msg.confirmState === 'pending' && (
                <div className="mt-2 flex items-center gap-2 flex-wrap" onClick={e => e.stopPropagation()}>
                  <span className="text-[10px] text-muted-foreground">执行前请确认</span>
                  <Button size="sm" className="h-7 px-2.5 text-[11px]" onClick={() => confirmPending(msg.timestamp)}>确认执行</Button>
                  <Button size="sm" variant="outline" className="h-7 px-2.5 text-[11px]" onClick={() => cancelPending(msg.timestamp)}>取消</Button>
                </div>
              )}
              {msg.confirmState === 'cancelled' && <span className="block text-[10px] text-muted-foreground mt-1">已取消，未执行</span>}
            </div>
          </div>
        ))}
        {isTyping && (
          <div className="flex gap-2 justify-start">
            <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0 text-xs">
              {currentAgent.emoji}
            </div>
            <div className="bg-muted rounded-lg px-3 py-2 text-xs text-muted-foreground flex items-center gap-1.5">
              <Loader2 size={12} className="animate-spin" />
              {currentAgent.name} 思考中...
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Input */}
      <div className={cn('px-4 py-3 border-t border-border bg-card')} data-testid="chat-input-row">
        <div className={cn('flex gap-2', compact && 'items-center')}>
          {compact && (
            <button
              type="button"
              className="shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-lg border border-border bg-card text-foreground hover:bg-muted active:bg-muted transition-colors"
              aria-label="更多"
              aria-haspopup="menu"
              aria-expanded={toolsOpen}
              data-testid="chat-more"
              onClick={() => setToolsOpen(true)}
            >
              <MoreHorizontal size={20} />
            </button>
          )}
          <input
            data-testid="chat-input"
            className={cn('flex-1 min-w-0 border border-input rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-1 focus:ring-primary', compact && 'min-h-[44px]')}
            placeholder="说点什么，我来帮你..."
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
            disabled={isTyping}
          />
          <Button
            size="sm"
            className={cn('p-0 shrink-0', compact ? 'h-11 w-11' : 'h-9 w-9')}
            data-testid="chat-send"
            aria-label="发送"
            onClick={() => handleSend()}
            disabled={!input.trim() || isTyping}
          >
            {isTyping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
      </div>

      {/* 手机上的「更多」菜单：工具入口、快捷提问、切换助手 */}
      {compact && toolsOpen && (
        <div className="fixed inset-0 z-[80] bg-black/40 flex items-end justify-center" onClick={closeTools} role="dialog" aria-modal="true" aria-label="更多" data-testid="chat-tools">
          <div className="bg-card w-full max-w-lg max-h-[75vh] overflow-y-auto rounded-t-2xl p-4 pb-[max(env(safe-area-inset-bottom,0px),1rem)] shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-semibold">更多</p>
              <button type="button" onClick={closeTools} className="relative p-1 rounded hover:bg-muted before:absolute before:-inset-3" aria-label="关闭"><X size={16} /></button>
            </div>
            {tools && <div className="space-y-1" data-testid="chat-tools-slot">{tools(closeTools)}</div>}
            <p className="text-xs font-semibold text-muted-foreground mt-3 mb-1 px-1">快捷提问</p>
            <div className="grid grid-cols-2 gap-2" data-testid="chat-quick-actions-sheet">
              {HOMEPAGE_QUICK_ACTIONS.map(qa => (
                <button
                  key={qa.label}
                  type="button"
                  className="inline-flex items-center justify-center gap-1.5 min-h-[48px] px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted active:bg-muted transition-colors disabled:opacity-50"
                  onClick={() => pick(() => handleSend(qa.prompt, qa.panel))}
                  disabled={isTyping}
                >
                  <qa.icon size={14} />
                  {qa.label}
                </button>
              ))}
            </div>
            <p className="text-xs font-semibold text-muted-foreground mt-3 mb-1 px-1">切换助手</p>
            <div className="space-y-1" data-testid="chat-agent-list">
              {AI_AGENTS.map(agent => (
                <button
                  key={agent.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={agent.id === currentAgent.id}
                  className={cn(SHEET_ROW, agent.id === currentAgent.id && 'bg-primary/10 text-primary')}
                  onClick={() => pick(() => setCurrentAgent(agent))}
                >
                  <span>{agent.emoji}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium">{agent.name}</span>
                    <span className="block text-xs text-muted-foreground">{agent.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
