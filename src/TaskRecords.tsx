import { useDeferredValue, useState } from 'react';
import { ClipboardList, ExternalLink, Image, RotateCcw, Search, Trash2, X } from 'lucide-react';
import type { Task, Workspace } from './types';
import { normalizePlatform, platformMeta, type PlatformId } from './platforms';
import { isDouyinProduct, isTaobaoProduct } from './domain';
import { taskIsActive, taskIsHistory, taskStatusLabel } from './task-progress';

type RecordFilter = 'all' | 'succeeded' | 'attention' | 'cleared';

function formatTime(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN');
}

function taskPlatform(task: Task, shops: Workspace['shops']): PlatformId {
  if (task.platform) return normalizePlatform(task.platform);
  const shop = shops.find((s) => s.id === task.shopId);
  if (shop?.platform) return normalizePlatform(shop.platform);
  if (task.productSnapshot) {
    if (isDouyinProduct(task.productSnapshot)) return 'douyin';
    if (isTaobaoProduct(task.productSnapshot)) return 'taobao';
  }
  return 'pdd';
}

export function TaskRecords({
  data,
  onWorkspace,
  onNotice,
  onOpenProgress,
}: {
  data: Workspace;
  onWorkspace: (workspace: Workspace) => void;
  onNotice: (message: string) => void;
  onOpenProgress: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<RecordFilter>('all');
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim().toLowerCase());
  const [selected, setSelected] = useState(new Set<string>());

  const running = data.tasks.some(taskIsActive);
  const activeRecords = data.tasks.filter((task) => !task.clearedAt && taskIsHistory(task));
  const clearedRecords = data.tasks.filter((task) => !!task.clearedAt && taskIsHistory(task));
  const succeededRecords = activeRecords.filter((task) => task.status === 'succeeded');
  const attentionRecords = activeRecords.filter((task) => task.status !== 'succeeded');

  const clearedView = filter === 'cleared';
  const baseTasks =
    filter === 'cleared'
      ? clearedRecords
      : filter === 'succeeded'
        ? succeededRecords
        : filter === 'attention'
          ? attentionRecords
          : activeRecords;

  const visibleTasks = baseTasks.filter((task) => {
    if (!search) return true;
    return [task.title, task.code, task.shopName, task.error?.message || '']
      .join(' ')
      .toLowerCase()
      .includes(search);
  });

  const selectedIds = visibleTasks.filter((task) => selected.has(task.id)).map((task) => task.id);

  const changeRecords = async (ids: string[], restore = false) => {
    if (busy || !ids.length) return;
    setBusy(true);
    try {
      onWorkspace(
        await (restore
          ? window.desktop.restoreTaskRecords(ids)
          : window.desktop.clearTaskRecords(ids)),
      );
      setSelected(new Set());
      onNotice(
        restore ? `已恢复 ${ids.length} 条记录` : `已清理 ${ids.length} 条记录，可在“已清理”中恢复`,
      );
    } catch (error) {
      onNotice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="records-card" aria-label="执行记录列表">
      <div className="records-card-toolbar">
        <div className="filters" aria-label="执行记录分类">
          {(
            [
              ['all', '全部记录', activeRecords.length],
              ['succeeded', '草稿已保存', succeededRecords.length],
              ['attention', '失败与待处理', attentionRecords.length],
              ['cleared', '已清理', clearedRecords.length],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              className={filter === key ? 'active' : ''}
              aria-pressed={filter === key}
              disabled={busy}
              onClick={() => {
                setFilter(key);
                setSelected(new Set());
              }}
            >
              {label}
              <span>{count}</span>
            </button>
          ))}
        </div>

        <div className="records-toolbar-right">
          <label className="search records-search">
            <Search size={15} strokeWidth={1.75} />
            <input
              aria-label="搜索执行记录"
              placeholder="搜索商品、编码或店铺"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="icon-button small"
                aria-label="清空搜索"
                onClick={() => setQuery('')}
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            className="button"
            disabled={busy || running || !selectedIds.length}
            onClick={() => void changeRecords(selectedIds, clearedView)}
          >
            {clearedView ? (
              <RotateCcw size={14} strokeWidth={1.75} />
            ) : (
              <Trash2 size={14} strokeWidth={1.75} />
            )}
            {clearedView ? '恢复所选' : '清理所选'}
            {selectedIds.length ? `（${selectedIds.length}）` : ''}
          </button>
          <button
            type="button"
            className={`button ghost${clearedView ? '' : ' danger-ghost'}`}
            disabled={busy || running || !visibleTasks.length}
            onClick={() =>
              void changeRecords(
                visibleTasks.map((task) => task.id),
                clearedView,
              )
            }
          >
            {clearedView ? '恢复全部' : '清理全部'}
          </button>
        </div>
      </div>

      <div className="records-subbar">
        {visibleTasks.length ? (
          <label className="records-select-all">
            <input
              type="checkbox"
              aria-label={clearedView ? '选择全部已清理记录' : '选择全部执行记录'}
              checked={selectedIds.length === visibleTasks.length}
              disabled={busy || running}
              onChange={(event) =>
                setSelected(
                  event.target.checked ? new Set(visibleTasks.map((task) => task.id)) : new Set(),
                )
              }
            />
            <span>{selectedIds.length ? `已选 ${selectedIds.length} 条记录` : '全选当前列表'}</span>
          </label>
        ) : (
          <span />
        )}
        <p className="records-hint">
          清理记录保留商品资料、店铺与后台草稿，可在「已清理」中恢复
          {running ? '；当前正在执行，结束或暂停后可清理' : ''}
        </p>
      </div>

      {visibleTasks.length ? (
        <div className="records-list">
          {visibleTasks.map((task) => {
            const target = taskPlatform(task, data.shops);
            const platform = platformMeta(target);
            const snap = task.productSnapshot;
            const thumb = snap?.main?.[0] ? snap.images?.[snap.main[0]]?.url : '';
            const timeText = formatTime(task.time);
            const clearedText = formatTime(task.clearedAt);
            const isFail = task.status !== 'succeeded' && !!task.error;
            const isChecked = selected.has(task.id);

            return (
              <article
                className={`record-item${isFail ? ' is-error' : ''}${isChecked ? ' is-selected' : ''}`}
                key={task.id}
              >
                <input
                  className="record-checkbox"
                  type="checkbox"
                  aria-label={`选择记录 ${task.title} ${task.id.slice(0, 8)}`}
                  checked={isChecked}
                  disabled={busy || running}
                  onChange={(event) =>
                    setSelected((old) => {
                      const next = new Set(old);
                      event.target.checked ? next.add(task.id) : next.delete(task.id);
                      return next;
                    })
                  }
                />

                <span className="record-thumb" aria-hidden="true">
                  {thumb ? (
                    <img src={thumb} alt="" />
                  ) : (
                    <ClipboardList size={18} strokeWidth={1.65} />
                  )}
                </span>

                <div className="record-body">
                  <div className="record-head">
                    <h3>{task.title}</h3>
                    <span
                      className={`status ${
                        task.status === 'succeeded' ? 'ready' : task.error ? 'warning' : 'neutral'
                      }`}
                    >
                      {taskStatusLabel(task)}
                    </span>
                  </div>

                  <div className="record-meta">
                    <span className={`platform-chip platform-${target}`}>{platform.label}</span>
                    <span className="record-shop">{task.shopName}</span>
                    <span className="record-sep">·</span>
                    <code className="record-code">{task.code}</code>
                    {timeText ? (
                      <>
                        <span className="record-sep">·</span>
                        <time>{timeText}</time>
                      </>
                    ) : null}
                    {task.runElapsedMs !== undefined ? (
                      <>
                        <span className="record-sep">·</span>
                        <span>用时 {(task.runElapsedMs / 1000).toFixed(2)} 秒</span>
                      </>
                    ) : null}
                    {clearedView && clearedText ? (
                      <>
                        <span className="record-sep">·</span>
                        <span>清理于 {clearedText}</span>
                      </>
                    ) : null}
                  </div>

                  {task.result ? (
                    <p className="record-result">
                      商品 ID：<code>{task.result.goodsId}</code> · 后台状态：{task.result.status}
                    </p>
                  ) : null}

                  {task.error ? (
                    <div className="task-error">
                      {task.phase ? <strong>停止步骤（{task.phase}）：</strong> : null}
                      {task.error.message}
                    </div>
                  ) : null}

                  <div className="record-details">
                    {task.agentDiagnosis ? (
                      <details>
                        <summary>Agent 处理记录</summary>
                        <p>
                          {task.agentDiagnosis.summary ||
                            task.agentDiagnosis.error ||
                            '尚无处理结论'}
                        </p>
                        {task.agentDiagnosis.operations?.map((operation, i) => (
                          <p key={i}>
                            {operation.name} · {operation.ok ? '完成' : '未完成'} ·{' '}
                            {operation.message}
                          </p>
                        ))}
                      </details>
                    ) : null}
                    {task.backendChecks?.length ? (
                      <details>
                        <summary>资料核验</summary>
                        <div className="table-scroll">
                          <table className="timing-table checks-table">
                            <thead>
                              <tr>
                                <th>项目</th>
                                <th>结果</th>
                                <th>依据</th>
                              </tr>
                            </thead>
                            <tbody>
                              {task.backendChecks.map((check, i) => (
                                <tr key={check.key || i}>
                                  <td>{check.label}</td>
                                  <td>
                                    {
                                      (
                                        {
                                          pending: '待核验',
                                          passed: '已核对',
                                          failed: '不一致',
                                          not_checked: '未执行',
                                          not_applicable: '不适用',
                                        } as const
                                      )[check.status]
                                    }
                                  </td>
                                  <td>
                                    {check.message || '此步骤尚未完成'}
                                    {check.checkedAt ? (
                                      <small>
                                        {check.stage === 'saved' ? '草稿读回' : '填写页核对'} ·{' '}
                                        {new Date(check.checkedAt).toLocaleTimeString('zh-CN')}
                                      </small>
                                    ) : null}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    ) : null}
                    {task.timings?.length ? (
                      <details>
                        <summary>分步耗时</summary>
                        <div className="table-scroll">
                          <table className="timing-table">
                            <thead>
                              <tr>
                                <th>次数</th>
                                <th>步骤</th>
                                <th>耗时</th>
                                <th>结果</th>
                              </tr>
                            </thead>
                            <tbody>
                              {task.timings.map((timing, i) => (
                                <tr key={i}>
                                  <td>{timing.attempt}</td>
                                  <td>{timing.name}</td>
                                  <td>
                                    {timing.durationMs !== undefined
                                      ? `${(timing.durationMs / 1000).toFixed(2)} 秒`
                                      : '执行中'}
                                  </td>
                                  <td>
                                    {timing.status === 'done'
                                      ? '完成'
                                      : timing.status === 'failed'
                                        ? '失败'
                                        : timing.status === 'interrupted'
                                          ? '中断'
                                          : '执行中'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    ) : null}
                    {task.logs?.length ? (
                      <details>
                        <summary>操作日志</summary>
                        <ol>
                          {task.logs.map((log, i) => (
                            <li key={i}>
                              {new Date(log.time).toLocaleTimeString('zh-CN')} {log.message}
                            </li>
                          ))}
                        </ol>
                      </details>
                    ) : null}
                  </div>
                </div>

                <div className="record-actions">
                  {clearedView ? (
                    <button
                      type="button"
                      className="button row-action-btn"
                      disabled={busy || running}
                      onClick={() => void changeRecords([task.id], true)}
                    >
                      <RotateCcw size={13} strokeWidth={1.75} />
                      恢复记录
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="button row-action-btn"
                        onClick={() => onOpenProgress(task.id)}
                      >
                        <ExternalLink size={13} strokeWidth={1.75} />
                        查看进度
                      </button>
                      {task.evidence ? (
                        <button
                          type="button"
                          className="button row-action-btn"
                          onClick={() => {
                            void window.desktop
                              .openEvidence(task.id)
                              .catch((error) => onNotice(error.message));
                          }}
                        >
                          <Image size={13} strokeWidth={1.75} />
                          截图
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="button row-action-btn danger-btn"
                        disabled={busy || running}
                        onClick={() => void changeRecords([task.id])}
                      >
                        <Trash2 size={13} strokeWidth={1.75} />
                        清理
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <span className="empty-symbol">
            <ClipboardList size={28} strokeWidth={1.5} />
          </span>
          <h3>
            {search
              ? '没有匹配的执行记录'
              : clearedView
                ? '没有已清理的历史记录'
                : '当前分类下没有记录'}
          </h3>
          <p>
            {search
              ? '试试其他商品标题、编码或店铺名'
              : clearedView
                ? '被清理的历史记录会暂存在这里，随时可以恢复'
                : '切换其他筛选分类，或到商品资料发起新的草稿任务'}
          </p>
        </div>
      )}
    </section>
  );
}
