import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  LoaderCircle,
  Play,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  CopilotActionCard,
  CopilotChatMessage,
  CopilotToolLog,
  PlatformId,
} from './types';

type UiMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolLogs?: CopilotToolLog[];
  actions?: CopilotActionCard[];
  error?: boolean;
};

const QUICK_PROMPTS = [
  '查看最近失败任务并排查原因',
  '查看已适配的类目档案，准备导出专属 Excel',
  '我想适配一个拼多多新类目并导出标准表格，先看看我有哪些店铺',
  '刚才的报错修不了，帮我准备脱敏诊断包',
];

export function AiCopilotDrawer({
  open,
  onClose,
  onOpenAgentSettings,
  onOpenDiagnostic,
  onRetryTask,
  onNotice,
}: {
  open: boolean;
  onClose: () => void;
  onOpenAgentSettings: () => void;
  onOpenDiagnostic: (ctx: { taskId?: string; platform?: PlatformId; categoryPath?: string }) => void;
  onRetryTask: (taskId: string) => Promise<void>;
  onNotice: (text: string) => void;
}) {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [runningActionKey, setRunningActionKey] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  if (!open) return null;

  const sendText = async (text: string) => {
    const clean = text.trim();
    if (!clean || busy) return;
    const userMsg: UiMessage = { id: `u_${Date.now()}`, role: 'user', content: clean };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setDraft('');
    setBusy(true);

    try {
      const apiMessages: CopilotChatMessage[] = nextHistory
        .filter((m) => !m.error)
        .map((m) => ({ role: m.role, content: m.content }));
      const res = await window.desktop.copilotChat({ messages: apiMessages });
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          toolLogs: res.toolLogs,
          actions: res.actions,
        },
      ]);
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: e instanceof Error ? e.message : String(e),
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (card: CopilotActionCard, key: string) => {
    if (runningActionKey) return;
    setRunningActionKey(key);
    try {
      if (card.kind === 'open_agent_settings') {
        onOpenAgentSettings();
      } else if (card.kind === 'open_diagnostic') {
        onOpenDiagnostic({
          taskId: card.taskId,
          platform: card.platform,
          categoryPath: card.categoryPath,
        });
      } else if (card.kind === 'export_category_excel') {
        const res = await window.desktop.categoryExportTemplate(card.profileId);
        if (!res.canceled) {
          onNotice(`已导出「${card.categoryPath}」专属标准 Excel：${res.filePath || '下载目录'}`);
        }
      } else if (card.kind === 'retry_task') {
        await onRetryTask(card.taskId);
        onNotice(`已重新启动任务「${card.productCode}」存草稿`);
      }
    } catch (e) {
      onNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setRunningActionKey('');
    }
  };

  return (
    <div className="copilot-backdrop" onClick={onClose}>
      <aside
        className="copilot-drawer"
        role="dialog"
        aria-label="AI 运营助手"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="copilot-head">
          <div className="copilot-head-title">
            <span className="copilot-badge-icon">
              <Sparkles size={15} strokeWidth={1.75} />
            </span>
            <div>
              <strong>AI 运营助手</strong>
              <span>受控工具副驾驶 · 只存草稿不越权</span>
            </div>
          </div>
          <div className="button-group">
            {messages.length > 0 ? (
              <button
                type="button"
                className="icon-button"
                title="清空对话"
                aria-label="清空对话"
                onClick={() => setMessages([])}
                disabled={busy}
              >
                <Trash2 size={15} strokeWidth={1.75} />
              </button>
            ) : null}
            <button
              type="button"
              className="icon-button"
              title="配置 Agent 模型"
              aria-label="配置 Agent 模型"
              onClick={onOpenAgentSettings}
            >
              <Settings2 size={15} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="icon-button"
              title="关闭"
              aria-label="关闭"
              onClick={onClose}
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>
        </header>

        <div className="copilot-body" ref={scrollRef}>
          {messages.length === 0 ? (
            <div className="copilot-empty">
              <p className="copilot-empty-title">可以直接指挥我帮你排查或适配</p>
              <p className="copilot-empty-desc">
                我只能调用软件内置的安全工具：查失败原因、探测拼多多类目必填项、补齐本地商品属性、导出店铺专属 Excel 或打包脱敏诊断日志。
              </p>
              <div className="copilot-quick-list">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="copilot-quick-chip"
                    onClick={() => void sendText(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`copilot-msg ${m.role} ${m.error ? 'error' : ''}`}>
                {m.toolLogs && m.toolLogs.length > 0 ? (
                  <div className="copilot-tools">
                    {m.toolLogs.map((log, i) => (
                      <div key={`${m.id}_t_${i}`} className={`copilot-tool-pill ${log.ok ? 'ok' : 'fail'}`}>
                        {log.ok ? (
                          <CheckCircle2 size={12} strokeWidth={2} />
                        ) : (
                          <ShieldAlert size={12} strokeWidth={2} />
                        )}
                        <strong>{log.label}</strong>
                        <span>{log.summary}</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="copilot-bubble">{m.content}</div>

                {m.actions && m.actions.length > 0 ? (
                  <div className="copilot-actions">
                    {m.actions.map((card, i) => {
                      const key = `${m.id}_a_${i}`;
                      const loadingThis = runningActionKey === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`button ${card.kind === 'retry_task' || card.kind === 'export_category_excel' ? 'primary' : ''}`}
                          disabled={!!runningActionKey}
                          onClick={() => void runAction(card, key)}
                        >
                          {loadingThis ? (
                            <LoaderCircle size={13} className="spin" />
                          ) : card.kind === 'export_category_excel' ? (
                            <Download size={13} strokeWidth={1.75} />
                          ) : card.kind === 'retry_task' ? (
                            <Play size={13} strokeWidth={1.75} />
                          ) : card.kind === 'open_agent_settings' ? (
                            <Settings2 size={13} strokeWidth={1.75} />
                          ) : (
                            <Wrench size={13} strokeWidth={1.75} />
                          )}
                          {card.label}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ))
          )}

          {busy ? (
            <div className="copilot-msg assistant">
              <div className="copilot-bubble copilot-thinking">
                <LoaderCircle size={14} className="spin" />
                <span>正在调用内置工具分析…</span>
              </div>
            </div>
          ) : null}
        </div>

        <form
          className="copilot-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void sendText(draft);
          }}
        >
          <textarea
            ref={inputRef}
            rows={2}
            placeholder="输入需求，例如：帮我适配男装 T 恤类目并出表（Enter 发送，Shift+Enter 换行）"
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendText(draft);
              }
            }}
          />
          <button
            type="submit"
            className="button primary copilot-send-btn"
            disabled={busy || !draft.trim()}
            aria-label="发送"
          >
            <Send size={14} strokeWidth={1.75} />
            发送
          </button>
        </form>
      </aside>
    </div>
  );
}
