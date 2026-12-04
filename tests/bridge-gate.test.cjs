const test = require('node:test');
const assert = require('node:assert/strict');
const { BrowserBridge, withBridgeGate } = require('../dist-electron/electron/browser-bridge');
const { ExecutionError } = require('../dist-electron/electron/execution');
const { TaskRunner } = require('../dist-electron/electron/task-runner');

test('暂停后的浏览器命令被拦截，独立的诊断调用仍可执行', async (t) => {
  const bridge = new BrowserBridge('https://example.invalid/');
  const fetch = t.mock.method(global, 'fetch', async () =>
    Response.json({ ok: true, data: { tree: [] } }),
  );
  await assert.rejects(
    withBridgeGate(
      () => {
        throw new ExecutionError('paused', '执行已暂停，可继续原任务', 'inspect_form');
      },
      () => bridge.call('snapshot'),
    ),
    (error) => error instanceof ExecutionError && error.code === 'paused',
  );
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await bridge.call('snapshot'), { tree: [] });
  assert.equal(fetch.mock.callCount(), 1);
});

test('超时的旧执行恢复时仍被拦截，其他任务不会继承旧任务状态', async (t) => {
  const bridge = new BrowserBridge('https://example.invalid/');
  const fetch = t.mock.method(global, 'fetch', async () =>
    Response.json({ ok: true, data: { tree: [] } }),
  );
  const realTimeout = global.setTimeout;
  t.mock.method(global, 'setTimeout', (callback, ms, ...args) => {
    const timer = realTimeout(callback, ms === 600000 ? 1 : ms, ...args);
    if (ms === 600000) timer.unref = () => timer;
    return timer;
  });

  const pending = Promise.withResolvers();
  const drained = Promise.withResolvers();
  const runner = new TaskRunner({}, '.', () => ({
    async execute() {
      await pending.promise;
      try {
        await bridge.call('snapshot');
        drained.resolve(null);
      } catch (error) {
        drained.resolve(error);
      }
    },
  }));
  runner.preflight = () => ({ platform: 'taobao' });
  runner.patch = (task, values) => Object.assign(task, values);
  const task = { id: 'synthetic', status: 'prepared' };
  await runner.batch([task], false);
  assert.equal(task.status, 'awaiting_user');
  pending.resolve();
  assert.match((await drained.promise)?.message || '', /超时中止/);
  assert.equal(fetch.mock.callCount(), 0);
  await withBridgeGate(
    () => {},
    () => bridge.call('snapshot'),
  );
  assert.equal(fetch.mock.callCount(), 1);
});
