const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

// 与 douyin-readback-deep.test.cjs 同款：内存里转译当前源码，不依赖 dist-electron。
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
const { DouyinApiDraft, DOUYIN_PROFILE_DEFAULTS } = loadSource(
  path.join(__dirname, '../electron/platforms/douyin-api-draft.ts'),
);

const pid = '1234567890123456';
const shop = { id: 'readback-evidence', name: '测试店', account: 'test', platform: 'douyin' };
const product = () => ({
  title: '完整商品标题轮胎规格回归测试',
  skus: [
    { spec: 'A', single: '12.30', group: '9.90', stock: '10' },
    { spec: 'B', single: '23.40', group: '19.90', stock: '20' },
  ],
  main: ['https://example.test/a.png', 'https://example.test/b.png'],
  detail: ['https://example.test/detail.png'],
  images: {},
  sale: { freight_id: '123456', delivery_delay_day: '1' },
  fields: { max_buy_num: 3 },
  services: { storeInstallation: { templateId: '987654321' } },
});
const rows = () => [
  { spec_model_code: 'A', price: '12.30', stock_info: { stock_num: 10 }, spec_detail_ids: ['a'] },
  { spec_model_code: 'B', price: '23.40', stock_info: { stock_num: 20 }, spec_detail_ids: ['b'] },
];
const model = (skuDetail) => ({
  goods_category: { value: { category_leaf_id: 99 } },
  sku_detail: { value: skuDetail === undefined ? rows() : skuDetail },
  spec_detail: {
    value: [
      {
        name: '型号',
        spec_values: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
        ],
      },
    ],
  },
  pic: { value: product().main.map((url) => ({ url })) },
  description: { value: '<p><img src="https://example.test/detail.png"></p>' },
  freight_id: { value: '123456' },
  privilege_service: {
    value: { 'privilege#store_installation': { selected: true, option_id: '987654321' } },
  },
  delivery_delay_day: { value: 1 },
  max_buy_num: { value: '3' },
});

/** detailSeq: 每次 previewDetail 依次返回的 sku_detail 值，用完后重复最后一个。 */
function fixture(options = {}) {
  const cfg = structuredClone(DOUYIN_PROFILE_DEFAULTS);
  Object.assign(cfg.title, options.title || {});
  // 只有显式传了 detailSkuSeq 才用它覆盖 previewDetail 的 sku_detail，否则保持调用方给的 model。
  const hasSeq = Array.isArray(options.detailSkuSeq);
  const detailSeq = hasSeq ? options.detailSkuSeq : [[]];
  let detailCalls = 0;
  const api = new DouyinApiDraft(
    {
      async eval(script) {
        const input = JSON.parse(script.match(/\)\((\{"route"[\s\S]*)\)$/)[1]);
        if (input.route.includes('previewDetail')) {
          const m = options.model || model();
          if (hasSeq) {
            const sku = detailSeq[Math.min(detailCalls, detailSeq.length - 1)];
            detailCalls += 1;
            m.sku_detail = { value: sku };
          }
          return {
            ok: true,
            value: { code: 0, data: { name: product().title, status: 0, ...m } },
          };
        }
        if (input.route.includes('getSchema'))
          return {
            ok: true,
            value: {
              code: 0,
              data: { context: { product_id: pid }, model: options.schemaModel || {} },
            },
          };
        return {
          ok: true,
          value: { data: { 0: { product_id: pid, status: 0, draft_status: 1 } }, total: 1 },
        };
      },
    },
    path.join(__dirname, '__no_profile__'),
    async () => {},
  );
  const cachedProfile = { profile: cfg, sources: ['test'] };
  api.profileCache = new Map([
    ['', cachedProfile],
    [String(shop.id), cachedProfile],
  ]);
  const ctx = {
    patches: [],
    guard() {},
    async step(_key, work) {
      return work();
    },
    patch(v) {
      this.patches.push(v);
    },
  };
  const base = product();
  if (Array.isArray(options.skus)) base.skus = options.skus;
  const task = { goodsId: pid, apiDraft: { categoryId: 99 }, productSnapshot: base };
  return {
    api,
    ctx,
    run: () => api.readback(task, shop, ctx),
    checks: () => ctx.patches.find((v) => v.backendChecks)?.backendChecks || [],
    skuCheck: () =>
      (ctx.patches.find((v) => v.backendChecks)?.backendChecks || []).find(
        (c) => c.key === 'sku_detail',
      ),
  };
}

test('行数不一致时报告期望与实际行数', async () => {
  const extra = rows().concat([
    { spec_model_code: 'C', price: '30.00', stock_info: { stock_num: 1 }, spec_detail_ids: ['a'] },
  ]);
  const f = fixture({ model: model(extra) });
  await assert.rejects(f.run(), /行数 实际 3 ≠ 期望 2/);
  assert.equal(f.skuCheck().status, 'failed');
});

test('价格不一致时点名第几行、期望与实际金额', async () => {
  const wrong = rows();
  wrong[0].price = '12.31';
  const f = fixture({ model: model(wrong) });
  await assert.rejects(f.run(), /第 1 行价格不一致：期望 ¥12\.30，实际 ¥12\.31/);
});

test('库存不一致时点名第几行、期望与实际数量', async () => {
  const wrong = rows();
  wrong[1].stock_info.stock_num = 19;
  const f = fixture({ model: model(wrong) });
  await assert.rejects(f.run(), /第 2 行库存不一致：期望 20，实际 19/);
});

test('规格组合不一致时点名期望与实际组合', async () => {
  const wrong = rows();
  wrong[0].spec_detail_ids = ['b'];
  const f = fixture({ model: model(wrong) });
  await assert.rejects(f.run(), /规格组合不一致：期望 A，实际 B/);
});

test('读回缺 sku_detail 数组时给出明确原因', async () => {
  const m = model();
  delete m.sku_detail;
  const api = fixture({ model: m });
  // 字段完全没有时核对器会判 not_checked（无法确认），这里只断言不会误报成不一致。
  await api.run();
  assert.equal(api.skuCheck().status, 'not_checked');
});

test('SKU 行未回填时先等一次再判定，回填后通过并注明等待', async () => {
  const f = fixture({ detailSkuSeq: [[], rows()], schemaModel: {} });
  await f.run();
  const check = f.skuCheck();
  assert.equal(check.status, 'passed');
  assert.match(check.message, /等待 2\.5 秒后 SKU 行才回填/);
});

test('等待 5 秒仍未回填时判失败并注明未回填', async () => {
  const f = fixture({ detailSkuSeq: [[]] });
  await assert.rejects(f.run(), /行数 实际 0 ≠ 期望 2.*等待 5\.0 秒后 SKU 行仍未回填/);
});

test('没填商家编码时平台回填的内部编号不算不一致', async () => {
  // 复现现场：期望显示名 175/60R1581HSP31，平台 spec_model_code 回的是 2926973。
  const platformRows = rows().map((row) => ({ ...row, spec_model_code: '2926973' }));
  const f = fixture({ model: model(platformRows) });
  await f.run();
  assert.equal(f.skuCheck().status, 'passed');
  assert.doesNotMatch(f.skuCheck().message, /规格编码/);
});

test('填了商家编码且平台回填别的号时点名商家编码不一致', async () => {
  const withCode = [
    { spec: 'A', code: 'SKU-A-001', single: '12.30', group: '9.90', stock: '10' },
    { spec: 'B', code: 'SKU-B-001', single: '23.40', group: '19.90', stock: '20' },
  ];
  const platformRows = rows().map((row) => ({ ...row, spec_model_code: '2926973' }));
  const f = fixture({ model: model(platformRows), skus: withCode });
  await assert.rejects(f.run(), /规格编码（商家编码）不一致：期望 SKU-A-001，实际 2926973/);
});
