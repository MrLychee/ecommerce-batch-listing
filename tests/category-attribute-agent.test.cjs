const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  CategoryAttributeAgent,
  CategoryRecipeStore,
  applyCategoryRecipe,
  computeSchemaHash,
  isSensitiveComplianceField,
  sanitizeRecipePatch,
  schemaFieldsFromDouyin,
  schemaFieldsFromPdd,
  schemaFieldsFromTaobao,
} = require('../dist-electron/electron/category-attribute-agent');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'category-agent-test-'));
}

const DATA_CABLE_SCHEMA = [
  {
    id: '101',
    name: '接口类型',
    required: true,
    controlType: 'select',
    options: ['Type-C', 'Lightning', 'Micro USB'],
  },
  {
    id: '102',
    name: '线长',
    required: true,
    controlType: 'measure',
    units: ['米', '厘米'],
  },
  {
    id: '103',
    name: '外被材质',
    required: true,
    controlType: 'select',
    options: ['编织线', 'TPE', 'PVC', '液态硅胶'],
  },
  {
    id: '104',
    name: '是否支持快充',
    required: true,
    controlType: 'select',
    options: ['是', '否'],
  },
  {
    id: '105',
    name: '3C认证证书编号',
    required: true,
    controlType: 'text',
  },
  {
    id: '106',
    name: '品牌',
    required: true,
    controlType: 'select',
    options: ['绿联', '品胜', '无品牌'],
  },
];

function makeProduct(overrides = {}) {
  return {
    id: 'p1',
    code: 'CABLE-01',
    title: '66W超级快充数据线 Type-C 1.5米 加粗尼龙编织',
    category: '3C数码 > 手机配件 > 手机数据线',
    brand: '',
    material: '尼龙编织',
    audience: '',
    foldable: '',
    skus: [{ spec: '1.5m 白色', price: '19.9', stock: '100', options: [] }],
    attributes: [],
    ...overrides,
  };
}

test('computeSchemaHash 对同结构稳定，且在必填项或选项变动时变化', () => {
  const hashA = computeSchemaHash(DATA_CABLE_SCHEMA);
  const hashReordered = computeSchemaHash([...DATA_CABLE_SCHEMA].reverse());
  assert.equal(hashA, hashReordered);

  const modified = DATA_CABLE_SCHEMA.map((f) =>
    f.id === '103' ? { ...f, options: [...f.options, '铝合金'] } : f,
  );
  assert.notEqual(hashA, computeSchemaHash(modified));
});

test('isSensitiveComplianceField 与 sanitizeRecipePatch 拦截合规敏感字段进入 safeDefaults', () => {
  assert.equal(isSensitiveComplianceField('3C认证证书编号'), true);
  assert.equal(isSensitiveComplianceField('品牌'), true);
  assert.equal(isSensitiveComplianceField('食品生产许可证编号'), true);
  assert.equal(isSensitiveComplianceField('保质期'), true);
  assert.equal(isSensitiveComplianceField('是否支持快充'), false);

  const sanitized = sanitizeRecipePatch(
    {
      fieldAliases: { 材质: '外被材质', 不存在: '未知属性' },
      optionAliases: {
        外被材质: { 尼龙编织: '编织线', 非法映射: '不存在的选项' },
      },
      extractors: [
        {
          targetProp: '线长',
          source: 'title+spec',
          regex: '(\\d+(?:\\.\\d+)?)\\s*(?:米|m)',
          group: 1,
          template: '$1米',
        },
        {
          targetProp: '接口类型',
          source: 'title',
          regex: '[unclosed-regex',
        },
      ],
      safeDefaults: {
        是否支持快充: '是',
        '3C认证证书编号': '2024010907000001',
        品牌: '无品牌',
      },
      manualRequired: [],
    },
    DATA_CABLE_SCHEMA,
  );

  assert.deepEqual(sanitized.fieldAliases, { 材质: '外被材质' });
  assert.deepEqual(sanitized.optionAliases, { 外被材质: { 尼龙编织: '编织线' } });
  assert.equal(sanitized.extractors.length, 1);
  assert.equal(sanitized.extractors[0].targetProp, '线长');
  // 敏感字段必须被剥离出 safeDefaults 并转入 manualRequired
  assert.deepEqual(sanitized.safeDefaults, { 是否支持快充: '是' });
  assert.ok(sanitized.manualRequired.includes('3C认证证书编号'));
  assert.ok(sanitized.manualRequired.includes('品牌'));
});

test('applyCategoryRecipe 确定性执行别名映射、正则提取与安全默认值，且人工值优先', () => {
  const recipe = {
    version: 1,
    platform: 'douyin',
    categoryKey: '20045',
    categoryPath: '3C数码 > 手机配件 > 手机数据线',
    schemaHash: computeSchemaHash(DATA_CABLE_SCHEMA),
    verified: true,
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:00.000Z',
    fieldAliases: { 材质: '外被材质' },
    optionAliases: { 外被材质: { 尼龙编织: '编织线' } },
    extractors: [
      {
        targetProp: '接口类型',
        source: 'title+spec',
        regex: '(Type-C|Lightning|Micro USB)',
        group: 1,
      },
      {
        targetProp: '线长',
        source: 'title+spec',
        regex: '(\\d+(?:\\.\\d+)?)\\s*(?:米|m)',
        group: 1,
        template: '$1米',
      },
    ],
    safeDefaults: { 是否支持快充: '是' },
    manualRequired: ['3C认证证书编号', '品牌'],
  };

  const result = applyCategoryRecipe(makeProduct(), DATA_CABLE_SCHEMA, recipe);
  assert.equal(result.attributes['外被材质'], '编织线');
  assert.equal(result.attributes['接口类型'], 'Type-C');
  assert.equal(result.attributes['线长'], '1.5米');
  assert.equal(result.attributes['是否支持快充'], '是');
  assert.equal(result.attributes['3C认证证书编号'], undefined);
  assert.deepEqual(result.unmatchedOptions, []);
  assert.deepEqual(result.unresolvedRequired, []);
  assert.deepEqual(result.missingManualRequired.sort(), ['3C认证证书编号', '品牌'].sort());

  // 人工已填的值必须覆盖提取器与安全默认值
  const manualProduct = makeProduct({
    attributes: [
      { name: '线长', value: '2米' },
      { name: '是否支持快充', value: '否' },
    ],
  });
  const manualResult = applyCategoryRecipe(manualProduct, DATA_CABLE_SCHEMA, recipe);
  assert.equal(manualResult.attributes['线长'], '2米');
  assert.equal(manualResult.attributes['是否支持快充'], '否');
});

test('JIT 策略：新类目首次调用 Agent 一次并缓存，后续同类目 0 次 AI 调用', async () => {
  const dir = makeTempDir();
  try {
    let llmCalls = 0;
    const recipeStore = new CategoryRecipeStore(dir);
    const agent = new CategoryAttributeAgent(recipeStore, async () => ({
      enabled: true,
      model: 'mock-llm',
      complete: async () => {
        llmCalls++;
        return {
          message: {
            role: 'assistant',
            content: JSON.stringify({
              fieldAliases: { 材质: '外被材质' },
              optionAliases: { 外被材质: { 尼龙编织: '编织线' } },
              extractors: [
                {
                  targetProp: '接口类型',
                  source: 'title+spec',
                  regex: '(Type-C|Lightning|Micro USB)',
                  group: 1,
                },
                {
                  targetProp: '线长',
                  source: 'title+spec',
                  regex: '(\\d+(?:\\.\\d+)?)\\s*(?:米|m)',
                  group: 1,
                  template: '$1米',
                },
              ],
              safeDefaults: {
                是否支持快充: '是',
                '3C认证证书编号': 'FAKE-3C-SHOULD-BE-BLOCKED',
              },
              manualRequired: ['品牌'],
            }),
          },
          tokens: 320,
        };
      },
    }));

    // 1. 首次遇到新类目 -> 唤醒 Agent 1 次
    const first = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '3C数码 > 手机配件 > 手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct(),
    });
    assert.equal(llmCalls, 1);
    assert.equal(first.usedAgent, true);
    assert.equal(first.reason, 'new_category');
    assert.equal(first.attributes['外被材质'], '编织线');
    assert.equal(first.attributes['接口类型'], 'Type-C');
    assert.equal(first.attributes['线长'], '1.5米');
    assert.equal(first.attributes['3C认证证书编号'], undefined);

    // 2. 草稿成功后标记为已验证
    agent.markVerified('douyin', '20045');
    const saved = recipeStore.get('douyin', '20045');
    assert.equal(saved.verified, true);
    assert.ok(saved.verifiedAt);

    // 3. 第二个同类目商品 -> 命中缓存，0 次 AI 调用
    const second = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '3C数码 > 手机配件 > 手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct({
        id: 'p2',
        title: '苹果快充线 Lightning 2米 尼龙编织',
        material: '尼龙编织',
        skus: [{ spec: '2m 黑色', price: '29.9', stock: '50', options: [] }],
      }),
    });
    assert.equal(llmCalls, 1, '已适配类目不得再次调用模型');
    assert.equal(second.usedAgent, false);
    assert.equal(second.reason, 'recipe_hit');
    assert.equal(second.attributes['接口类型'], 'Lightning');
    assert.equal(second.attributes['线长'], '2米');
    assert.equal(second.attributes['外被材质'], '编织线');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('平台属性改版（schemaHash 变化）或新同义词出现时增量唤醒 Agent 并保留旧规则', async () => {
  const dir = makeTempDir();
  try {
    let llmCalls = 0;
    const replies = [
      // 第 1 次：初始学习
      {
        fieldAliases: { 材质: '外被材质' },
        optionAliases: { 外被材质: { 尼龙编织: '编织线' } },
        extractors: [
          { targetProp: '接口类型', source: 'title+spec', regex: '(Type-C|Lightning)', group: 1 },
          {
            targetProp: '线长',
            source: 'title+spec',
            regex: '(\\d+(?:\\.\\d+)?)米',
            group: 1,
            template: '$1米',
          },
        ],
        safeDefaults: { 是否支持快充: '是' },
        manualRequired: ['3C认证证书编号', '品牌'],
      },
      // 第 2 次：遇到新同义词“硅胶” -> 增量学习
      {
        optionAliases: { 外被材质: { 硅胶: '液态硅胶' } },
      },
      // 第 3 次：平台新增必填字段“输出功率” -> schema_changed
      {
        extractors: [{ targetProp: '输出功率', source: 'title+spec', regex: '(\\d+W)', group: 1 }],
      },
    ];

    const recipeStore = new CategoryRecipeStore(dir);
    const agent = new CategoryAttributeAgent(recipeStore, async () => ({
      enabled: true,
      model: 'mock-llm',
      complete: async () => {
        llmCalls++;
        const next = replies.shift();
        assert.ok(next, 'unexpected extra LLM call');
        return { message: { role: 'assistant', content: JSON.stringify(next) }, tokens: 100 };
      },
    }));

    await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct(),
    });
    assert.equal(llmCalls, 1);

    // 新同义词“硅胶”未命中 -> 增量调用一次，并保留原“尼龙编织”映射
    const synRes = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct({ material: '硅胶' }),
    });
    assert.equal(llmCalls, 2);
    assert.equal(synRes.reason, 'incremental_synonym');
    assert.equal(synRes.attributes['外被材质'], '液态硅胶');

    const afterSyn = recipeStore.get('douyin', '20045');
    assert.equal(afterSyn.optionAliases['外被材质']['尼龙编织'], '编织线');
    assert.equal(afterSyn.optionAliases['外被材质']['硅胶'], '液态硅胶');

    // 下一次再用“硅胶” -> 0 次 AI 调用
    const synHit = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct({ material: '硅胶' }),
    });
    assert.equal(llmCalls, 2);
    assert.equal(synHit.reason, 'recipe_hit');

    // 平台改版新增必填项“输出功率” -> schemaHash 变动触发重新适配
    const driftedSchema = [
      ...DATA_CABLE_SCHEMA,
      { id: '107', name: '输出功率', required: true, controlType: 'text' },
    ];
    const driftedRes = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '手机数据线',
      schemaFields: driftedSchema,
      product: makeProduct(),
    });
    assert.equal(llmCalls, 3);
    assert.equal(driftedRes.reason, 'schema_changed');
    assert.equal(driftedRes.attributes['输出功率'], '66W');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('未配置模型或关闭开关时平滑降级，不中断正常脚本', async () => {
  const dir = makeTempDir();
  try {
    const recipeStore = new CategoryRecipeStore(dir);
    const unconfiguredAgent = new CategoryAttributeAgent(recipeStore, async () => null);
    const res1 = await unconfiguredAgent.resolveForCategory({
      platform: 'pdd',
      categoryKey: '999',
      categoryPath: '家居 > 泡脚桶',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct(),
    });
    assert.equal(res1.usedAgent, false);
    assert.equal(res1.reason, 'unconfigured');

    const disabledAgent = new CategoryAttributeAgent(recipeStore, async () => ({
      enabled: false,
      model: 'mock-llm',
      complete: async () => {
        throw new Error('should not be called');
      },
    }));
    const res2 = await disabledAgent.resolveForCategory({
      platform: 'pdd',
      categoryKey: '999',
      categoryPath: '家居 > 泡脚桶',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct(),
    });
    assert.equal(res2.usedAgent, false);
    assert.equal(res2.reason, 'disabled');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('类目配方支持导出与导入（跨设备/社区共享）', () => {
  const dir1 = makeTempDir();
  const dir2 = makeTempDir();
  try {
    const store1 = new CategoryRecipeStore(dir1);
    const store2 = new CategoryRecipeStore(dir2);
    store1.save({
      version: 1,
      platform: 'taobao',
      categoryKey: '手机数据线',
      categoryPath: '3C数码 > 手机数据线',
      schemaHash: 'abc123',
      verified: true,
      createdAt: '2026-12-25T00:00:00.000Z',
      updatedAt: '2026-12-25T00:00:00.000Z',
      fieldAliases: { 材质: '线材材质' },
      optionAliases: {},
      extractors: [],
      safeDefaults: {},
      manualRequired: ['品牌'],
    });
    const exported = store1.exportJson('taobao', '手机数据线');
    const imported = store2.importJson(exported);
    assert.equal(imported.platform, 'taobao');
    assert.equal(imported.categoryKey, '手机数据线');
    assert.equal(store2.list().length, 1);
    assert.equal(store2.get('taobao', '手机数据线').fieldAliases['材质'], '线材材质');
  } finally {
    fs.rmSync(dir1, { recursive: true, force: true });
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test('三平台 Schema 提取器能正确转换为统一 CategoryFieldSpec', () => {
  const dyFields = schemaFieldsFromDouyin({
    model: {
      category_properties: {
        items: [
          {
            id: '1493',
            label: '轮辋直径',
            required: true,
            additions: {
              ui_type: 'measure',
              measure_templates: [{ value_modules: [{ unit_options: [{ label: '英寸' }] }] }],
            },
          },
          {
            id: '1494',
            label: '防爆胎',
            required: false,
            options: [
              { value_id: '1', value_name: '是' },
              { value_id: '2', value_name: '否' },
            ],
            additions: { ui_type: 'select' },
          },
        ],
      },
    },
  });
  assert.equal(dyFields.length, 2);
  assert.equal(dyFields[0].controlType, 'measure');
  assert.deepEqual(dyFields[0].units, ['英寸']);
  assert.deepEqual(dyFields[1].options, ['是', '否']);

  const pddFields = schemaFieldsFromPdd({
    modules: [
      {
        id: 1,
        propertys: [
          {
            id: 201,
            name_alias: '材质',
            required: true,
            control_type: 1,
            values: [
              { vid: 10, value: 'PP塑料' },
              { vid: 11, value: '实木' },
            ],
          },
          {
            id: 202,
            name: '型号',
            required: false,
            control_type: 0,
          },
        ],
      },
    ],
  });
  assert.equal(pddFields.length, 2);
  assert.equal(pddFields[0].name, '材质');
  assert.deepEqual(pddFields[0].options, ['PP塑料', '实木']);
  assert.equal(pddFields[1].controlType, 'text');

  const tbFields = schemaFieldsFromTaobao([
    { id: 'p-1', label: '* 材质', value: '' },
    { id: 'p-2', label: '风格', value: '现代简约' },
  ]);
  assert.equal(tbFields.length, 2);
  assert.equal(tbFields[0].name, '材质');
  assert.equal(tbFields[0].required, true);
  assert.equal(tbFields[1].name, '风格');
  assert.equal(tbFields[1].required, false);
});

test('拼多多接入验证：新类目别名映射与选项归一化后可通过 apiProperties 严格校验', async () => {
  const {
    apiProperties,
    applyAdaptedPddProduct,
  } = require('../dist-electron/electron/platforms/pdd-api-draft');

  const pddTemplate = {
    id: 5001,
    modules: [
      {
        id: 10,
        propertys: [
          {
            id: 301,
            pid: 301,
            ref_pid: 301,
            name_alias: '面料材质',
            required: true,
            control_type: 1,
            values: {
              content: [
                { vid: 1001, value: '牛津布' },
                { vid: 1002, value: '帆布' },
              ],
            },
          },
          {
            id: 302,
            pid: 302,
            ref_pid: 302,
            name_alias: '容量',
            required: true,
            control_type: 0,
            value_unit: 'L',
          },
        ],
      },
    ],
  };

  const product = makeProduct({
    title: '便携加厚折叠泡脚桶 20L  waterproof',
    material: '防水布',
    attributes: [],
  });

  // 未经适配前：直接调 apiProperties 会因“材质”不在模板里而失败
  assert.throws(() => apiProperties(product, pddTemplate), /当前API流程暂不能映射此类目属性：材质/);

  const dir = makeTempDir();
  try {
    const store = new CategoryRecipeStore(dir);
    const agent = new CategoryAttributeAgent(store, async () => ({
      enabled: true,
      model: 'mock-llm',
      complete: async () => ({
        message: {
          role: 'assistant',
          content: JSON.stringify({
            fieldAliases: { 材质: '面料材质' },
            optionAliases: { 面料材质: { 防水布: '牛津布' } },
            extractors: [{ targetProp: '容量', source: 'title', regex: '(\\d+)L', group: 1 }],
            safeDefaults: {},
            manualRequired: [],
          }),
        },
      }),
    }));

    const adapted = await agent.resolveForCategory({
      platform: 'pdd',
      categoryKey: '5001',
      categoryPath: '家居 > 泡脚桶',
      schemaFields: schemaFieldsFromPdd(pddTemplate),
      product,
    });
    assert.equal(adapted.usedAgent, true);

    const adaptedProduct = applyAdaptedPddProduct(
      product,
      pddTemplate,
      adapted.attributes,
      adapted.recipe,
    );
    const rows = apiProperties(adaptedProduct, pddTemplate);
    assert.equal(rows.length, 2);
    assert.equal(rows.find((r) => r.template_pid === 301).vid, 1001);
    assert.equal(rows.find((r) => r.template_pid === 302).value, '20');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('并发安全：3 家店铺同时遇到同一个新类目只调用一次模型，其余复用缓存', async () => {
  const dir = makeTempDir();
  try {
    let llmCalls = 0;
    const store = new CategoryRecipeStore(dir);
    const agent = new CategoryAttributeAgent(store, async () => ({
      enabled: true,
      model: 'mock-llm',
      complete: async () => {
        llmCalls++;
        await new Promise((r) => setTimeout(r, 30));
        return {
          message: {
            role: 'assistant',
            content: JSON.stringify({
              fieldAliases: { 材质: '外被材质' },
              optionAliases: { 外被材质: { 尼龙编织: '编织线' } },
              extractors: [
                {
                  targetProp: '接口类型',
                  source: 'title+spec',
                  regex: '(Type-C|Lightning)',
                  group: 1,
                },
                {
                  targetProp: '线长',
                  source: 'title+spec',
                  regex: '(\\d+(?:\\.\\d+)?)米',
                  group: 1,
                  template: '$1米',
                },
              ],
              safeDefaults: { 是否支持快充: '是' },
              manualRequired: ['3C认证证书编号', '品牌'],
            }),
          },
        };
      },
    }));

    const results = await Promise.all([
      agent.resolveForCategory({
        platform: 'douyin',
        categoryKey: '20045',
        categoryPath: '手机数据线',
        schemaFields: DATA_CABLE_SCHEMA,
        product: makeProduct({ id: 'shop-1' }),
      }),
      agent.resolveForCategory({
        platform: 'douyin',
        categoryKey: '20045',
        categoryPath: '手机数据线',
        schemaFields: DATA_CABLE_SCHEMA,
        product: makeProduct({ id: 'shop-2' }),
      }),
      agent.resolveForCategory({
        platform: 'douyin',
        categoryKey: '20045',
        categoryPath: '手机数据线',
        schemaFields: DATA_CABLE_SCHEMA,
        product: makeProduct({ id: 'shop-3' }),
      }),
    ]);

    assert.equal(llmCalls, 1, '同新类目并发不得重复调用模型');
    assert.equal(results.filter((r) => r.usedAgent).length, 1);
    assert.equal(results.filter((r) => r.reason === 'recipe_hit').length, 2);
    for (const r of results) {
      assert.equal(r.attributes['外被材质'], '编织线');
      assert.equal(r.attributes['接口类型'], 'Type-C');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('安全校验：拒绝非法平台路径穿越、超限导入文件与模型密钥回显', async () => {
  const dir = makeTempDir();
  try {
    const store = new CategoryRecipeStore(dir);
    assert.throws(() => store.get('../etc', 'passwd'), /平台/);
    assert.throws(() => store.remove('..\\windows', 'x'), /平台/);
    assert.throws(() => store.importJson(' '.repeat(600 * 1024)), /过大/);

    // 模型回答包含额外花括号说明仍可正确解析，且超长文本默认值被拦截
    const agent = new CategoryAttributeAgent(store, async () => ({
      enabled: true,
      model: 'mock-llm',
      apiKey: 'sk-super-secret-token-9999',
      complete: async () => ({
        message: {
          role: 'assistant',
          content:
            '说明：{按类目规则整理如下}\n' +
            JSON.stringify({
              fieldAliases: { 材质: '外被材质' },
              optionAliases: { 外被材质: { 尼龙编织: '编织线' } },
              safeDefaults: { 是否支持快充: '是' },
            }),
        },
      }),
    }));
    const ok = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '30001',
      categoryPath: '数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct(),
    });
    assert.equal(ok.usedAgent, true);
    assert.equal(ok.attributes['外被材质'], '编织线');

    // 模型回显 API Key 时必须拦截且不落盘
    const echoAgent = new CategoryAttributeAgent(store, async () => ({
      enabled: true,
      model: 'mock-llm',
      apiKey: 'sk-super-secret-token-9999',
      complete: async () => ({
        message: {
          role: 'assistant',
          content: JSON.stringify({
            safeDefaults: { 线长: 'sk-super-secret-token-9999' },
          }),
        },
      }),
    }));
    const blocked = await echoAgent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '30002',
      categoryPath: '数据线2',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct(),
    });
    assert.equal(blocked.usedAgent, false);
    assert.equal(blocked.reason, 'agent_failed');
    assert.equal(store.get('douyin', '30002'), undefined);

    // 超长文本默认值应被清洗掉
    const longSanitized = sanitizeRecipePatch({ safeDefaults: { 线长: 'x'.repeat(120) } }, [
      { id: '1', name: '线长', required: false, controlType: 'text' },
    ]);
    assert.deepEqual(longSanitized.safeDefaults, {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('拼多多嵌套子属性提取、抖店过滤合并与淘宝空类目键隔离', () => {
  // 1. PDD 嵌套子属性
  const nestedPddTemplate = {
    modules: [
      {
        id: 1,
        propertys: [
          {
            id: 100,
            ref_pid: 100,
            name_alias: '使用对象',
            required: true,
            control_type: 1,
            values: { content: [{ vid: 1, value: '专用' }] },
            children: [
              {
                id: 101,
                ref_pid: 101,
                name_alias: '适用汽车品牌',
                required: true,
                control_type: 1,
                values: { content: [{ vid: 2, value: '现代' }] },
              },
            ],
          },
        ],
      },
    ],
  };
  const pddFields = schemaFieldsFromPdd(nestedPddTemplate);
  assert.ok(pddFields.some((f) => f.name === '适用汽车品牌'));

  // 2. 抖店过滤合并：不把拼多多固定字段“材质/适用人群/是否可折叠”混进不含它们的抖店类目
  const {
    mergeAdaptedDouyinAttributes,
  } = require('../dist-electron/electron/platforms/douyin-api-draft');
  const merged = mergeAdaptedDouyinAttributes(
    { 胎宽: '205' },
    { 品牌: '米其林' },
    { 材质: '尼龙编织', 适用人群: '通用', 外被材质: '编织线' },
    [{ id: '103', name: '外被材质', required: true, controlType: 'select' }],
  );
  assert.equal(merged['外被材质'], '编织线');
  assert.equal(merged['胎宽'], '205');
  assert.equal(merged['品牌'], '米其林');
  assert.equal(merged['材质'], undefined);
  assert.equal(merged['适用人群'], undefined);

  // 3. 淘宝未填类目路径时使用结构指纹区分，绝不共用 unknown
  const {
    resolveTaobaoCategoryKey,
  } = require('../dist-electron/electron/platforms/taobao-publish');
  const keyA = resolveTaobaoCategoryKey('', 'hashA');
  const keyB = resolveTaobaoCategoryKey('', 'hashB');
  assert.notEqual(keyA, 'unknown');
  assert.notEqual(keyA, keyB);
  assert.equal(resolveTaobaoCategoryKey('家居 > 泡脚桶', 'hashA'), '泡脚桶');
});
