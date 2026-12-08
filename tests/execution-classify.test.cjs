const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const dist = path.join(__dirname, '..', 'dist-electron', 'electron', 'execution.js');
const { ExecutionError, classifyError } = require(dist);

test('未预期异常保留调用栈，方便定位到底是哪一行在按数组迭代', () => {
  const boom = new TypeError(
    'object is not iterable (cannot read property Symbol(Symbol.iterator))',
  );
  const failure = classifyError(boom, { status: 'running' });
  assert.equal(failure.code, 'platform_changed');
  assert.match(failure.message, /object is not iterable/);
  assert.ok(failure.details, '应带上 details');
  assert.equal(failure.details.errorName, 'TypeError');
  assert.ok(Array.isArray(failure.details.stack), 'stack 应是数组');
  assert.ok(failure.details.stack.length > 0, 'stack 不能为空');
  assert.match(failure.details.stack.join('\n'), /execution-classify|at /);
});

test('已保存过商品时异常会降级成 save_uncertain，但栈同样保留', () => {
  const boom = new Error('Cannot read properties of undefined');
  const failure = classifyError(boom, {
    status: 'running',
    saveAttemptedAt: new Date().toISOString(),
  });
  assert.equal(failure.code, 'save_uncertain');
  assert.ok(failure.details && Array.isArray(failure.details.stack));
});

test('ExecutionError 原样返回，不被包装成平台变化', () => {
  const original = new ExecutionError('invalid_product', '缺资料', 'edit_product', false);
  assert.equal(classifyError(original, { status: 'running' }), original);
});
