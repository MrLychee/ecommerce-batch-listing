const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const crypto = require('node:crypto');
const ts = require('typescript');

// 内存转译当前源码，不依赖 dist-electron。
const cache = new Map();
function loadSource(filename) {
  filename = path.resolve(filename);
  if (cache.has(filename)) return cache.get(filename).exports;
  const mod = new Module(filename, module);
  cache.set(filename, mod);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = mod.require.bind(mod);
  mod.require = (id) => {
    const candidate = id.startsWith('.') ? path.resolve(path.dirname(filename), id) + '.ts' : '';
    return candidate && fs.existsSync(candidate) ? loadSource(candidate) : originalRequire(id);
  };
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: filename,
  }).outputText;
  mod._compile(source, filename);
  return mod.exports;
}

const bridge = loadSource('electron/bridge-setup.ts');
const installation = loadSource('electron/browser-installation.ts');

test('更新后「连接失效」按状态决定怎么修', () => {
  assert.equal(bridge.decideBridgeRepair('version_mismatch'), 'restart');
  assert.equal(bridge.decideBridgeRepair('service_unavailable'), 'start');
  // 扩展没连上只能靠用户开浏览器；已就绪与不支持系统都不该动手。
  assert.equal(bridge.decideBridgeRepair('extension_disconnected'), 'none');
  assert.equal(bridge.decideBridgeRepair('ready'), 'none');
  assert.equal(bridge.decideBridgeRepair('unsupported'), 'none');
});

test('扩展目录：首次建固定路径，内容没变就复用，变了原地刷新，用户改过就另开一份', () => {
  assert.equal(
    installation.planExtensionExport({ exists: false, contentHash: 'h1', complete: false }),
    'create',
  );
  assert.equal(
    installation.planExtensionExport({
      exists: true,
      recordedHash: 'h1',
      contentHash: 'h1',
      complete: true,
    }),
    'reuse',
  );
  assert.equal(
    installation.planExtensionExport({
      exists: true,
      recordedHash: 'h1',
      contentHash: 'h2',
      complete: true,
    }),
    'refresh',
  );
  // 目录里文件被用户动过（complete=false）绝不能覆盖。
  assert.equal(
    installation.planExtensionExport({
      exists: true,
      recordedHash: 'h1',
      contentHash: 'h2',
      complete: false,
    }),
    'sibling',
  );
  // 没有哈希标记 = 不是我们写的，也别覆盖。
  assert.equal(
    installation.planExtensionExport({ exists: true, contentHash: 'h2', complete: true }),
    'sibling',
  );
});

test('守护进程二进制复制到用户数据目录，且按内容哈希分目录', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-stage-'));
  const resources = path.join(root, 'resources');
  const userData = path.join(root, 'userData');
  const name = process.platform === 'win32' ? 'kimi-webbridge.exe' : 'kimi-webbridge';
  const source = path.join(
    resources,
    'bridge-runtime',
    `${process.platform}-${process.arch}`,
    name,
  );
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fs.writeFileSync(source, Buffer.from('fake-daemon-bytes'));

  const staged = await bridge.stageBridgeRuntime(resources, userData);
  const expected = crypto
    .createHash('sha256')
    .update('fake-daemon-bytes')
    .digest('hex')
    .slice(0, 12);
  assert.equal(staged, path.join(userData, 'bridge', expected));
  assert.deepEqual(
    fs.readFileSync(
      path.join(staged, 'bridge-runtime', `${process.platform}-${process.arch}`, name),
    ),
    fs.readFileSync(source),
  );

  // 再跑一次是幂等的，不重写。
  const before = fs.statSync(
    path.join(staged, 'bridge-runtime', `${process.platform}-${process.arch}`, name),
  ).mtimeMs;
  const again = await bridge.stageBridgeRuntime(resources, userData);
  assert.equal(again, staged);
  assert.equal(
    fs.statSync(path.join(again, 'bridge-runtime', `${process.platform}-${process.arch}`, name))
      .mtimeMs,
    before,
  );
  fs.rmSync(root, { recursive: true, force: true });
});

test('不支持的系统或不存在的二进制时退回原资源目录', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-stage-'));
  assert.equal(await bridge.stageBridgeRuntime(root, path.join(root, 'ud'), 'linux', 'x64'), root);
  assert.equal(await bridge.stageBridgeRuntime(root, path.join(root, 'ud'), 'win32', 'x64'), root);
  fs.rmSync(root, { recursive: true, force: true });
});

test('暂存目录只保留两代，避免每次更新多留一个 10MB 二进制', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-prune-'));
  const resources = path.join(root, 'resources');
  const userData = path.join(root, 'userData');
  const name = process.platform === 'win32' ? 'kimi-webbridge.exe' : 'kimi-webbridge';
  const source = path.join(
    resources,
    'bridge-runtime',
    `${process.platform}-${process.arch}`,
    name,
  );
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fs.writeFileSync(source, Buffer.from('current-daemon'));

  const rootDir = path.join(userData, 'bridge');
  const old = ['aaaa1111', 'bbbb2222', 'cccc3333'];
  old.forEach((hash, i) => {
    const dir = path.join(rootDir, hash);
    fs.mkdirSync(path.join(dir, 'bridge-runtime', `${process.platform}-${process.arch}`), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(dir, 'bridge-runtime', `${process.platform}-${process.arch}`, name),
      'old',
    );
    const stamp = new Date(Date.now() - (i + 1) * 60_000);
    fs.utimesSync(dir, stamp, stamp);
  });

  const staged = await bridge.stageBridgeRuntime(resources, userData);
  const left = fs.readdirSync(rootDir).sort();
  assert.equal(left.length, 2, '应只剩当前 + 上一代');
  assert.ok(left.includes(path.basename(staged)));
  assert.ok(left.includes('aaaa1111'), '最新的一份旧版本要留着（可能正在跑）');
  fs.rmSync(root, { recursive: true, force: true });
});
