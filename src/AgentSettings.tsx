import { useEffect, useRef, useState } from 'react';
import { Download, Eye, EyeOff, LoaderCircle, Trash2, Upload } from 'lucide-react';
import { Modal } from './components';
import { platformMeta } from './platforms';
import type { AgentConfig, AgentConfigInput, CategoryRecipeSummary } from './types';

const editable = (c: AgentConfig): AgentConfigInput => ({
  baseUrl: c.baseUrl,
  model: c.model,
  apiKey: '',
  autoAdaptNewCategory: c.autoAdaptNewCategory ?? true,
  autoDiagnose: false,
  autoReadPage: false,
  autoRecover: false,
});

export function AgentSettings({ onClose }: { onClose: () => void }) {
  const [config, setConfig] = useState<AgentConfig>({ baseUrl: '', model: '', keySaved: false });
  const [input, setInput] = useState<AgentConfigInput>({
    baseUrl: '',
    model: '',
    apiKey: '',
    autoAdaptNewCategory: true,
    autoDiagnose: false,
    autoReadPage: false,
    autoRecover: false,
  });
  const [recipes, setRecipes] = useState<CategoryRecipeSummary[]>([]);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [visible, setVisible] = useState(false);
  const [fieldError, setFieldError] = useState<'baseUrl' | 'model' | 'apiKey' | null>(null);
  const addressRef = useRef<HTMLInputElement>(null),
    modelRef = useRef<HTMLInputElement>(null),
    keyRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (error && !busy && fieldError)
      ({ baseUrl: addressRef, model: modelRef, apiKey: keyRef })[fieldError].current?.focus();
  }, [error, busy, fieldError]);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      window.desktop.agentConfig(),
      window.desktop.categoryRecipesList().catch(() => [] as CategoryRecipeSummary[]),
    ])
      .then(([c, list]) => {
        if (alive) {
          setConfig(c);
          setInput(editable(c));
          setRecipes(list);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const change = (value: Partial<AgentConfigInput>) => {
    setInput((v) => ({ ...v, ...value }));
    setMessage('');
    setError('');
    setFieldError(null);
  };

  const perform = async (kind: 'save' | 'test') => {
    if (loading || busy) return;
    setBusy(kind);
    setError('');
    setMessage('');
    try {
      if (kind === 'save') {
        const c = await window.desktop.saveAgentConfig({
          ...input,
          autoDiagnose: false,
          autoReadPage: false,
          autoRecover: false,
        });
        setConfig(c);
        setInput(editable(c));
        setMessage(
          c.keySaved
            ? '设置已保存，API Key 已加密存入本机。遇到新类目时将自动生成并缓存本地适配规则。'
            : '设置已保存；使用云端模型自动适配新类目还需要填写 API Key。',
        );
        setVisible(false);
      } else {
        const result = await window.desktop.testAgentConfig(input);
        setMessage(
          `模型已响应 · ${result.model} · ${(result.durationMs / 1000).toFixed(2)} 秒。请点击「保存设置」生效。`,
        );
      }
    } catch (e) {
      const m = (e as Error).message;
      setError(m);
      setFieldError(
        /地址|HTTPS/.test(m)
          ? 'baseUrl'
          : /API Key|认证/.test(m)
            ? 'apiKey'
            : /模型名称|模型名/.test(m)
              ? 'model'
              : null,
      );
    } finally {
      setBusy('');
    }
  };

  const handleImportRecipe = async () => {
    if (busy) return;
    setBusy('import');
    setError('');
    setMessage('');
    try {
      const res = await window.desktop.categoryRecipeImport();
      if (res) {
        setRecipes(res.list);
        setMessage(`已导入类目规则：${res.imported.categoryPath}（后续同类目零 AI 消耗直接执行）`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const handleExportRecipe = async (item: CategoryRecipeSummary) => {
    if (busy) return;
    setBusy(`export:${item.platform}:${item.categoryKey}`);
    setError('');
    setMessage('');
    try {
      const res = await window.desktop.categoryRecipeExport({
        platform: item.platform,
        categoryKey: item.categoryKey,
      });
      if (res) setMessage(`规则已导出到：${res.path}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const handleDeleteRecipe = async (item: CategoryRecipeSummary) => {
    if (busy) return;
    setBusy(`delete:${item.platform}:${item.categoryKey}`);
    setError('');
    setMessage('');
    try {
      const list = await window.desktop.categoryRecipeDelete({
        platform: item.platform,
        categoryKey: item.categoryKey,
      });
      setRecipes(list);
      setMessage(`已清除「${item.categoryPath}」的缓存规则，下次上架该类目时将重新学习。`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal
      title="新类目自适配 Agent 设置"
      subtitle="已适配类目全程走本地确定性脚本（0 Token），仅在发现新类目或平台属性改版时接入一次并沉淀规则。"
      onClose={onClose}
      busy={!!busy}
      footer={
        <>
          <span className="footer-note">密钥只用于你填写的模型接口（同时支持 AI 生图规划）</span>
          <div className="button-group">
            <button
              className="button"
              disabled={!!busy || loading}
              onClick={() => void perform('test')}
            >
              {busy === 'test' ? <LoaderCircle size={15} className="spin" /> : null}
              {busy === 'test' ? '正在验证…' : '验证连接'}
            </button>
            <button
              className="button primary"
              disabled={!!busy || loading}
              onClick={() => void perform('save')}
            >
              {busy === 'save' ? '正在保存…' : '保存设置'}
            </button>
          </div>
        </>
      }
    >
      <div className="modal-body agent-settings">
        {loading ? <p role="status">正在读取设置…</p> : null}
        <fieldset disabled={!!busy || loading}>
          <label>
            接口地址
            <input
              ref={addressRef}
              aria-invalid={fieldError === 'baseUrl'}
              aria-describedby={fieldError === 'baseUrl' ? 'agent-settings-error' : undefined}
              data-autofocus
              autoComplete="off"
              placeholder="https://你的模型接口/v1"
              value={input.baseUrl}
              onChange={(e) => change({ baseUrl: e.target.value })}
            />
            <small>
              支持 OpenAI 兼容接口（如 DeepSeek、通义千问、Kimi、本机 Ollama 等），会请求
              /chat/completions。
            </small>
          </label>
          <label>
            模型名称
            <input
              ref={modelRef}
              aria-invalid={fieldError === 'model'}
              aria-describedby={fieldError === 'model' ? 'agent-settings-error' : undefined}
              autoComplete="off"
              placeholder="例如 deepseek-chat / qwen-plus"
              value={input.model}
              onChange={(e) => change({ model: e.target.value })}
            />
            <small>支持标准 JSON 文本输出的通用模型即可，无需昂贵推理模型。</small>
          </label>
          <label>
            API Key
            <div className="agent-key">
              <input
                ref={keyRef}
                aria-invalid={fieldError === 'apiKey'}
                aria-describedby={fieldError === 'apiKey' ? 'agent-settings-error' : undefined}
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={
                  config.keySaved
                    ? '留空保留已保存的密钥'
                    : '填写云端 API Key（本机 Ollama 可留空）'
                }
                value={input.apiKey}
                onChange={(e) => change({ apiKey: e.target.value, clearKey: false })}
              />
              <button
                className="icon-button"
                type="button"
                aria-label={visible ? '隐藏密钥' : '显示密钥'}
                aria-pressed={visible}
                onClick={() => setVisible((v) => !v)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <small>
              {config.keySaved
                ? '已保存的密钥不会回显；更换接口地址时需要重新填写。'
                : '保存时使用 Mac / Windows 系统加密服务。'}
            </small>
          </label>
          {config.keySaved ? (
            <label className="agent-checkbox">
              <input
                type="checkbox"
                checked={!!input.clearKey}
                onChange={(e) => change({ clearKey: e.target.checked, apiKey: '' })}
              />
              删除已保存的 API Key
            </label>
          ) : null}

          <div className="agent-auto-settings">
            <h3>按需介入策略</h3>
            <label className="agent-checkbox">
              <input
                type="checkbox"
                checked={input.autoAdaptNewCategory ?? true}
                onChange={(e) => change({ autoAdaptNewCategory: e.target.checked })}
              />
              遇到未适配新类目、平台属性改版或新同义词时，自动调用 Agent 生成并缓存本地类目规则
            </label>
            <small>
              已缓存且结构未变的类目完全走本地确定性规则，不再消耗 Token。3C
              认证、品牌、生产许可证、保质期等合规必填项绝不会由 AI 编造。
            </small>
          </div>
        </fieldset>

        <div className="agent-recipes">
          <div className="agent-recipes-head">
            <div>
              <h3>已沉淀的本地类目规则（{recipes.length}）</h3>
              <p>规则为纯 JSON，不含账号或密钥，支持导出分享或直接导入社区规则免 AI 使用。</p>
            </div>
            <button
              className="button"
              type="button"
              disabled={!!busy || loading}
              onClick={() => void handleImportRecipe()}
            >
              <Upload size={14} strokeWidth={1.75} aria-hidden="true" />
              导入规则
            </button>
          </div>

          {recipes.length ? (
            <div className="agent-recipe-list">
              {recipes.map((item) => (
                <div className="agent-recipe-row" key={`${item.platform}:${item.categoryKey}`}>
                  <div className="agent-recipe-info">
                    <div className="agent-recipe-title">
                      <span className="agent-recipe-platform">
                        {platformMeta(item.platform).label}
                      </span>
                      <strong>{item.categoryPath || item.categoryKey}</strong>
                      <span className={`agent-recipe-badge ${item.verified ? 'ok' : ''}`}>
                        {item.verified ? '已验证' : '待验证'}
                      </span>
                    </div>
                    <p className="agent-recipe-meta">
                      映射 {item.fieldAliasCount} · 同义词 {item.optionAliasCount} · 提取器{' '}
                      {item.extractorCount} · 默认值 {item.safeDefaultCount}
                      {item.manualRequired.length
                        ? ` · 需人工合规项：${item.manualRequired.slice(0, 4).join('、')}`
                        : ''}
                    </p>
                  </div>
                  <div className="agent-recipe-actions">
                    <button
                      className="icon-button"
                      type="button"
                      title="导出 JSON 规则"
                      aria-label={`导出 ${item.categoryPath} 规则`}
                      disabled={!!busy}
                      onClick={() => void handleExportRecipe(item)}
                    >
                      <Download size={15} strokeWidth={1.75} />
                    </button>
                    <button
                      className="icon-button"
                      type="button"
                      title="删除缓存（下次重新适配）"
                      aria-label={`删除 ${item.categoryPath} 规则`}
                      disabled={!!busy}
                      onClick={() => void handleDeleteRecipe(item)}
                    >
                      <Trash2 size={15} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="agent-recipes-empty">
              暂无已缓存类目规则。保存新类目草稿时将自动沉淀到这里，或点击右上角导入已有 JSON 规则。
            </p>
          )}
        </div>

        <div className="agent-data-note">
          <strong>适配新类目时会发送哪些资料</strong>
          <p>
            仅发送目标类目的后台属性定义（名称、必填、下拉选项）以及当前样本商品的标题、规格与已有属性。店铺账号密码、Cookie、图片文件及整个后台页面均不会发送。
          </p>
        </div>
        {error ? (
          <div className="error-message" role="alert" id="agent-settings-error">
            {error}
            {fieldError === 'baseUrl' ? (
              <p>请使用服务商提供的完整地址，例如 https://你的服务商/v1。</p>
            ) : null}
          </div>
        ) : null}
        {message ? (
          <p className="agent-feedback" role="status">
            {message}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
