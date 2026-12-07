import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Laptop,
  LoaderCircle,
  RefreshCw,
} from 'lucide-react';
import { Modal } from './components';
import type { EnvCheckItem, EnvCheckReport } from './types';

const STATUS_TEXT: Record<EnvCheckItem['status'], string> = {
  ok: '正常',
  warn: '注意',
  fail: '不满足',
};

function reportText(report: EnvCheckReport): string {
  const lines = report.items.map(
    (one) =>
      `[${STATUS_TEXT[one.status]}] ${one.label}：${one.detail}${one.hint ? `（${one.hint}）` : ''}`,
  );
  return [`运行环境自检 · ${new Date(report.createdAt).toLocaleString()}`, ...lines].join('\n');
}

function EnvCheckBody({
  report,
  busy,
  error,
}: {
  report: EnvCheckReport | null;
  busy: boolean;
  error: string;
}) {
  const okCount = report?.items.filter((i) => i.status === 'ok').length ?? 0;
  const warnCount = report?.items.filter((i) => i.status === 'warn').length ?? 0;
  const failCount = report?.items.filter((i) => i.status === 'fail').length ?? 0;

  return (
    <div className="modal-body env-modal-body">
      {error ? <p className="env-check-error">{error}</p> : null}
      {busy && !report ? (
        <div className="env-loading-state">
          <LoaderCircle size={18} strokeWidth={1.75} aria-hidden="true" className="spin" />
          <span>正在读取本机运行环境…</span>
        </div>
      ) : null}
      {report ? (
        <>
          <div className={`env-summary-banner ${report.verdict}`}>
            <span className="env-summary-icon" aria-hidden="true">
              {report.verdict === 'ok' ? (
                <CheckCircle2 size={18} strokeWidth={1.75} />
              ) : report.verdict === 'warn' ? (
                <AlertTriangle size={18} strokeWidth={1.75} />
              ) : (
                <AlertCircle size={18} strokeWidth={1.75} />
              )}
            </span>
            <div className="env-summary-copy">
              <strong>
                {report.verdict === 'ok'
                  ? '运行环境全部就绪'
                  : report.verdict === 'warn'
                    ? '环境可用，有提醒项建议留意'
                    : '发现不满足项，请先处理再执行任务'}
              </strong>
              <span>
                共检查 {report.items.length} 项 · {okCount} 项正常
                {warnCount ? ` · ${warnCount} 项注意` : ''}
                {failCount ? ` · ${failCount} 项不满足` : ''}
              </span>
            </div>
          </div>

          <ul className="env-check-list">
            {report.items.map((one) => (
              <li key={one.key} className={`env-check-item ${one.status}`}>
                <span className="env-check-mark" aria-hidden="true">
                  {one.status === 'ok' ? (
                    <CheckCircle2 size={16} strokeWidth={1.75} />
                  ) : one.status === 'warn' ? (
                    <AlertTriangle size={16} strokeWidth={1.75} />
                  ) : (
                    <AlertCircle size={16} strokeWidth={1.75} />
                  )}
                </span>
                <div className="env-check-body">
                  <div className="env-check-line">
                    <strong>{one.label}</strong>
                    <span className={`env-tag ${one.status}`}>{STATUS_TEXT[one.status]}</span>
                  </div>
                  <p className="env-check-detail">{one.detail}</p>
                  {one.hint ? <p className="env-check-hint">{one.hint}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/**
 * 设置页里的「运行环境」卡片。
 */
export function EnvCheckCard({ embedded = false }: { embedded?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<EnvCheckReport | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const run = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setReport(await window.desktop.checkEnvironment());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '自检失败，请重试');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (open && !report && !busy && !error) void run();
  }, [open, report, busy, error, run]);

  const verdict = report?.verdict;
  const summary = !report
    ? '还没自检'
    : verdict === 'ok'
      ? '这台电脑可以直接用'
      : verdict === 'warn'
        ? '能用，但有需要注意的地方'
        : '有项目不满足，任务会失败';

  const row = (
    <div className="settings-row">
      <span className="settings-icon" aria-hidden="true">
        <Laptop size={16} strokeWidth={1.75} />
      </span>
      <div className="settings-copy">
        <div className="settings-title-line">
          <h3>运行环境</h3>
          {report ? (
            <span
              className={`settings-badge ${
                verdict === 'ok' ? 'ok' : verdict === 'warn' ? 'warn' : 'bad'
              }`}
            >
              {verdict === 'ok' ? '正常' : verdict === 'warn' ? '有提醒' : '需处理'}
            </span>
          ) : null}
        </div>
        <p className="quiet-note">系统版本、屏幕缩放、磁盘、浏览器与连接服务自检 · {summary}</p>
      </div>
      <div className="settings-actions">
        <button className="button" onClick={() => setOpen(true)} type="button">
          <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
          环境自检
        </button>
      </div>
    </div>
  );

  const modal = open ? (
    <Modal
      title="运行环境自检"
      subtitle="换电脑、换系统或调整缩放后跑一遍，提前发现环境问题"
      onClose={() => setOpen(false)}
      busy={busy}
      footer={
        <>
          <button
            className="button ghost"
            disabled={!report}
            onClick={async () => {
              if (!report) return;
              await navigator.clipboard.writeText(reportText(report));
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
            type="button"
          >
            <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
            {copied ? '已复制报告' : '复制报告'}
          </button>
          <div className="button-group">
            <button className="button" onClick={() => void run()} disabled={busy} type="button">
              <RefreshCw
                size={14}
                strokeWidth={1.75}
                className={busy ? 'spin' : undefined}
                aria-hidden="true"
              />
              {busy ? '检测中…' : '重新检测'}
            </button>
            <button className="button primary" onClick={() => setOpen(false)} type="button">
              完成
            </button>
          </div>
        </>
      }
    >
      <EnvCheckBody report={report} busy={busy} error={error} />
    </Modal>
  ) : null;

  return embedded ? (
    <>
      {row}
      {modal}
    </>
  ) : (
    <article className="settings-card">
      {row}
      {modal}
    </article>
  );
}

/** 启动自检弹出用：主进程推来的报告直接展示，可重新检测或去修浏览器连接。 */
export function EnvCheckDialog({
  report,
  onClose,
  onBrowserSetup,
}: {
  report: EnvCheckReport;
  onClose: () => void;
  onBrowserSetup: () => void;
}) {
  const [current, setCurrent] = useState(report);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      setCurrent(await window.desktop.checkEnvironment());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '自检失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  const broken = current.items.some((one) => one.status !== 'ok');
  const browserProblem = current.items.some((one) => one.key === 'bridge' && one.status !== 'ok');

  return (
    <Modal
      title="运行环境自检"
      subtitle="首次安装或版本更新后自动检查，标红项目会影响采集与上架"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button
            className="button ghost"
            onClick={async () => {
              await navigator.clipboard.writeText(reportText(current));
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
            type="button"
          >
            <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
            {copied ? '已复制报告' : '复制报告'}
          </button>
          <div className="button-group">
            <button className="button" onClick={() => void run()} disabled={busy} type="button">
              <RefreshCw
                size={14}
                strokeWidth={1.75}
                className={busy ? 'spin' : undefined}
                aria-hidden="true"
              />
              {busy ? '检测中…' : '重新检测'}
            </button>
            {browserProblem || broken ? (
              <button className="button primary" onClick={onBrowserSetup} type="button">
                修复浏览器连接
              </button>
            ) : (
              <button className="button primary" onClick={onClose} type="button">
                我知道了
              </button>
            )}
          </div>
        </>
      }
    >
      <EnvCheckBody report={current} busy={busy} error={error} />
    </Modal>
  );
}
