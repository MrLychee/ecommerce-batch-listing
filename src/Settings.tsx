import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FlaskConical,
  FolderOpen,
  Globe,
  KeyRound,
  Plug,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { BrowserConnectionStatus, McpStatus, UpdateState } from './types';
import { EnvCheckCard } from './EnvCheck';

const BROWSER_TEXT: Record<BrowserConnectionStatus['state'], string> = {
  ready: '已连接，可以开始执行任务',
  extension_disconnected: '浏览器插件没有连上，点「连接教程」按步骤装一次',
  service_unavailable: '本机的桥接服务没起来，点「重新检测」',
  version_mismatch: '插件与本机服务版本不一致，点「连接教程」看升级步骤',
  unsupported: '当前的浏览器不受支持，请用 Chrome 或 Edge',
};

type Props = {
  browserStatus: BrowserConnectionStatus | null;
  checkingBrowser: boolean;
  version: string;
  updateState: UpdateState | null;
  encryptionAvailable: boolean;
  onCheckBrowser: () => void;
  onBrowserSetup: () => void;
  onAgentSettings: () => void;
  onUpdates: () => void;
  onOpenSandbox: () => void;
  onDataFolder: () => void;
};

export function Settings({
  browserStatus,
  checkingBrowser,
  version,
  updateState,
  encryptionAvailable,
  onCheckBrowser,
  onBrowserSetup,
  onAgentSettings,
  onUpdates,
  onOpenSandbox,
  onDataFolder,
}: Props) {
  const ready = browserStatus?.state === 'ready';
  const state = browserStatus?.state;
  const [mcp, setMcp] = useState<McpStatus | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpError, setMcpError] = useState('');
  const [mcpCopied, setMcpCopied] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);
  const [mcpShowConfig, setMcpShowConfig] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const promptTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    window.desktop
      ?.mcpStatus?.()
      .then((res) => {
        if (alive && res) setMcp(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (promptTimerRef.current !== null) window.clearTimeout(promptTimerRef.current);
    };
  }, []);

  const toggleMcp = async () => {
    if (!window.desktop?.mcpUpdate || mcpBusy) return;
    setMcpBusy(true);
    setMcpError('');
    try {
      const next = await window.desktop.mcpUpdate({ enabled: !(mcp?.enabled ?? false) });
      setMcp(next);
    } catch (error) {
      setMcpError(error instanceof Error ? error.message : '切换 MCP 通道失败，请重试');
    } finally {
      setMcpBusy(false);
    }
  };

  const rotateMcpToken = async () => {
    if (!window.desktop?.mcpUpdate || mcpBusy) return;
    setMcpBusy(true);
    setMcpError('');
    try {
      const next = await window.desktop.mcpUpdate({ rotateToken: true });
      setMcp(next);
    } catch (error) {
      setMcpError(error instanceof Error ? error.message : '重置密钥失败，请重试');
    } finally {
      setMcpBusy(false);
    }
  };

  const mcpConfigJson = mcp
    ? JSON.stringify(
        {
          mcpServers: {
            'goods-workspace': {
              url: mcp.url,
              headers: {
                Authorization: `Bearer ${mcp.token}`,
              },
            },
          },
        },
        null,
        2,
      )
    : '';

  const copyMcpConfig = async () => {
    if (!mcp) return;
    try {
      if (window.desktop?.mcpCopyConfig) {
        await window.desktop.mcpCopyConfig();
      } else {
        await navigator.clipboard.writeText(mcpConfigJson);
      }
      setMcpCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setMcpCopied(false), 1800);
    } catch {
      setMcpShowConfig(true);
    }
  };

  const copyMcpPrompt = async () => {
    if (!mcp) return;
    try {
      if (window.desktop?.mcpCopyPrompt) {
        await window.desktop.mcpCopyPrompt();
      } else {
        await navigator.clipboard.writeText(
          `请先调用 goods-workspace MCP 的 get_listing_guide、list_templates 和 get_template_spec 分析平台模板与字段要求，收集并整理商品资料后，调用 import_paths / upsert_product 入库自检，最后通过 save_to_draft 保存至目标店铺草稿箱。`,
        );
      }
      setPromptCopied(true);
      if (promptTimerRef.current !== null) window.clearTimeout(promptTimerRef.current);
      promptTimerRef.current = window.setTimeout(() => setPromptCopied(false), 1800);
    } catch {
      /* ignore clipboard error */
    }
  };
  const browserText = checkingBrowser
    ? '正在检测…'
    : !browserStatus
      ? '还没检测过浏览器连接'
      : BROWSER_TEXT[state!];
  const updateText =
    updateState?.status === 'available' && updateState.release
      ? `发现新版本 ${updateState.release.version}`
      : updateState?.status === 'downloading'
        ? `正在下载 ${Math.round(updateState.received / 1024 / 1024)} MB`
        : updateState?.status === 'ready'
          ? '新版本已下载，可以安装'
          : updateState?.status === 'error'
            ? '检查更新失败，重试一次或直接下载安装包'
            : '当前已是最新版';

  return (
    <section className="settings" aria-label="设置">
      <div className="page-heading">
        <div>
          <h1>设置</h1>
          <p>管理浏览器连接、运行环境、模型配置、本机资料与软件版本</p>
        </div>
      </div>

      <div className="settings-sections">
        <div className="settings-section">
          <h2 className="settings-section-title">连接与环境</h2>
          <article className="settings-card settings-group-card">
            <div className="settings-row">
              <span className="settings-icon" aria-hidden="true">
                <span
                  className={`breath ${
                    checkingBrowser ? 'wait' : ready ? 'on' : state ? 'warn' : 'off'
                  }`}
                />
              </span>
              <div className="settings-copy">
                <div className="settings-title-line">
                  <h3>浏览器连接</h3>
                  <span
                    className={`settings-badge ${
                      checkingBrowser ? 'info' : ready ? 'ok' : state ? 'warn' : 'neutral'
                    }`}
                  >
                    {checkingBrowser ? '检测中' : ready ? '已连接' : state ? '未就绪' : '未检测'}
                  </span>
                </div>
                <p className={ready ? '' : 'quiet-note'}>{browserText}</p>
                {browserStatus?.serviceVersion || browserStatus?.extensionVersion ? (
                  <p className="settings-meta-mono">
                    本机服务 {browserStatus?.serviceVersion || '未知'} · 插件{' '}
                    {browserStatus?.extensionVersion || '未知'}
                  </p>
                ) : null}
              </div>
              <div className="settings-actions">
                <button
                  className="button"
                  onClick={onCheckBrowser}
                  disabled={checkingBrowser}
                  type="button"
                >
                  <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
                  {checkingBrowser ? '检测中…' : '重新检测'}
                </button>
                <button className="button" onClick={onBrowserSetup} type="button">
                  <Globe size={15} strokeWidth={1.75} aria-hidden="true" />
                  连接教程
                </button>
              </div>
            </div>

            <EnvCheckCard embedded />

            <div className="settings-row settings-row-stack">
              <div className="settings-row-main">
                <span className="settings-icon" aria-hidden="true">
                  <Plug size={16} strokeWidth={1.75} />
                </span>
                <div className="settings-copy">
                  <div className="settings-title-line">
                    <h3>MCP 通道</h3>
                    <span
                      className={`settings-badge ${
                        mcp?.error ? 'warn' : mcp?.running ? 'ok' : 'neutral'
                      }`}
                    >
                      {mcp?.error
                        ? '启动受阻'
                        : mcp?.running
                          ? `运行中 · ${mcp.toolCount} 个工具`
                          : '未开启'}
                    </span>
                  </div>
                  <p className={mcpError || mcp?.error ? 'mcp-error-note' : 'quiet-note'}>
                    {mcpError ||
                      mcp?.error ||
                      '通用本机 MCP 协议通道：让外部 Agent 自动发现并分析平台模板、收集整理商品资料，并借用软件通道保存草稿'}
                  </p>
                  {mcp?.running ? (
                    <p className="settings-meta-mono">{mcp.url} · Bearer 鉴权 · 仅保存草稿箱</p>
                  ) : null}
                </div>
                <div className="settings-actions">
                  {mcp?.running ? (
                    <>
                      <button
                        className="button"
                        onClick={() => void copyMcpConfig()}
                        disabled={mcpBusy}
                        type="button"
                      >
                        {mcpCopied ? (
                          <Check size={14} strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
                        )}
                        {mcpCopied ? '已复制配置' : '复制配置'}
                      </button>
                      <button
                        className="button"
                        onClick={() => setMcpShowConfig((v) => !v)}
                        disabled={mcpBusy}
                        type="button"
                      >
                        {mcpShowConfig ? '收起详情' : '接入详情'}
                      </button>
                    </>
                  ) : (
                    <button
                      className="button primary"
                      onClick={() => void toggleMcp()}
                      disabled={mcpBusy}
                      type="button"
                    >
                      {mcpBusy ? '处理中…' : '开启通道'}
                    </button>
                  )}
                </div>
              </div>
              {mcp?.running && mcpShowConfig ? (
                <div className="mcp-config-drawer">
                  <div className="mcp-config-steps">
                    <span>1. 将下方 JSON 粘贴到任意支持 MCP 的 Agent 客户端</span>
                    <span>
                      2. Agent 自动调用 <code>list_templates</code> / <code>get_template_spec</code>{' '}
                      分析模板并整理商品资料
                    </span>
                    <span>
                      3. 调用 <code>import_paths</code> / <code>upsert_product</code> 入库自检，再由{' '}
                      <code>save_to_draft</code> 保存草稿
                    </span>
                  </div>
                  <pre className="mcp-config-code">{mcpConfigJson}</pre>
                  <div className="mcp-drawer-foot">
                    <div className="mcp-drawer-actions">
                      <button
                        className="button"
                        onClick={() => void copyMcpPrompt()}
                        disabled={mcpBusy}
                        type="button"
                      >
                        {promptCopied ? (
                          <Check size={14} strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
                        )}
                        {promptCopied ? '已复制指南' : '复制 Agent 指南'}
                      </button>
                      <button
                        className="button"
                        onClick={() => void rotateMcpToken()}
                        disabled={mcpBusy}
                        type="button"
                        title="重新生成 Bearer 访问密钥"
                      >
                        <KeyRound size={14} strokeWidth={1.75} aria-hidden="true" />
                        重置密钥
                      </button>
                    </div>
                    <button
                      className="button mcp-stop-btn"
                      onClick={() => void toggleMcp()}
                      disabled={mcpBusy}
                      type="button"
                    >
                      {mcpBusy ? '处理中…' : '停用通道'}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="settings-row">
              <span className="settings-icon" aria-hidden="true">
                <FlaskConical size={16} strokeWidth={1.75} />
              </span>
              <div className="settings-copy">
                <div className="settings-title-line">
                  <h3>隔离测试</h3>
                </div>
                <p className="quiet-note">
                  在临时目录离线验证模板解析、导出再导入、资料库锁及真店联调校验
                </p>
              </div>
              <div className="settings-actions">
                <button className="button" onClick={onOpenSandbox} type="button">
                  打开隔离测试
                </button>
              </div>
            </div>
          </article>
        </div>

        <div className="settings-section">
          <h2 className="settings-section-title">工作台与数据</h2>
          <article className="settings-card settings-group-card">
            <div className="settings-row">
              <span className="settings-icon" aria-hidden="true">
                <SlidersHorizontal size={16} strokeWidth={1.75} />
              </span>
              <div className="settings-copy">
                <div className="settings-title-line">
                  <h3>Agent 模型</h3>
                </div>
                <p className="quiet-note">用于页面异常诊断、按钮定位与字段核对的模型配置</p>
              </div>
              <div className="settings-actions">
                <button className="button" onClick={onAgentSettings} type="button">
                  打开模型设置
                </button>
              </div>
            </div>

            <div className="settings-row">
              <span className="settings-icon" aria-hidden="true">
                <FolderOpen size={16} strokeWidth={1.75} />
              </span>
              <div className="settings-copy">
                <div className="settings-title-line">
                  <h3>本机资料</h3>
                  <span className={`settings-badge ${encryptionAvailable ? 'ok' : 'warn'}`}>
                    {encryptionAvailable ? '系统钥匙串已加密' : '未启用加密存储'}
                  </span>
                </div>
                <p className="quiet-note">
                  商品资料、店铺凭据与执行记录均保存在本机目录，不经过外部服务器
                </p>
              </div>
              <div className="settings-actions">
                <button className="button" onClick={onDataFolder} type="button">
                  打开资料目录
                </button>
              </div>
            </div>
          </article>
        </div>

        <div className="settings-section">
          <h2 className="settings-section-title">版本与关于</h2>
          <article className="settings-card settings-group-card">
            <div className="settings-row">
              <span className="settings-icon" aria-hidden="true">
                <Download size={16} strokeWidth={1.75} />
              </span>
              <div className="settings-copy">
                <div className="settings-title-line">
                  <h3>软件更新</h3>
                  {version ? <code className="settings-version-tag">v{version}</code> : null}
                  {updateState?.status === 'available' ? (
                    <span className="settings-badge info">有新版本</span>
                  ) : null}
                </div>
                <p className={updateState?.status === 'available' ? '' : 'quiet-note'}>
                  {updateText}
                </p>
              </div>
              <div className="settings-actions">
                <button className="button" onClick={onUpdates} type="button">
                  查看版本与更新
                </button>
              </div>
            </div>

            <div className="settings-row settings-about-row">
              <span className="settings-about-mark" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none">
                  <rect x="2.5" y="2.5" width="6.5" height="6.5" rx="1.6" fill="currentColor" />
                  <rect
                    x="11"
                    y="2.5"
                    width="6.5"
                    height="6.5"
                    rx="1.6"
                    fill="currentColor"
                    opacity="0.55"
                  />
                  <rect
                    x="2.5"
                    y="11"
                    width="6.5"
                    height="6.5"
                    rx="1.6"
                    fill="currentColor"
                    opacity="0.55"
                  />
                  <rect x="11" y="11" width="6.5" height="6.5" rx="1.6" fill="currentColor" />
                </svg>
              </span>
              <div className="settings-copy">
                <div className="settings-title-line">
                  <h3>电商批量上架助手</h3>
                  <span className="settings-license-tag">PolyForm Noncommercial 1.0.0</span>
                </div>
                <p className="quiet-note">
                  本机运行，资料不出电脑 · 源码公开，个人开店和企业经营均须事先取得书面商业授权。
                  可通过项目仓库的 Issue 申请。
                </p>
              </div>
              <div className="settings-actions">
                <button
                  className="button"
                  onClick={() => void window.desktop.openRepository()}
                  type="button"
                  title="github.com/XXm222/ecommerce-batch-listing"
                >
                  <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                  项目仓库
                </button>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
