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
  isProductSpecificAttribute,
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
    name: '是否定制',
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
  {
    id: '107',
    name: '是否支持快充',
    required: false,
    controlType: 'select',
    options: ['是', '否'],
  },
  {
    id: '108',
    name: '颜色',
    required: false,
    controlType: 'select',
    options: ['黑色', '白色', '红色'],
  },
  {
    id: '109',
    name: '销售渠道',
    required: false,
    controlType: 'select',
    options: ['纯电商'],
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

test('safeDefaults 严格拦截合规敏感字段、单品普通属性及肯定性功能宣称，仅保留保守默认值或唯一固定项', () => {
  assert.equal(isSensitiveComplianceField('3C认证证书编号'), true);
  assert.equal(isSensitiveComplianceField('品牌'), true);
  assert.equal(isSensitiveComplianceField('食品生产许可证编号'), true);
  assert.equal(isSensitiveComplianceField('保质期'), true);
  assert.equal(isProductSpecificAttribute('颜色'), true);
  assert.equal(isProductSpecificAttribute('外被材质'), true);
  assert.equal(isProductSpecificAttribute('接口类型'), true);
  assert.equal(isProductSpecificAttribute('是否定制'), false);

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
        是否定制: '否', // 保守否定项 -> 允许
        销售渠道: '纯电商', // 类目唯一可选项 -> 允许
        是否支持快充: '是', // 肯定性功能宣称 -> 必须拦截！
        颜色: '黑色', // 单品普通属性 -> 必须拦截！
        外被材质: '编织线', // 单品普通属性 -> 必须拦截！
        接口类型: 'Type-C', // 单品普通属性 -> 必须拦截！
        '3C认证证书编号': '2024010907000001', // 合规敏感 -> 必须拦截并进入 manualRequired
        品牌: '无品牌', // 合规敏感 -> 必须拦截并进入 manualRequired
      },
      manualRequired: [],
    },
    DATA_CABLE_SCHEMA,
  );

  assert.deepEqual(sanitized.fieldAliases, { 材质: '外被材质' });
  assert.deepEqual(sanitized.optionAliases, { 外被材质: { 尼龙编织: '编织线' } });
  assert.equal(sanitized.extractors.length, 1);
  assert.equal(sanitized.extractors[0].targetProp, '线长');
  assert.deepEqual(sanitized.safeDefaults, {
    是否定制: '否',
    销售渠道: '纯电商',
  });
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
    status: 'active',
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
    safeDefaults: { 是否定制: '否' },
    manualRequired: ['3C认证证书编号', '品牌'],
  };

  const result = applyCategoryRecipe(makeProduct(), DATA_CABLE_SCHEMA, recipe);
  assert.equal(result.attributes['外被材质'], '编织线');
  assert.equal(result.attributes['接口类型'], 'Type-C');
  assert.equal(result.attributes['线长'], '1.5米');
  assert.equal(result.attributes['是否定制'], '否');
  assert.equal(result.attributes['3C认证证书编号'], undefined);
  assert.deepEqual(result.unmatchedOptions, []);
  assert.deepEqual(result.unresolvedRequired, []);
  assert.deepEqual(result.missingManualRequired.sort(), ['3C认证证书编号', '品牌'].sort());

  // 人工已填的值必须覆盖提取器与安全默认值
  const manualProduct = makeProduct({
    attributes: [
      { name: '线长', value: '2米' },
      { name: '是否定制', value: '是' },
    ],
  });
  const manualResult = applyCategoryRecipe(manualProduct, DATA_CABLE_SCHEMA, recipe);
  assert.equal(manualResult.attributes['线长'], '2米');
  assert.equal(manualResult.attributes['是否定制'], '是');
});

test('三态生命周期：候选规则不复用 -> 草稿通过变验证通过 -> 正式启用后才 0 AI 复用', async () => {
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
              safeDefaults: { 是否定制: '否', 颜色: '黑色' },
              manualRequired: ['品牌'],
            }),
          },
          tokens: 320,
        };
      },
    }));

    // 1. 首次遇到新类目 -> 生成 candidate（候选规则），绝不直接正式启用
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
    assert.equal(first.recipe.status, 'candidate');
    assert.equal(first.attributes['颜色'], undefined, '单品普通属性不得成为默认值');
    assert.equal(recipeStore.get('douyin', '20045').status, 'candidate');

    // 未验证的候选规则严禁直接强制设为正式启用
    assert.throws(() => recipeStore.setStatus('douyin', '20045', 'active'), /未通过草稿验证/);

    // 2. 草稿尚未验证通过时，第二个商品绝不把 candidate 当作已验证缓存直接复用
    const beforeVerify = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '3C数码 > 手机配件 > 手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct({ id: 'p-unverified' }),
    });
    assert.notEqual(beforeVerify.reason, 'recipe_hit');
    assert.equal(llmCalls, 2);

    // 3. 首单草稿验证通过 -> 升级为 verified（验证通过），默认仍待人工正式启用
    agent.markVerified('douyin', '20045', first.recipe);
    const verified = recipeStore.get('douyin', '20045');
    assert.equal(verified.status, 'verified');
    assert.equal(verified.verified, true);
    assert.ok(verified.verifiedAt);

    // 验证通过但未正式启用：不静默全局复用，也不重复浪费模型调用
    const awaiting = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '3C数码 > 手机配件 > 手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct({ id: 'p-await' }),
    });
    assert.equal(awaiting.usedAgent, false);
    assert.equal(awaiting.reason, 'awaiting_activation');
    assert.equal(llmCalls, 2);

    // 4. 运营一键「正式启用」 -> status 变为 active
    const activated = recipeStore.setStatus('douyin', '20045', 'active');
    assert.equal(activated.status, 'active');
    assert.ok(activated.activatedAt);

    // 5. 正式启用后，后续商品直接 0 AI 复用
    const reused = await agent.resolveForCategory({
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
    assert.equal(llmCalls, 2, '正式启用后不得再次调用模型');
    assert.equal(reused.usedAgent, false);
    assert.equal(reused.reason, 'recipe_hit');
    assert.equal(reused.attributes['接口类型'], 'Lightning');
    assert.equal(reused.attributes['线长'], '2米');
    assert.equal(reused.attributes['外被材质'], '编织线');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('已正式启用规则的增量更新：草稿失败时不污染线上 active 规则，验证通过后才合入', async () => {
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
        safeDefaults: { 是否定制: '否' },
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
      autoActivateVerified: true,
      complete: async () => {
        llmCalls++;
        const next = replies.shift();
        assert.ok(next, 'unexpected extra LLM call');
        return { message: { role: 'assistant', content: JSON.stringify(next) }, tokens: 100 };
      },
    }));

    // 初始生成 + 验证（因 autoActivateVerified=true，验证后自动升为 active）
    const init = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct(),
    });
    agent.markVerified('douyin', '20045', init.recipe, { autoActivate: true });
    assert.equal(recipeStore.get('douyin', '20045').status, 'active');

    // 新同义词“硅胶”未命中 -> 增量学习产出候选，但未调用 markVerified 前不污染磁盘上 active 规则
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
    assert.equal(
      recipeStore.get('douyin', '20045').optionAliases['外被材质']['硅胶'],
      undefined,
      '增量候选验证前不得污染已正式启用的规则',
    );

    // 草稿验证通过后才合入 active 规则并保留旧映射
    agent.markVerified('douyin', '20045', synRes.recipe);
    const afterSyn = recipeStore.get('douyin', '20045');
    assert.equal(afterSyn.status, 'active');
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
      { id: '110', name: '输出功率', required: true, controlType: 'text' },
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

test('类目配方导入默认落为 verified 待人工启用，避免直接生效未知外部规则', () => {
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
      status: 'active',
      verified: true,
      createdAt: '2026-12-25T00:00:00.000Z',
      updatedAt: '2026-12-25T00:00:00.000Z',
      fieldAliases: { 材质: '线材材质' },
      optionAliases: {},
      extractors: [],
      safeDefaults: { 颜色: '黑色', 是否定制: '否' },
      manualRequired: ['品牌'],
    });
    const exported = store1.exportJson('taobao', '手机数据线');
    const imported = store2.importJson(exported);
    assert.equal(imported.platform, 'taobao');
    assert.equal(imported.status, 'verified', '外部导入规则默认待人工正式启用');
    assert.equal(imported.safeDefaults['颜色'], undefined, '导入时也需拦截单品普通属性');
    assert.equal(imported.safeDefaults['是否定制'], '否');
  } finally {
    fs.rmSync(dir1, { recursive: true, force: true });
  }
});

test('三平台 Schema 提取器与淘宝下拉可选项完整探测', async () => {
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

  // 淘宝：通过 probeTaobaoFieldOptions 展开下拉框读取全部合法选项
  const { probeTaobaoFieldOptions } = require('../dist-electron/electron/platforms/taobao-publish');
  const rawTbFields = [
    { id: 'p-1', label: '* 面料材质', value: '', hasSelect: true },
    { id: 'p-2', label: '型号', value: '', hasSelect: false },
  ];
  let opened = 0;
  let closed = 0;
  const enriched = await probeTaobaoFieldOptions(rawTbFields, {
    openAndReadOptions: async (fieldId) => {
      opened++;
      assert.equal(fieldId, 'p-1');
      return ['牛津布', '帆布', 'PP塑料'];
    },
    closeOverlays: async () => {
      closed++;
    },
  });
  assert.equal(opened, 1, '只对下拉框字段触发选项读取');
  assert.equal(closed, 1);
  const tbSpecs = schemaFieldsFromTaobao(enriched);
  assert.equal(tbSpecs[0].controlType, 'select');
  assert.deepEqual(tbSpecs[0].options, ['牛津布', '帆布', 'PP塑料']);
  assert.equal(tbSpecs[1].controlType, 'text');

  // 淘宝结构指纹稳定性：正式启用后第二件商品跳过下拉展开，仍能 0 AI 命中缓存；字段变动时才重新探测
  const dir = makeTempDir();
  try {
    let llmCalls = 0;
    const store = new CategoryRecipeStore(dir);
    const agent = new CategoryAttributeAgent(store, async () => ({
      enabled: true,
      model: 'mock-llm',
      complete: async () => {
        llmCalls++;
        return {
          message: {
            role: 'assistant',
            content: JSON.stringify({
              fieldAliases: { 材质: '面料材质' },
              optionAliases: { 面料材质: { 防水布: '牛津布' } },
            }),
          },
        };
      },
    }));
    const baseSpecs = schemaFieldsFromTaobao(rawTbFields);
    const baseHash = computeSchemaHash(baseSpecs);
    assert.equal(agent.needsOptionProbe('taobao', '泡脚桶', baseSpecs, baseHash), true);

    const first = await agent.resolveForCategory({
      platform: 'taobao',
      categoryKey: '泡脚桶',
      categoryPath: '家居 > 泡脚桶',
      schemaFields: tbSpecs,
      schemaHashOverride: baseHash,
      product: makeProduct({ material: '防水布' }),
    });
    assert.equal(llmCalls, 1);
    assert.equal(first.attributes['面料材质'], '牛津布');
    agent.markVerified('taobao', '泡脚桶', first.recipe);
    store.setStatus('taobao', '泡脚桶', 'active');

    // 第二件商品：无需展开下拉框，直接 0 AI 命中缓存
    assert.equal(agent.needsOptionProbe('taobao', '泡脚桶', baseSpecs, baseHash), false);
    const second = await agent.resolveForCategory({
      platform: 'taobao',
      categoryKey: '泡脚桶',
      categoryPath: '家居 > 泡脚桶',
      schemaFields: baseSpecs,
      schemaHashOverride: baseHash,
      product: makeProduct({ material: '防水布' }),
    });
    assert.equal(llmCalls, 1);
    assert.equal(second.reason, 'recipe_hit');
    assert.equal(second.attributes['面料材质'], '牛津布');

    // 页面新增必填字段后：baseHash 变化 -> needsOptionProbe 重新返回 true
    const driftedSpecs = schemaFieldsFromTaobao([
      ...rawTbFields,
      { id: 'p-3', label: '* 风格', value: '', hasSelect: true },
    ]);
    assert.equal(
      agent.needsOptionProbe('taobao', '泡脚桶', driftedSpecs, computeSchemaHash(driftedSpecs)),
      true,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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
    title: '便携加厚折叠泡脚桶 20L waterproof',
    material: '防水布',
    attributes: [],
  });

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

test('并发安全：3 家店铺同时命中已正式启用或新类目串行排队不冲突', async () => {
  const dir = makeTempDir();
  try {
    let llmCalls = 0;
    const store = new CategoryRecipeStore(dir);
    const agent = new CategoryAttributeAgent(store, async () => ({
      enabled: true,
      model: 'mock-llm',
      complete: async () => {
        llmCalls++;
        await new Promise((r) => setTimeout(r, 20));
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
              safeDefaults: { 是否定制: '否' },
              manualRequired: ['3C认证证书编号', '品牌'],
            }),
          },
        };
      },
    }));

    // 预置为已正式启用：3 家店并发命中，0 次模型调用
    const first = await agent.resolveForCategory({
      platform: 'douyin',
      categoryKey: '20045',
      categoryPath: '手机数据线',
      schemaFields: DATA_CABLE_SCHEMA,
      product: makeProduct({ id: 'seed' }),
    });
    agent.markVerified('douyin', '20045', first.recipe);
    store.setStatus('douyin', '20045', 'active');
    assert.equal(llmCalls, 1);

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

    assert.equal(llmCalls, 1);
    assert.equal(results.filter((r) => r.reason === 'recipe_hit').length, 3);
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

    // 模型回答包含额外花括号说明仍可正确解析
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
              safeDefaults: { 是否定制: '否' },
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
            safeDefaults: { 是否定制: 'sk-super-secret-token-9999' },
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
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('拼多多嵌套子属性提取、抖店过滤合并与淘宝空类目键隔离', () => {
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

  const {
    resolveTaobaoCategoryKey,
  } = require('../dist-electron/electron/platforms/taobao-publish');
  const keyA = resolveTaobaoCategoryKey('', 'hashA');
  const keyB = resolveTaobaoCategoryKey('', 'hashB');
  assert.notEqual(keyA, 'unknown');
  assert.notEqual(keyA, keyB);
  assert.equal(resolveTaobaoCategoryKey('家居 > 泡脚桶', 'hashA'), '泡脚桶');
});
