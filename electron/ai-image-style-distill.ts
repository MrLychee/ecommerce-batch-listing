import type { ProviderDeps } from './ai-image-providers';

export type DistilledStyleResult = {
  name: string;
  tag: string;
  desc: string;
  prompt: string;
};

export type DistillVisionBackend =
  | {
      kind: 'gemini';
      baseUrl: string;
      model: string;
      apiKey: string;
    }
  | {
      kind: 'openai_chat';
      baseUrl: string;
      model: string;
      apiKey: string;
    };

export const STYLE_DISTILL_SYSTEM_PROMPT = `你是资深商业电商视觉总监。请分析用户上传的参考爆款图，执行「去主体、留风格」的视觉基因蒸馏。

核心要求：
1. 彻底剥离原图里的具体商品、品牌名、Logo 和促销文字，不要在输出的提示词中保留原商品名称或竞品商标；
2. 精准提取 5 个可迁移视觉基因：机位构图、布光影调、背景与道具材质、色彩体系、画面留白与安全区；
3. 生成一段可直接复用的中文电商生图提示词 prompt，必须包含占位符 {{product}}（代表待替换商品）和 {{sellingPoints}}（代表卖点），并在开头写明「100%完整保留上传原图「{{product}}」的全部原始外观细节、颜色材质与原有标签文字，仅复刻本风格的构图、光影、背景与氛围」。

请严格只输出一个 JSON 对象，不要附加任何解释或 Markdown 之外的废话：
{
  "name": "8字以内的简洁风格名（如：奶油洞石轻奢棚拍）",
  "tag": "4-6字适用标签（如：保真首图 / 场景主图 / 卖点详情）",
  "desc": "一句话说明这套风格的视觉特点与适用商品（35字以内）",
  "prompt": "完整的中文可复用生图提示词（120-260字，含 {{product}} 与 {{sellingPoints}}）"
}`;

/** 从模型回复文本中提取并标准化蒸馏后的风格 JSON；自动兜底占位符与原图保真约束。 */
export function parseDistilledStyleReply(rawText: string): DistilledStyleResult {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) throw new Error('视觉模型未返回风格分析内容');

  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : cleaned).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('风格蒸馏返回格式不正确，请重试或更换支持视觉的模型');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new Error('风格蒸馏 JSON 解析失败，请重试');
  }

  const name = String(parsed.name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32);
  const tag = String(parsed.tag || '蒸馏风格')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 14);
  const desc = String(parsed.desc || '由参考爆款图自动蒸馏的可复用商业风格')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  let prompt = String(parsed.prompt || '').trim();
  if (!prompt) throw new Error('模型未生成有效的风格提示词');

  if (!/\{\{\s*product\s*\}\}/i.test(prompt)) {
    prompt = `100%完整保留上传原图「{{product}}」的全部原始外观细节、颜色材质与原有标签文字；${prompt}`;
  }
  if (!/\{\{\s*sellingPoints\s*\}\}/i.test(prompt)) {
    prompt = `${prompt}，整体氛围紧密凸显「{{sellingPoints}}」。`;
  }

  return {
    name: name || '蒸馏商业风格',
    tag: tag || '蒸馏风格',
    desc,
    prompt,
  };
}

/** 调用视觉模型对参考图片做「去主体、留风格」蒸馏。 */
export async function distillStyleFromImage(
  input: {
    backend: DistillVisionBackend;
    imageBytes: Buffer;
    mimeType: 'image/png' | 'image/jpeg';
    hintName?: string;
    signal?: AbortSignal;
  },
  deps: Pick<ProviderDeps, 'fetch' | 'timeoutMs'> = {},
): Promise<DistilledStyleResult> {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const timeout = AbortSignal.timeout(deps.timeoutMs ?? 45_000);
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
  const b64 = input.imageBytes.toString('base64');
  const userText = input.hintName?.trim()
    ? `请蒸馏这张参考图的电商拍摄风格，可参考命名倾向「${input.hintName.trim()}」。`
    : '请蒸馏这张参考图的电商拍摄风格，只返回 JSON。';

  if (input.backend.kind === 'gemini') {
    const base = input.backend.baseUrl.replace(/\/+$/, '');
    const modelPath = input.backend.model.startsWith('models/')
      ? input.backend.model
      : `models/${input.backend.model}`;
    const resp = await fetchFn(`${base}/${modelPath}:generateContent`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': input.backend.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: `${STYLE_DISTILL_SYSTEM_PROMPT}\n\n${userText}` },
              { inlineData: { mimeType: input.mimeType, data: b64 } },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ['TEXT'],
        },
      }),
    });
    if (!resp.ok) {
      throw new Error(`风格蒸馏请求失败（Gemini HTTP ${resp.status}）`);
    }
    const payload = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = (payload?.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('\n')
      .trim();
    return parseDistilledStyleReply(text);
  }

  const base = input.backend.baseUrl.replace(/\/+$/, '');
  const resp = await fetchFn(`${base}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(input.backend.apiKey ? { Authorization: `Bearer ${input.backend.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: input.backend.model,
      stream: false,
      max_tokens: 1000,
      messages: [
        { role: 'system', content: STYLE_DISTILL_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: userText },
            {
              type: 'image_url',
              image_url: { url: `data:${input.mimeType};base64,${b64}` },
            },
          ],
        },
      ],
    }),
  });
  if (!resp.ok) {
    throw new Error(
      `风格蒸馏请求失败（HTTP ${resp.status}）；请确认所配模型支持识图（多模态视觉），或配置 Gemini 生图渠道`,
    );
  }
  const payload = (await resp.json()) as {
    choices?: { message?: { content?: string | { text?: string }[] } }[];
  };
  const content = payload?.choices?.[0]?.message?.content;
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((c) => c.text || '').join('\n')
        : '';
  return parseDistilledStyleReply(text);
}

export type DistilledSuiteSlot = {
  group: 'main' | 'detail';
  role: string;
  aspectRatio: '1:1' | '3:4';
  prompt: string;
};

export type DistilledSuiteResult = {
  name: string;
  desc: string;
  visualTone: string;
  slots: DistilledSuiteSlot[];
};

export const SUITE_DISTILL_SYSTEM_PROMPT = `你是资深电商视觉总监。用户会按顺序提供同一款爆款商品的多张参考图（分别标注为首图、轮播图、详情图）。
请执行「去主体、留视觉基因与分镜节奏」的整套爆款套图蒸馏：

核心要求：
1. 彻底剥离原商品本身、品牌名、Logo 与原促销数字，不要在输出中保留原商品名或竞品商标；
2. 分别提炼三层视觉基因：
   - 首图（main 第 1 张）：主体占比、机位角度、光影方向、背景材质、80% 安全区留白；
   - 轮播图（main 第 2~5 张）：分镜叙事节奏（如场景图 → 材质微距 → 卖点对比 → 组合/规格展示）与统一色调；
   - 详情图（detail 第 1~4 张，竖屏 3:4）：转化模块顺序与干净的版式底色规范（避免密密麻麻小字导致乱码）；
3. 每一张分镜的 prompt 必须为中文，包含 {{product}} 和 {{sellingPoints}} 占位符，并在开头强调「100%完整保留上传原图「{{product}}」的全部原始外观细节与标签文字」。

请严格只输出一个 JSON 对象：
{
  "name": "10字以内的爆款套图名（如：轻奢棚拍高点击套图）",
  "desc": "一句话总结整套图的视觉风格与卖点节奏（40字以内）",
  "visualTone": "统一视觉规范（色调、光影、背景材质，30字以内）",
  "slots": [
    {
      "group": "main",
      "role": "首图 · 吸睛棚拍",
      "aspectRatio": "1:1",
      "prompt": "100%完整保留上传原图「{{product}}」..."
    }
  ]
}
注意：slots 数组输出 6~9 条（4~5 条 main + 2~4 条 detail），保持同一套和谐统一的视觉风格。`;

/** 解析整款爆品套图蒸馏 JSON，确保主图/详情图结构合法并自动补齐占位符。 */
export function parseDistilledSuiteReply(rawText: string): DistilledSuiteResult {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) throw new Error('视觉模型未返回套图蒸馏内容');

  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : cleaned).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('整套蒸馏返回格式不正确，请重试或更换支持多图识图的模型');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new Error('整套蒸馏 JSON 解析失败，请重试');
  }

  const rawSlots = Array.isArray(parsed.slots) ? parsed.slots : [];
  const slots: DistilledSuiteSlot[] = [];
  for (const raw of rawSlots.slice(0, 12)) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    const group: 'main' | 'detail' = s.group === 'detail' ? 'detail' : 'main';
    const aspectRatio: '1:1' | '3:4' =
      s.aspectRatio === '3:4' || (s.aspectRatio !== '1:1' && group === 'detail') ? '3:4' : '1:1';
    const role =
      String(s.role || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 24) || (group === 'detail' ? '详情图' : '主图');
    let prompt = String(s.prompt || '').trim();
    if (!prompt) continue;
    if (!/\{\{\s*product\s*\}\}/i.test(prompt)) {
      prompt = `100%完整保留上传原图「{{product}}」的全部原始外观细节与标签文字；${prompt}`;
    }
    if (!/\{\{\s*sellingPoints\s*\}\}/i.test(prompt)) {
      prompt = `${prompt}，紧密凸显「{{sellingPoints}}」。`;
    }
    slots.push({ group, role, aspectRatio, prompt });
  }

  if (!slots.length) {
    throw new Error('模型未生成有效的套图分镜，请重试');
  }

  return {
    name:
      String(parsed.name || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 32) || '蒸馏爆款套图模板',
    desc:
      String(parsed.desc || '由已采集爆款商品整套蒸馏出的主图与详情图风格模板')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 90),
    visualTone:
      String(parsed.visualTone || '统一商业棚拍光影与留白规范')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60),
    slots,
  };
}

/** 调用视觉模型对同一商品的多张代表图（首图+轮播+详情）一次性蒸馏整套套图模板。 */
export async function distillProductSuiteFromImages(
  input: {
    backend: DistillVisionBackend;
    images: { label: string; bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' }[];
    productHint?: string;
    signal?: AbortSignal;
  },
  deps: Pick<ProviderDeps, 'fetch' | 'timeoutMs'> = {},
): Promise<DistilledSuiteResult> {
  if (!input.images.length) throw new Error('该商品没有可用于蒸馏的图片');
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const timeout = AbortSignal.timeout(deps.timeoutMs ?? 60_000);
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
  const selected = input.images.slice(0, 6);
  const labelsSummary = selected.map((img, i) => `图${i + 1}=${img.label}`).join('、');
  const userText = `以下按顺序共提供 ${selected.length} 张同款商品参考图（${labelsSummary}）${
    input.productHint ? `，原商品类目/参考方向：${input.productHint}` : ''
  }。请剥离原商品本身，蒸馏出一套可直接复用到其他新品的完整主图+轮播+详情分镜模板 JSON。`;

  if (input.backend.kind === 'gemini') {
    const base = input.backend.baseUrl.replace(/\/+$/, '');
    const modelPath = input.backend.model.startsWith('models/')
      ? input.backend.model
      : `models/${input.backend.model}`;
    const parts: Record<string, unknown>[] = [
      { text: `${SUITE_DISTILL_SYSTEM_PROMPT}\n\n${userText}` },
      ...selected.map((img) => ({
        inlineData: { mimeType: img.mimeType, data: img.bytes.toString('base64') },
      })),
    ];
    const resp = await fetchFn(`${base}/${modelPath}:generateContent`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': input.backend.apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['TEXT'] },
      }),
    });
    if (!resp.ok) {
      throw new Error(`整套套图蒸馏请求失败（Gemini HTTP ${resp.status}）`);
    }
    const payload = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = (payload?.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('\n')
      .trim();
    return parseDistilledSuiteReply(text);
  }

  const base = input.backend.baseUrl.replace(/\/+$/, '');
  const resp = await fetchFn(`${base}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(input.backend.apiKey ? { Authorization: `Bearer ${input.backend.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: input.backend.model,
      stream: false,
      max_tokens: 2200,
      messages: [
        { role: 'system', content: SUITE_DISTILL_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: userText },
            ...selected.map((img) => ({
              type: 'image_url',
              image_url: { url: `data:${img.mimeType};base64,${img.bytes.toString('base64')}` },
            })),
          ],
        },
      ],
    }),
  });
  if (!resp.ok) {
    throw new Error(
      `整套套图蒸馏请求失败（HTTP ${resp.status}）；请确认所配模型支持多图识图，或配置 Gemini 生图渠道`,
    );
  }
  const payload = (await resp.json()) as {
    choices?: { message?: { content?: string | { text?: string }[] } }[];
  };
  const content = payload?.choices?.[0]?.message?.content;
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((c) => c.text || '').join('\n')
        : '';
  return parseDistilledSuiteReply(text);
}

/** 构造双图锁品复刻指令：明确区分产品实拍图（锁形）与风格参考图（抄氛围）。 */
export function buildDualReferencePrompt(
  basePrompt: string,
  productRefCount: number,
  hasStyleRef: boolean,
): string {
  const clean = String(basePrompt || '').trim();
  if (!hasStyleRef) return clean;
  const prefix =
    productRefCount > 0
      ? `【双图参考指令】前 ${productRefCount} 张参考图是「目标商品实拍图」：必须 100% 完整保留该商品的外观造型、颜色、材质、版型与原有标签文字，严禁变形或篡改；最后 1 张参考图是「风格与构图参考图」：只复刻它的机位构图、打光影调、背景材质与配色氛围，完全替换掉风格图中的原商品与品牌文字。`
      : `【风格参考指令】请将上传参考图作为「风格与构图参考」：复刻它的机位构图、打光影调、背景材质与配色氛围，并替换为本提示词描述的目标商品。`;
  return clean ? `${prefix}\n${clean}` : prefix;
}
