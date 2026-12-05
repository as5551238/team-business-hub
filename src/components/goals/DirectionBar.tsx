/**
 * 方向一栏（默认关闭）
 *
 * 愿景 / 价值观 / 三年战略。打开后显示三张可以直接编辑并保存的卡片，
 * 也可以用三步引导来填写。内容只保存在本设备（见 lib/directionBar），不进全局 store、不上云。
 */
import React, { useState } from 'react';
import { Check, ChevronLeft, Compass, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  EMPTY_DIRECTION, getDirection, isDirectionOn, saveDirection, setDirectionOn,
  type DirectionContent,
} from '@/lib/directionBar';

type DirectionKey = keyof DirectionContent;

const CARDS: Array<{ key: DirectionKey; title: string; placeholder: string }> = [
  { key: 'vision', title: '愿景', placeholder: '三年后，团队想成为什么样子？' },
  { key: 'values', title: '价值观', placeholder: '我们做事最看重什么？' },
  { key: 'strategy', title: '三年战略', placeholder: '靠哪几件关键的事实现愿景？' },
];

/** 三步引导：每步一个问题、一句提示和一个输入框 */
const GUIDE: Array<{ key: DirectionKey; question: string; hint: string; placeholder: string }> = [
  { key: 'vision', question: '三年后，团队想成为什么样子？', hint: '用一句话写下来，越具体越好。', placeholder: '例：三年内成为客户首选的合作伙伴' },
  { key: 'values', question: '我们做事最看重什么？', hint: '写下 2–4 条，遇到难决定的事时会用上。', placeholder: '例：说到做到；先保质量再谈速度' },
  { key: 'strategy', question: '要靠哪几件关键的事实现愿景？', hint: '写出 1–3 个重点，并说明先做什么。', placeholder: '例：先把准时交付率做到 98%' },
];

const TEXTAREA = 'w-full border border-border rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none';

export function DirectionBar() {
  const [on, setOn] = useState(isDirectionOn);
  // content：已保存的内容；drafts：卡片里正在编辑的文字
  const [content, setContent] = useState<DirectionContent>(getDirection);
  const [drafts, setDrafts] = useState<DirectionContent>(getDirection);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<DirectionContent>(EMPTY_DIRECTION);

  const toggle = () => {
    const next = !on;
    setDirectionOn(next);
    setOn(next);
  };

  const saveCard = (key: DirectionKey) => {
    const text = drafts[key].trim();
    const next = { ...content, [key]: text };
    saveDirection(next);
    setContent(next);
    setDrafts(d => ({ ...d, [key]: text }));
  };

  const openWizard = () => {
    setAnswers(content);
    setStep(0);
    setWizardOpen(true);
  };

  const finishWizard = () => {
    const next = {
      vision: answers.vision.trim(),
      values: answers.values.trim(),
      strategy: answers.strategy.trim(),
    };
    saveDirection(next);
    setContent(next);
    setDrafts(next);
    setWizardOpen(false);
  };

  const current = GUIDE[step];

  return (
    <section className="bg-card rounded-xl border p-4 md:p-5 space-y-4" aria-label="方向一栏">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Compass size={16} className="text-primary" />
            方向一栏
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {on ? '愿景、价值观和三年战略，放在目标上方，做事时随时能看到' : '打开后可以写下愿景、价值观和三年战略'}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-muted-foreground">{on ? '已打开' : '未打开'}</span>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label="方向一栏"
            onClick={toggle}
            className={cn('relative w-10 h-6 rounded-full transition-colors', on ? 'bg-primary' : 'bg-muted-foreground/30')}
          >
            <span className={cn('absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-card shadow transition-transform', on && 'translate-x-4')} />
          </button>
        </div>
      </div>

      {on && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            {CARDS.map(card => {
              const dirty = drafts[card.key] !== content[card.key];
              return (
                <div key={card.key} className="rounded-lg border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{card.title}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {dirty ? '有修改还没保存' : content[card.key] ? '已保存' : ''}
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={drafts[card.key]}
                    onChange={e => setDrafts(d => ({ ...d, [card.key]: e.target.value }))}
                    placeholder={card.placeholder}
                    aria-label={card.title}
                    className={TEXTAREA}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!dirty}
                      onClick={() => saveCard(card.key)}
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      保存
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openWizard}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 transition-colors"
            >
              <Sparkles size={14} /> 用引导工具填写
            </button>
          </div>
        </>
      )}

      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50" onClick={() => setWizardOpen(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="用引导工具填写"
            onKeyDown={e => { if (e.key === 'Escape') setWizardOpen(false); }}
            className="relative bg-card rounded-xl shadow-xl border w-full max-w-lg animate-slide-up"
          >
            <div className="px-5 md:px-6 py-4 border-b flex items-center justify-between">
              <h3 className="font-semibold">用引导工具填写</h3>
              <button type="button" aria-label="关闭" onClick={() => setWizardOpen(false)} className="p-1 rounded hover:bg-muted">
                <X size={16} />
              </button>
            </div>
            <div className="px-5 md:px-6 py-4 space-y-3">
              <div className="text-[10px] text-muted-foreground">
                第 {step + 1} / {GUIDE.length} 步 · {CARDS.find(c => c.key === current.key)?.title}
              </div>
              <label htmlFor="direction-guide-input" className="block text-sm font-medium">{current.question}</label>
              <p className="text-xs text-muted-foreground">{current.hint}</p>
              <textarea
                id="direction-guide-input"
                autoFocus
                rows={4}
                value={answers[current.key]}
                onChange={e => setAnswers(a => ({ ...a, [current.key]: e.target.value }))}
                placeholder={current.placeholder}
                className={TEXTAREA}
              />
            </div>
            <div className="px-5 md:px-6 py-4 border-t flex items-center justify-between">
              {step > 0 ? (
                <button type="button" onClick={() => setStep(step - 1)} className="inline-flex items-center gap-1 text-xs px-3 py-2 rounded-lg border border-border hover:bg-muted transition-colors">
                  <ChevronLeft size={14} /> 上一步
                </button>
              ) : (
                <button type="button" onClick={() => setWizardOpen(false)} className="text-xs px-3 py-2 rounded-lg hover:bg-muted transition-colors">取消</button>
              )}
              {step < GUIDE.length - 1 ? (
                <button type="button" onClick={() => setStep(step + 1)} className="text-xs px-4 py-2 rounded-lg font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
                  下一步
                </button>
              ) : (
                <button type="button" onClick={finishWizard} className="inline-flex items-center gap-1 text-xs px-4 py-2 rounded-lg font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
                  <Check size={14} /> 保存
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
