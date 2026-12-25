const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseDistilledStyleReply,
  distillStyleFromImage,
  parseDistilledSuiteReply,
  distillProductSuiteFromImages,
  buildDualReferencePrompt,
} = require('../dist-electron/electron/ai-image-style-distill');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('parseDistilledStyleReply 支持提取 JSON 代码块并自动补齐缺失占位符', () => {
  const parsed = parseDistilledStyleReply(
    '```json\n{"name":"奶油洞石棚拍","tag":"保真首图","desc":"暖调奶油光影与洞石台面","prompt":"极简奶油洞石台面，自然柔光，4K商业摄影"}\n```',
  );
  assert.equal(parsed.name, '奶油洞石棚拍');
  assert.equal(parsed.tag, '保真首图');
  assert.ok(parsed.prompt.includes('{{product}}'));
  assert.ok(parsed.prompt.includes('{{sellingPoints}}'));
});

test('buildDualReferencePrompt 在携带风格参考图时注入双图分工约束', () => {
  const out = buildDualReferencePrompt('极简商业主图', 2, true);
  assert.match(out, /前 2 张参考图是「目标商品实拍图」/);
  assert.match(out, /最后 1 张参考图是「风格与构图参考图」/);
  assert.ok(out.endsWith('极简商业主图'));
  assert.equal(buildDualReferencePrompt('普通生图', 1, false), '普通生图');
});

test('distillStyleFromImage 支持 Gemini 与 OpenAI 多模态视觉后端', async () => {
  const geminiRes = await distillStyleFromImage(
    {
      backend: {
        kind: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-2.5-flash-image-preview',
        apiKey: 'AIza-test',
      },
      imageBytes: TINY_PNG,
      mimeType: 'image/png',
    },
    {
      fetch: async (url, init) => {
        assert.match(url, /:generateContent$/);
        const body = JSON.parse(init.body);
        assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'image/png');
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          name: '薄荷柔光轻奢风',
                          tag: '保真首图',
                          desc: '冷清柔光配植物点缀',
                          prompt:
                            '100%保留上传原图「{{product}}」外观，冷调柔光背景，凸显「{{sellingPoints}}」',
                        }),
                      },
                    ],
                  },
                },
              ],
            };
          },
        };
      },
    },
  );
  assert.equal(geminiRes.name, '薄荷柔光轻奢风');

  const openaiRes = await distillStyleFromImage(
    {
      backend: {
        kind: 'openai_chat',
        baseUrl: 'https://api.example.com/v1',
        model: 'gpt-4o-mini',
        apiKey: 'sk-test',
      },
      imageBytes: TINY_PNG,
      mimeType: 'image/jpeg',
    },
    {
      fetch: async (url, init) => {
        assert.equal(url, 'https://api.example.com/v1/chat/completions');
        const body = JSON.parse(init.body);
        assert.equal(body.messages[1].content[1].type, 'image_url');
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      name: '科技暗调轮廓光',
                      tag: '3C主图',
                      desc: '深色质感台面与冷暖轮廓光',
                      prompt:
                        '100%保留上传原图「{{product}}」，深色台面轮廓光，突出「{{sellingPoints}}」',
                    }),
                  },
                },
              ],
            };
          },
        };
      },
    },
  );
  assert.equal(openaiRes.name, '科技暗调轮廓光');
});

test('parseDistilledSuiteReply 与 distillProductSuiteFromImages 支持多图整套蒸馏主图+详情分镜', async () => {
  const parsed = parseDistilledSuiteReply(
    JSON.stringify({
      name: '男装极简爆款套图',
      desc: '首图棚拍 + 场景轮播 + 详情工艺拆解',
      visualTone: '暖灰自然光',
      slots: [
        { group: 'main', role: '首图·棚拍', aspectRatio: '1:1', prompt: '极简暖灰棚拍首图' },
        { group: 'detail', role: '详情·面料微距', prompt: '微距展现面料走线细节' },
      ],
    }),
  );
  assert.equal(parsed.slots.length, 2);
  assert.equal(parsed.slots[1].aspectRatio, '3:4');
  assert.ok(parsed.slots[0].prompt.includes('{{product}}'));
  assert.ok(parsed.slots[1].prompt.includes('{{sellingPoints}}'));

  const res = await distillProductSuiteFromImages(
    {
      backend: {
        kind: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-2.5-flash-image-preview',
        apiKey: 'AIza-suite',
      },
      images: [
        { label: '首图(主图1)', bytes: TINY_PNG, mimeType: 'image/png' },
        { label: '轮播图(主图2)', bytes: TINY_PNG, mimeType: 'image/png' },
        { label: '详情图(首屏)', bytes: TINY_PNG, mimeType: 'image/png' },
      ],
      productHint: '男装夹克',
    },
    {
      fetch: async (_url, init) => {
        const body = JSON.parse(init.body);
        // 1 段文本提示 + 3 张图
        assert.equal(body.contents[0].parts.length, 4);
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          name: '男装极简爆款套图',
                          desc: '首图棚拍与细节微距节奏',
                          visualTone: '暖灰自然光',
                          slots: [
                            {
                              group: 'main',
                              role: '首图 · 吸睛棚拍',
                              aspectRatio: '1:1',
                              prompt: '100%保留{{product}}，凸显{{sellingPoints}}',
                            },
                            {
                              group: 'detail',
                              role: '详情 · 工艺特写',
                              aspectRatio: '3:4',
                              prompt: '100%保留{{product}}，展示{{sellingPoints}}',
                            },
                          ],
                        }),
                      },
                    ],
                  },
                },
              ],
            };
          },
        };
      },
    },
  );
  assert.equal(res.name, '男装极简爆款套图');
  assert.equal(res.slots.length, 2);
});
