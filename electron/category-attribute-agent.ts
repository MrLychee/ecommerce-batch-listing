import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ModelMessage, ModelReply } from './model-client';
import type { PlatformId } from '../src/platforms';
import type { Product } from '../src/types';

export type CategoryControlType =
  'text' | 'select' | 'multi_select' | 'measure' | 'cascader' | 'unknown';

export type CategoryRecipeStatus = 'candidate' | 'verified' | 'active';

export type CategoryFieldSpec = {
  id: string;
  name: string;
  required: boolean;
  controlType: CategoryControlType;
  options?: string[];
  units?: string[];
  hint?: string;
};

export type CategoryExtractorRule = {
  targetProp: string;
  source: 'title' | 'spec' | 'title+spec';
  regex: string;
  group?: number;
  template?: string;
};

export type CategoryRecipe = {
  version: 1;
  platform: PlatformId;
  categoryKey: string;
  categoryPath: string;
  schemaHash: string;
  /** 三态生命周期：candidate（候选规则，不复用）-> verified（草稿验证通过，待确认）-> active（正式启用，0 AI 复用） */
  status: CategoryRecipeStatus;
  /** 向后兼容导出字段：status !== 'candidate' 时为 true。 */
  verified: boolean;
  createdAt: string;
  updatedAt: string;
  verifiedAt?: string;
  activatedAt?: string;
  model?: string;
  fieldAliases: Record<string, string>;
  optionAliases: Record<string, Record<string, string>>;
  extractors: CategoryExtractorRule[];
  safeDefaults: Record<string, string>;
  manualRequired: string[];
};

export type CategoryRecipePatch = {
  fieldAliases?: Record<string, string>;
  optionAliases?: Record<string, Record<string, string>>;
  extractors?: CategoryExtractorRule[];
  safeDefaults?: Record<string, string>;
  manualRequired?: string[];
};

export type CategoryRecipeSummary = {
  platform: PlatformId;
  categoryKey: string;
  categoryPath: string;
  status: CategoryRecipeStatus;
  verified: boolean;
  updatedAt: string;
  verifiedAt?: string;
  activatedAt?: string;
  model?: string;
  fieldAliasCount: number;
  optionAliasCount: number;
  extractorCount: number;
  safeDefaultCount: number;
  manualRequired: string[];
};

export type CategoryApplyResult = {
  attributes: Record<string, string>;
  appliedRules: string[];
  unresolvedRequired: string[];
  unmatchedOptions: Array<{ field: string; value: string }>;
  missingManualRequired: string[];
};

export type CategoryResolveReason =
  | 'recipe_hit'
  | 'awaiting_activation'
  | 'new_category'
  | 'schema_changed'
  | 'incremental_synonym'
  | 'unconfigured'
  | 'disabled'
  | 'agent_failed';

export type CategoryResolveResult = {
  usedAgent: boolean;
  reason: CategoryResolveReason;
  attributes: Record<string, string>;
  appliedRules: string[];
  unresolvedRequired: string[];
  unmatchedOptions: Array<{ field: string; value: string }>;
  missingManualRequired: string[];
  recipe?: CategoryRecipe;
  warning?: string;
};

export type CategoryModelRunner = {
  enabled: boolean;
  model: string;
  apiKey?: string;
  autoActivateVerified?: boolean;
  complete(
    messages: ModelMessage[],
    tools?: unknown[],
    signal?: AbortSignal,
    options?: { maxTokens?: number },
  ): Promise<ModelReply>;
};

const VALID_PLATFORMS = new Set<PlatformId>(['pdd', 'taobao', 'douyin']);
const MAX_RECIPE_IMPORT_BYTES = 512 * 1024;
const MAX_SAFE_VALUE_LEN = 80;

const SENSITIVE_COMPLIANCE_RE =
  /3C|认证|证书|许可证|生产许可|批文|批准文号|备案|执行标准|国标|品牌|商标|保质期|生产日期|成分|配料|厂家|生产企业|条形码|GTIN|ISBN|注册证/i;

/** 单品维度的普通物理/样式/规格属性，绝不允许被模型当成整个类目的通用默认值（safeDefaults）。 */
const PRODUCT_SPECIFIC_ATTR_RE =
  /颜色|色系|色号|尺寸|尺码|大小|规格|型号|款式|风格|图案|花色|材质|面料|里料|接口|线长|长度|宽度|高度|厚度|重量|净重|毛重|容量|功率|电压|电流|适用车型|适用机型|适用品牌|适用对象|适用人群|适用性别|适用年龄|适用季节|适用场景|季节|版型|领型|袖长|裤长|鞋码|口味|香型|净含量|度数|产地|货号|胎宽|扁平比|轮辋|负荷|速度/i;

/** 保守无功能宣称的否定/中性默认值（如 是否定制=否、是否含赠品=否、包装方式=普通包装）。 */
const CONSERVATIVE_DEFAULT_VALUE_RE =
  /^(?:否|无|不支持|不含|非定制|非进口|国产|普通|普通装|普通包装|标准|常规|通用|否（[^）]+）|无（[^）]+）)$/;

/** 涉及资质、证书、品牌、成分、保质期等合规字段，绝不允许 AI 写入 safeDefaults 编造。 */
export function isSensitiveComplianceField(name: string): boolean {
  return SENSITIVE_COMPLIANCE_RE.test(String(name || '').trim());
}

/** 属于单个商品自身特征的普通属性（颜色、材质、接口、尺寸、型号等），绝不能固化成类目通用默认值。 */
export function isProductSpecificAttribute(name: string): boolean {
  return PRODUCT_SPECIFIC_ATTR_RE.test(String(name || '').trim());
}

function isAllowedSafeDefault(
  field: CategoryFieldSpec | undefined,
  name: string,
  value: string,
): boolean {
  if (!name || !value || value.length > MAX_SAFE_VALUE_LEN) return false;
  if (isSensitiveComplianceField(name) || isProductSpecificAttribute(name)) return false;
  if (field?.options?.length) {
    if (!field.options.includes(value)) return false;
    // 类目下该属性只有唯一合法选项（例如仅支持“纯电商”）时，可安全作为类目默认值
    if (field.options.length === 1) return true;
  }
  // 多选项或文本字段：只允许保守的否定/中性值，严禁把“是否支持快充=是”这类肯定性功能宣称固化到整个类目
  return CONSERVATIVE_DEFAULT_VALUE_RE.test(value);
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function normalizeFieldName(name: string): string {
  return String(name || '')
    .replace(/[\s*＊()（）【】]/g, '')
    .trim();
}

function normalizeRecipeStatus(raw: Partial<CategoryRecipe>): CategoryRecipeStatus {
  if (raw.status === 'candidate' || raw.status === 'verified' || raw.status === 'active') {
    return raw.status;
  }
  return raw.verified ? 'verified' : 'candidate';
}

/** 检测明显可能导致灾难性回溯的嵌套重复量词（允许无害的可选小数分组如 `(?:\.\d+)?`）。 */
function isSafeRegex(pattern: string): boolean {
  if (!pattern || pattern.length > 120) return false;
  if (/\([^)]*[+*][^)]*\)(?:[+*]|\{\d+,)/.test(pattern)) return false;
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

export function computeSchemaHash(fields: CategoryFieldSpec[]): string {
  const canonical = [...fields]
    .map((f) => ({
      id: text(f.id),
      name: text(f.name),
      required: Boolean(f.required),
      controlType: f.controlType || 'unknown',
      options: [...(f.options || [])]
        .map((o) => text(o))
        .filter(Boolean)
        .sort(),
      units: [...(f.units || [])]
        .map((u) => text(u))
        .filter(Boolean)
        .sort(),
    }))
    .sort((a, b) => (a.name === b.name ? a.id.localeCompare(b.id) : a.name.localeCompare(b.name)));
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 24);
}

/** 严格校验并清洗模型或导入来源产出的配方补丁：无合法属性/选项/安全正则或越权默认值的项全部剔除。 */
export function sanitizeRecipePatch(
  raw: CategoryRecipePatch | unknown,
  schemaFields: CategoryFieldSpec[],
): Required<CategoryRecipePatch> {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const fieldByName = new Map<string, CategoryFieldSpec>();
  for (const field of schemaFields) {
    if (field.name) fieldByName.set(field.name, field);
  }

  const fieldAliases: Record<string, string> = {};
  if (
    obj.fieldAliases &&
    typeof obj.fieldAliases === 'object' &&
    !Array.isArray(obj.fieldAliases)
  ) {
    for (const [src, dst] of Object.entries(obj.fieldAliases as Record<string, unknown>)) {
      const s = text(src);
      const d = text(dst);
      if (s && d && s !== d && fieldByName.has(d)) fieldAliases[s] = d;
    }
  }

  const optionAliases: Record<string, Record<string, string>> = {};
  if (
    obj.optionAliases &&
    typeof obj.optionAliases === 'object' &&
    !Array.isArray(obj.optionAliases)
  ) {
    for (const [propName, mapping] of Object.entries(
      obj.optionAliases as Record<string, unknown>,
    )) {
      const field = fieldByName.get(text(propName));
      if (!field || !mapping || typeof mapping !== 'object' || Array.isArray(mapping)) continue;
      const validOptions = field.options?.length ? new Set(field.options) : null;
      const cleanMap: Record<string, string> = {};
      for (const [rawVal, targetVal] of Object.entries(mapping as Record<string, unknown>)) {
        const rv = text(rawVal);
        const tv = text(targetVal);
        if (!rv || !tv) continue;
        if (validOptions && !validOptions.has(tv)) continue;
        cleanMap[rv] = tv;
      }
      if (Object.keys(cleanMap).length) optionAliases[field.name] = cleanMap;
    }
  }

  const extractors: CategoryExtractorRule[] = [];
  if (Array.isArray(obj.extractors)) {
    for (const item of obj.extractors) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const targetProp = text(rec.targetProp);
      const regex = typeof rec.regex === 'string' ? rec.regex.trim() : '';
      const source =
        rec.source === 'title' || rec.source === 'spec' || rec.source === 'title+spec'
          ? rec.source
          : 'title+spec';
      if (!targetProp || !fieldByName.has(targetProp) || !isSafeRegex(regex)) continue;
      const group =
        typeof rec.group === 'number' &&
        Number.isInteger(rec.group) &&
        rec.group >= 0 &&
        rec.group <= 5
          ? rec.group
          : undefined;
      const templateRaw = text(rec.template);
      const template =
        templateRaw && templateRaw.length <= MAX_SAFE_VALUE_LEN ? templateRaw : undefined;
      extractors.push({
        targetProp,
        source,
        regex,
        ...(group !== undefined ? { group } : {}),
        ...(template ? { template } : {}),
      });
    }
  }

  const manualSet = new Set<string>();
  if (Array.isArray(obj.manualRequired)) {
    for (const item of obj.manualRequired) {
      const name = text(item);
      if (name && fieldByName.has(name)) manualSet.add(name);
    }
  }
  for (const field of schemaFields) {
    if (field.required && isSensitiveComplianceField(field.name)) {
      manualSet.add(field.name);
    }
  }

  const safeDefaults: Record<string, string> = {};
  if (
    obj.safeDefaults &&
    typeof obj.safeDefaults === 'object' &&
    !Array.isArray(obj.safeDefaults)
  ) {
    for (const [propName, val] of Object.entries(obj.safeDefaults as Record<string, unknown>)) {
      const name = text(propName);
      const value = text(val);
      const field = fieldByName.get(name);
      if (!field || !value) continue;
      if (isSensitiveComplianceField(field.name)) {
        if (field.required) manualSet.add(field.name);
        continue;
      }
      if (!isAllowedSafeDefault(field, field.name, value)) continue;
      safeDefaults[field.name] = value;
    }
  }

  return {
    fieldAliases,
    optionAliases,
    extractors,
    safeDefaults,
    manualRequired: [...manualSet],
  };
}

function mergeRecipePatch(
  base: CategoryRecipe | undefined,
  patch: Required<CategoryRecipePatch>,
  meta: {
    platform: PlatformId;
    categoryKey: string;
    categoryPath: string;
    schemaHash: string;
    model?: string;
    resetOnSchemaDrift: boolean;
  },
): CategoryRecipe {
  const now = new Date().toISOString();
  const fieldAliases = { ...(base?.fieldAliases || {}), ...patch.fieldAliases };

  const optionAliases: Record<string, Record<string, string>> = {};
  for (const [prop, map] of Object.entries(base?.optionAliases || {})) {
    optionAliases[prop] = { ...map };
  }
  for (const [prop, map] of Object.entries(patch.optionAliases)) {
    optionAliases[prop] = { ...(optionAliases[prop] || {}), ...map };
  }

  const existingExtractors = base?.extractors || [];
  const extractorMap = new Map<string, CategoryExtractorRule>();
  for (const rule of existingExtractors) {
    extractorMap.set(`${rule.targetProp}::${rule.regex}`, rule);
  }
  for (const rule of patch.extractors) {
    extractorMap.set(`${rule.targetProp}::${rule.regex}`, rule);
  }

  const safeDefaults = { ...(base?.safeDefaults || {}), ...patch.safeDefaults };
  const manualRequired = [...new Set([...(base?.manualRequired || []), ...patch.manualRequired])];

  // 新生成或变更产生的规则一律以 candidate（候选规则）形态流转，草稿验证通过前绝不标记 verified/active。
  return {
    version: 1,
    platform: meta.platform,
    categoryKey: meta.categoryKey,
    categoryPath: meta.categoryPath || base?.categoryPath || meta.categoryKey,
    schemaHash: meta.schemaHash,
    status: 'candidate',
    verified: false,
    createdAt: base?.createdAt || now,
    updatedAt: now,
    verifiedAt: meta.resetOnSchemaDrift ? undefined : base?.verifiedAt,
    activatedAt: meta.resetOnSchemaDrift ? undefined : base?.activatedAt,
    model: meta.model || base?.model,
    fieldAliases,
    optionAliases,
    extractors: [...extractorMap.values()],
    safeDefaults,
    manualRequired,
  };
}

function collectRawProductAttributes(
  product: Pick<Partial<Product>, 'material' | 'audience' | 'foldable' | 'attributes' | 'brand'>,
): Record<string, string> {
  const raw: Record<string, string> = {};
  const setIf = (k: string, v: unknown) => {
    const val = text(v);
    if (k && val && !raw[k]) raw[k] = val;
  };
  setIf('材质', product.material);
  setIf('适用人群', product.audience);
  setIf('是否可折叠', product.foldable);

  const attrs = product.attributes as unknown;
  if (Array.isArray(attrs)) {
    for (const item of attrs as Array<{ name?: unknown; value?: unknown }>) {
      const k = text(item?.name);
      const v = text(item?.value);
      if (k && v) raw[k] = v;
    }
  } else if (attrs && typeof attrs === 'object') {
    for (const [k, v] of Object.entries(attrs as Record<string, unknown>)) {
      const key = text(k);
      const val = text(v);
      if (key && val) raw[key] = val;
    }
  }
  return raw;
}

function runExtractor(
  rule: CategoryExtractorRule,
  title: string,
  specsText: string,
): string | undefined {
  if (!isSafeRegex(rule.regex)) return undefined;
  const target =
    rule.source === 'title'
      ? title
      : rule.source === 'spec'
        ? specsText
        : `${title} ${specsText}`.trim();
  if (!target) return undefined;
  try {
    const re = new RegExp(rule.regex, 'i');
    const match = re.exec(target);
    if (!match) return undefined;
    if (rule.template) {
      return rule.template.replace(/\$(\d)/g, (_, idx) => match[Number(idx)] ?? '').trim();
    }
    const idx = rule.group ?? (match.length > 1 ? 1 : 0);
    return text(match[idx] ?? match[0]);
  } catch {
    return undefined;
  }
}

function matchValidOption(
  value: string,
  field: CategoryFieldSpec,
  aliases: Record<string, string> | undefined,
): { resolved: string; matched: boolean; viaAlias: boolean } {
  const opts = field.options || [];
  if (!opts.length) {
    const aliasHit = aliases?.[value];
    if (aliasHit) return { resolved: aliasHit, matched: true, viaAlias: true };
    return { resolved: value, matched: true, viaAlias: false };
  }
  if (opts.includes(value)) return { resolved: value, matched: true, viaAlias: false };

  const aliasHit = aliases?.[value];
  if (aliasHit && opts.includes(aliasHit)) {
    return { resolved: aliasHit, matched: true, viaAlias: true };
  }

  // 多选字段支持逗号/顿号拆分逐项匹配
  if (field.controlType === 'multi_select') {
    const parts = value
      .split(/[,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      const mapped: string[] = [];
      let allMatched = true;
      let usedAlias = false;
      for (const part of parts) {
        if (opts.includes(part)) {
          mapped.push(part);
        } else if (aliases?.[part] && opts.includes(aliases[part])) {
          mapped.push(aliases[part]);
          usedAlias = true;
        } else {
          allMatched = false;
          break;
        }
      }
      if (allMatched && mapped.length) {
        return { resolved: [...new Set(mapped)].join('、'), matched: true, viaAlias: usedAlias };
      }
    }
  }

  return { resolved: value, matched: false, viaAlias: false };
}

/** 纯本地、零 Token 的确定性规则执行器。 */
export function applyCategoryRecipe(
  product: Pick<
    Partial<Product>,
    'title' | 'brand' | 'material' | 'audience' | 'foldable' | 'skus' | 'attributes'
  >,
  schemaFields: CategoryFieldSpec[],
  recipe: CategoryRecipe | undefined,
): CategoryApplyResult {
  const raw = collectRawProductAttributes(product);
  const attributes: Record<string, string> = { ...raw };
  const appliedRules: string[] = [];
  const fieldByName = new Map(schemaFields.map((f) => [f.name, f]));

  const title = text(product.title);
  const specsText = (product.skus || [])
    .map((s) =>
      [s.spec, ...(s.options || []).map((o) => `${o.name}:${o.value}`)].filter(Boolean).join(' '),
    )
    .join(' ');

  if (recipe) {
    // 1. 字段名别名映射（不覆盖人工已直接填写的目标字段）
    for (const [src, dst] of Object.entries(recipe.fieldAliases || {})) {
      if (raw[src] && !attributes[dst]) {
        attributes[dst] = raw[src];
        appliedRules.push(`字段映射 ${src}→${dst}`);
      }
    }

    // 2. 正则提取（只补空，绝不覆盖人工值）
    for (const rule of recipe.extractors || []) {
      if (attributes[rule.targetProp]) continue;
      const extracted = runExtractor(rule, title, specsText);
      if (extracted) {
        attributes[rule.targetProp] = extracted;
        appliedRules.push(`提取 ${rule.targetProp}=${extracted}`);
      }
    }

    // 3. 安全默认值（只补空，且二次校验绝不触碰合规敏感或单品普通属性）
    for (const [propName, defVal] of Object.entries(recipe.safeDefaults || {})) {
      if (attributes[propName]) continue;
      if (!isAllowedSafeDefault(fieldByName.get(propName), propName, defVal)) continue;
      attributes[propName] = defVal;
      appliedRules.push(`默认值 ${propName}=${defVal}`);
    }
  }

  const manualRequiredSet = new Set<string>(recipe?.manualRequired || []);
  for (const field of schemaFields) {
    if (field.required && isSensitiveComplianceField(field.name)) {
      manualRequiredSet.add(field.name);
    }
  }

  const unmatchedOptions: Array<{ field: string; value: string }> = [];
  const unresolvedRequired: string[] = [];
  const missingManualRequired: string[] = [];

  // 4. 选项归一化 + 校验必填与合法选项
  for (const field of schemaFields) {
    const isBrandField = /品牌/.test(field.name);
    const current = attributes[field.name] || (isBrandField ? text(product.brand) : '');
    if (current) {
      const check = matchValidOption(current, field, recipe?.optionAliases?.[field.name]);
      if (check.matched) {
        if (check.viaAlias) {
          attributes[field.name] = check.resolved;
          appliedRules.push(`选项归一化 ${field.name}: ${current}→${check.resolved}`);
        }
      } else {
        unmatchedOptions.push({ field: field.name, value: current });
      }
      continue;
    }

    if (field.required) {
      if (manualRequiredSet.has(field.name)) {
        missingManualRequired.push(field.name);
      } else {
        unresolvedRequired.push(field.name);
      }
    }
  }

  return {
    attributes,
    appliedRules,
    unresolvedRequired,
    unmatchedOptions,
    missingManualRequired,
  };
}

function safeFileName(key: string): string {
  const clean = String(key || '').trim();
  if (/^[A-Za-z0-9_-]{1,64}$/.test(clean)) return `${clean}.json`;
  const digest = createHash('sha256').update(clean).digest('hex').slice(0, 16);
  const prefix = clean.replace(/[^A-Za-z0-9\u4e00-\u9fa5_-]+/g, '_').slice(0, 24);
  return `${prefix || 'cat'}_${digest}.json`;
}

export class CategoryRecipeStore {
  private readonly rootDir: string;

  constructor(userDataDir: string) {
    this.rootDir = path.join(userDataDir, 'category-recipes');
  }

  private filePath(platform: PlatformId, categoryKey: string): string {
    if (!VALID_PLATFORMS.has(platform)) {
      throw new Error(`不支持的平台标识：${String(platform)}`);
    }
    return path.join(this.rootDir, platform, safeFileName(categoryKey));
  }

  get(platform: PlatformId, categoryKey: string): CategoryRecipe | undefined {
    const file = this.filePath(platform, categoryKey);
    if (!fs.existsSync(file)) return undefined;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as CategoryRecipe;
      if (!parsed || parsed.version !== 1 || parsed.platform !== platform) return undefined;
      const status = normalizeRecipeStatus(parsed);
      return {
        ...parsed,
        status,
        verified: status !== 'candidate',
      };
    } catch {
      return undefined;
    }
  }

  save(recipe: CategoryRecipe): CategoryRecipe {
    const file = this.filePath(recipe.platform, recipe.categoryKey);
    const status = normalizeRecipeStatus(recipe);
    const normalized: CategoryRecipe = {
      ...recipe,
      status,
      verified: status !== 'candidate',
    };
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(normalized, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
    return normalized;
  }

  /** 显式状态流转：只允许在 verified ↔ active 之间切换，未通过草稿验证的 candidate 严禁直接启用。 */
  setStatus(
    platform: PlatformId,
    categoryKey: string,
    targetStatus: 'verified' | 'active',
  ): CategoryRecipe {
    const existing = this.get(platform, categoryKey);
    if (!existing) throw new Error(`未找到类目规则：${platform}/${categoryKey}`);
    if (targetStatus === 'active' && existing.status === 'candidate') {
      throw new Error('该候选规则尚未通过草稿验证，不能直接正式启用；请先完成一次草稿保存验证');
    }
    const now = new Date().toISOString();
    return this.save({
      ...existing,
      status: targetStatus,
      verified: true,
      verifiedAt: existing.verifiedAt || now,
      activatedAt: targetStatus === 'active' ? existing.activatedAt || now : undefined,
      updatedAt: now,
    });
  }

  remove(platform: PlatformId, categoryKey: string): boolean {
    const file = this.filePath(platform, categoryKey);
    if (!fs.existsSync(file)) return false;
    fs.unlinkSync(file);
    return true;
  }

  list(): CategoryRecipeSummary[] {
    const platforms: PlatformId[] = ['pdd', 'taobao', 'douyin'];
    const out: CategoryRecipeSummary[] = [];
    for (const platform of platforms) {
      const dir = path.join(this.rootDir, platform);
      if (!fs.existsSync(dir)) continue;
      for (const entry of fs.readdirSync(dir)) {
        if (!entry.endsWith('.json')) continue;
        try {
          const r = JSON.parse(fs.readFileSync(path.join(dir, entry), 'utf8')) as CategoryRecipe;
          if (!r || r.version !== 1) continue;
          const status = normalizeRecipeStatus(r);
          const optionAliasCount = Object.values(r.optionAliases || {}).reduce(
            (sum, m) => sum + Object.keys(m || {}).length,
            0,
          );
          out.push({
            platform: r.platform,
            categoryKey: r.categoryKey,
            categoryPath: r.categoryPath,
            status,
            verified: status !== 'candidate',
            updatedAt: r.updatedAt,
            verifiedAt: r.verifiedAt,
            activatedAt: r.activatedAt,
            model: r.model,
            fieldAliasCount: Object.keys(r.fieldAliases || {}).length,
            optionAliasCount,
            extractorCount: (r.extractors || []).length,
            safeDefaultCount: Object.keys(r.safeDefaults || {}).length,
            manualRequired: r.manualRequired || [],
          });
        } catch {
          // 跳过损坏文件
        }
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  exportJson(platform: PlatformId, categoryKey: string): string {
    const recipe = this.get(platform, categoryKey);
    if (!recipe) throw new Error(`未找到类目规则：${platform}/${categoryKey}`);
    return JSON.stringify(recipe, null, 2);
  }

  importJson(rawJson: string): CategoryRecipe {
    if (Buffer.byteLength(rawJson, 'utf8') > MAX_RECIPE_IMPORT_BYTES) {
      throw new Error('类目规则文件过大（上限 512KB）');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new Error('类目规则不是合法的 JSON');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('类目规则格式不正确');
    }
    const r = parsed as Record<string, unknown>;
    const platform = r.platform;
    if (platform !== 'pdd' && platform !== 'taobao' && platform !== 'douyin') {
      throw new Error('类目规则缺少有效的平台标识（pdd / taobao / douyin）');
    }
    const categoryKey = text(r.categoryKey);
    if (!categoryKey) throw new Error('类目规则缺少 categoryKey');

    const now = new Date().toISOString();
    const safeDefaults: Record<string, string> = {};
    if (r.safeDefaults && typeof r.safeDefaults === 'object' && !Array.isArray(r.safeDefaults)) {
      for (const [k, v] of Object.entries(r.safeDefaults as Record<string, unknown>)) {
        const key = text(k);
        const val = text(v);
        if (isAllowedSafeDefault(undefined, key, val)) safeDefaults[key] = val;
      }
    }
    const extractors: CategoryExtractorRule[] = Array.isArray(r.extractors)
      ? (r.extractors as Record<string, unknown>[])
          .filter((x) => x && typeof x === 'object' && isSafeRegex(String(x.regex || '')))
          .map((x) => {
            const tpl = text(x.template);
            return {
              targetProp: text(x.targetProp),
              source: (x.source === 'title' || x.source === 'spec' || x.source === 'title+spec'
                ? x.source
                : 'title+spec') as CategoryExtractorRule['source'],
              regex: String(x.regex).trim(),
              ...(typeof x.group === 'number' ? { group: x.group } : {}),
              ...(tpl && tpl.length <= MAX_SAFE_VALUE_LEN ? { template: tpl } : {}),
            };
          })
          .filter((x) => Boolean(x.targetProp))
      : [];

    // 外部导入规则一律先落为 verified（验证通过 · 待人工正式启用），不直接静默生效。
    const clean: CategoryRecipe = {
      version: 1,
      platform,
      categoryKey,
      categoryPath: text(r.categoryPath) || categoryKey,
      schemaHash: text(r.schemaHash) || '',
      status: 'verified',
      verified: true,
      createdAt: text(r.createdAt) || now,
      updatedAt: now,
      verifiedAt: text(r.verifiedAt) || now,
      model: text(r.model) || undefined,
      fieldAliases:
        r.fieldAliases && typeof r.fieldAliases === 'object' && !Array.isArray(r.fieldAliases)
          ? Object.fromEntries(
              Object.entries(r.fieldAliases as Record<string, unknown>)
                .map(([k, v]) => [text(k), text(v)])
                .filter(([k, v]) => k && v),
            )
          : {},
      optionAliases:
        r.optionAliases && typeof r.optionAliases === 'object' && !Array.isArray(r.optionAliases)
          ? Object.fromEntries(
              Object.entries(r.optionAliases as Record<string, unknown>)
                .filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v))
                .map(([prop, map]) => [
                  text(prop),
                  Object.fromEntries(
                    Object.entries(map as Record<string, unknown>)
                      .map(([k, v]) => [text(k), text(v)])
                      .filter(([k, v]) => k && v),
                  ),
                ])
                .filter(([prop]) => Boolean(prop)),
            )
          : {},
      extractors,
      safeDefaults,
      manualRequired: Array.isArray(r.manualRequired)
        ? r.manualRequired.map((x) => text(x)).filter(Boolean)
        : [],
    };
    return this.save(clean);
  }
}

function extractSingleJsonObject(raw: string): Record<string, unknown> {
  const source = raw.trim();
  if (!source) throw new Error('模型未返回类目规则 JSON');
  try {
    const direct = JSON.parse(source);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // fallback: scan balanced braces to ignore prose wrappers like "说明：{...}"
  }
  const objects: Record<string, unknown>[] = [];
  let start = -1;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (start < 0) {
      if (ch === '{') {
        start = i;
        depth = 1;
      }
      continue;
    }
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quoted = false;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try {
        const parsed = JSON.parse(source.slice(start, i + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          objects.push(parsed as Record<string, unknown>);
        }
      } catch {
        // non-JSON brace block in prose (e.g. "{说明}"), ignore
      }
      start = -1;
    }
  }
  if (objects.length === 1) return objects[0];
  throw new Error(
    objects.length > 1
      ? '模型返回了多份规则 JSON，无法确认采用哪一份'
      : '模型返回内容不包含有效的 JSON 对象',
  );
}

export class CategoryAttributeAgent {
  /** 同平台同类目串行排队，避免多店并发同时命中同一新类目时重复调用模型与覆盖写盘。 */
  private readonly categoryLocks = new Map<string, Promise<unknown>>();
  private readonly autoActivateByKey = new Map<string, boolean>();

  constructor(
    private readonly store: CategoryRecipeStore,
    private readonly getRunner: () => Promise<CategoryModelRunner | null>,
  ) {}

  private withCategoryLock<T>(lockKey: string, work: () => Promise<T>): Promise<T> {
    const prev = this.categoryLocks.get(lockKey) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(work);
    this.categoryLocks.set(lockKey, next);
    void next.finally(() => {
      if (this.categoryLocks.get(lockKey) === next) {
        this.categoryLocks.delete(lockKey);
      }
    });
    return next;
  }

  getStore(): CategoryRecipeStore {
    return this.store;
  }

  /**
   * 供页面模式（如淘宝）在决定是否展开扫描下拉框可选项之前快速判断：
   * 若本地已有同结构指纹的正式启用（或待人工启用）规则，就跳过多余的 DOM 下拉展开探测；
   * 若类目是新类目、停留在未验证候选态，或页面字段结构发生变化，则触发探测。
   */
  needsOptionProbe(
    platform: PlatformId,
    categoryKey: string,
    schemaFields: CategoryFieldSpec[],
    schemaHashOverride?: string,
  ): boolean {
    if (!categoryKey || !schemaFields.length) return false;
    const existing = this.store.get(platform, categoryKey);
    if (!existing) return true;
    if (existing.status === 'candidate') return true;
    const hash = schemaHashOverride || computeSchemaHash(schemaFields);
    if (existing.schemaHash && existing.schemaHash !== hash) return true;
    return false;
  }

  /**
   * 仅在真实草稿保存并读回成功后调用：
   * - 首次新类目：由 candidate 晋升为 verified（若用户开启了 autoActivateVerified 则直接 active）；
   * - 已正式启用类目的增量补丁/改版候选：验证通过后合入并保持 active。
   */
  markVerified(
    platform: PlatformId,
    categoryKey: string,
    candidateRecipe?: CategoryRecipe,
    options?: { autoActivate?: boolean },
  ): CategoryRecipe | undefined {
    const existing = this.store.get(platform, categoryKey);
    const source = candidateRecipe || existing;
    if (!source) return undefined;

    const now = new Date().toISOString();
    const key = `${platform}:${categoryKey}`;
    const shouldActivate =
      existing?.status === 'active' ||
      Boolean(options?.autoActivate ?? this.autoActivateByKey.get(key) ?? false);
    this.autoActivateByKey.delete(key);
    const nextStatus: CategoryRecipeStatus = shouldActivate ? 'active' : 'verified';

    const committed: CategoryRecipe = {
      ...source,
      platform,
      categoryKey,
      status: nextStatus,
      verified: true,
      verifiedAt: now,
      activatedAt: nextStatus === 'active' ? existing?.activatedAt || now : undefined,
      updatedAt: now,
    };
    return this.store.save(committed);
  }

  async resolveForCategory(input: {
    platform: PlatformId;
    categoryKey: string;
    categoryPath: string;
    schemaFields: CategoryFieldSpec[];
    schemaHashOverride?: string;
    product: Pick<
      Partial<Product>,
      'title' | 'brand' | 'material' | 'audience' | 'foldable' | 'skus' | 'attributes'
    >;
    log?: (message: string) => void;
  }): Promise<CategoryResolveResult> {
    const { platform, categoryKey, schemaFields, product } = input;
    if (!categoryKey || !schemaFields.length) {
      const local = applyCategoryRecipe(product, schemaFields, undefined);
      return { usedAgent: false, reason: 'recipe_hit', ...local };
    }
    return this.withCategoryLock(`${platform}:${categoryKey}`, () =>
      this.resolveForCategoryLocked(input),
    );
  }

  private async resolveForCategoryLocked(input: {
    platform: PlatformId;
    categoryKey: string;
    categoryPath: string;
    schemaFields: CategoryFieldSpec[];
    schemaHashOverride?: string;
    product: Pick<
      Partial<Product>,
      'title' | 'brand' | 'material' | 'audience' | 'foldable' | 'skus' | 'attributes'
    >;
    log?: (message: string) => void;
  }): Promise<CategoryResolveResult> {
    const { platform, categoryKey, categoryPath, schemaFields, schemaHashOverride, product, log } =
      input;

    const currentHash = schemaHashOverride || computeSchemaHash(schemaFields);
    const existing = this.store.get(platform, categoryKey);
    const schemaDrifted = Boolean(
      existing && existing.schemaHash && existing.schemaHash !== currentHash,
    );

    // 1. 只有「正式启用（active）」且结构未变的规则，才能直接零 AI 命中缓存复用
    if (existing?.status === 'active' && !schemaDrifted) {
      const activeAttempt = applyCategoryRecipe(product, schemaFields, existing);
      const hasGaps =
        activeAttempt.unresolvedRequired.length > 0 || activeAttempt.unmatchedOptions.length > 0;
      if (!hasGaps) {
        return {
          usedAgent: false,
          reason: 'recipe_hit',
          ...activeAttempt,
          recipe: existing,
        };
      }
    }

    // 2. 已通过草稿验证但尚未「正式启用（verified）」且结构未变：不静默复用，也不重复调模型覆盖
    if (existing?.status === 'verified' && !schemaDrifted) {
      const plain = applyCategoryRecipe(product, schemaFields, undefined);
      log?.(
        `类目「${categoryPath || categoryKey}」已有验证通过的规则，尚未正式启用；请在「设置 → 新类目自适配 Agent」核对后点击「正式启用」以开启零 AI 复用`,
      );
      return {
        usedAgent: false,
        reason: 'awaiting_activation',
        ...plain,
        recipe: existing,
      };
    }

    // 3. 候选规则（candidate）绝不跨任务复用：若之前保存失败停在 candidate，重新按需评估
    const activeBase = existing?.status === 'active' ? existing : undefined;
    const localAttempt = applyCategoryRecipe(product, schemaFields, activeBase);

    const runner = await this.getRunner();
    if (!runner) {
      return {
        usedAgent: false,
        reason: 'unconfigured',
        ...localAttempt,
        recipe: activeBase,
      };
    }
    this.autoActivateByKey.set(`${platform}:${categoryKey}`, Boolean(runner.autoActivateVerified));
    if (!runner.enabled) {
      return {
        usedAgent: false,
        reason: 'disabled',
        ...localAttempt,
        recipe: activeBase,
      };
    }

    const triggerReason: 'new_category' | 'schema_changed' | 'incremental_synonym' = !activeBase
      ? 'new_category'
      : schemaDrifted
        ? 'schema_changed'
        : 'incremental_synonym';

    log?.(
      triggerReason === 'new_category'
        ? `发现未适配新类目「${categoryPath || categoryKey}」，自动调用 Agent 生成候选类目规则（草稿验证通过前不会复用）`
        : triggerReason === 'schema_changed'
          ? `检测到类目「${categoryPath || categoryKey}」后台属性结构变化，调用 Agent 生成候选更新规则`
          : `类目「${categoryPath || categoryKey}」遇到未缓存的选项/必填项，调用 Agent 生成增量候选规则`,
    );

    try {
      const compactSchema = schemaFields.slice(0, 80).map((f) => ({
        name: f.name,
        required: f.required,
        type: f.controlType,
        ...(f.options?.length ? { options: f.options.slice(0, 60) } : {}),
        ...(f.units?.length ? { units: f.units.slice(0, 8) } : {}),
        ...(f.hint ? { hint: f.hint.slice(0, 80) } : {}),
      }));
      const rawAttrs = collectRawProductAttributes(product);
      const sampleProduct = {
        title: text(product.title),
        brand: text(product.brand),
        skus: (product.skus || [])
          .slice(0, 8)
          .map((s) => s.spec || (s.options || []).map((o) => `${o.name}:${o.value}`).join('/')),
        rawAttributes: rawAttrs,
      };

      const messages: ModelMessage[] = [
        {
          role: 'system',
          content: [
            '你是电商类目属性规则生成助手，目标是为一个新类目生成可复用的声明式 JSON 适配规则，让后续同类目商品在人工确认启用后无需再次调用模型。',
            '严格要求：',
            '1. 仅输出一个纯 JSON 对象，不要 Markdown 代码块、解释或多余文字。',
            '2. 返回字段：fieldAliases（商品常见属性名 -> 平台属性名）、optionAliases（平台属性名 -> {原写法: 平台合法选项名}，目标值必须严格存在于该字段的 options 中）、extractors（[{targetProp, source:"title"|"spec"|"title+spec", regex, group?, template?}]，从标题或规格提取通用规律的简单安全正则）、safeDefaults（仅限绝对无风险的类目通用保守默认值）、manualRequired（涉及品牌/3C/许可证/批文/保质期/成分/执行标准等合规字段的必填属性名数组）。',
            '3. 严禁编造 3C 认证编号、许可证、品牌、执行标准、保质期、成分等任何合规信息，这类字段绝不可放入 safeDefaults，必须放入 manualRequired。',
            '4. 严禁把当前单个样本商品的普通属性（如颜色、材质、接口、线长、款式、规格、适用人群、是否支持快充=是、是否防水=是 等单品特征或肯定性功能宣称）误判为整个类目的 safeDefaults；safeDefaults 只允许放该类目唯一固定选项，或保守无宣称的否定/常规项（如 是否定制=否、是否含赠品=否）。单品特征必须用 fieldAliases / optionAliases / extractors 表达。',
            '5. 只针对当前缺失或未匹配的字段给出增量规则即可，不要凭空猜测不确定的值。',
          ].join('\n'),
        },
        {
          role: 'user',
          content: JSON.stringify({
            platform,
            categoryPath,
            triggerReason,
            unresolvedRequired: localAttempt.unresolvedRequired,
            unmatchedOptions: localAttempt.unmatchedOptions,
            schemaFields: compactSchema,
            sampleProduct,
            existingRecipeSummary: activeBase
              ? {
                  fieldAliases: activeBase.fieldAliases,
                  optionAliases: activeBase.optionAliases,
                  extractors: activeBase.extractors,
                  safeDefaults: activeBase.safeDefaults,
                }
              : null,
          }),
        },
      ];

      const signal = AbortSignal.timeout(45_000);
      const reply = await runner.complete(messages, undefined, signal, { maxTokens: 2048 });
      const rawContent = reply.message.content || '';
      if (runner.apiKey && rawContent.includes(runner.apiKey)) {
        throw new Error('模型回答包含凭据信息，已拦截');
      }
      const parsed = extractSingleJsonObject(rawContent);
      const sanitized = sanitizeRecipePatch(parsed, schemaFields);
      if (runner.apiKey && JSON.stringify(sanitized).includes(runner.apiKey)) {
        throw new Error('模型回答包含凭据信息，已拦截');
      }
      const candidateRecipe = mergeRecipePatch(activeBase, sanitized, {
        platform,
        categoryKey,
        categoryPath,
        schemaHash: currentHash,
        model: runner.model,
        resetOnSchemaDrift: schemaDrifted,
      });

      // 关键防污染规则：
      // - 首次新类目（磁盘尚无 active 规则）：先保存为 status='candidate' 供界面查看，但绝不被其他任务当作缓存复用；
      // - 已有 active 规则的增量/改版更新：绝不覆盖磁盘上正在运行的 active 规则，只在本次草稿成功调用 markVerified 时才合入！
      if (!activeBase) {
        this.store.save(candidateRecipe);
      }

      const applied = applyCategoryRecipe(product, schemaFields, candidateRecipe);
      log?.(
        `已生成候选类目规则（映射 ${Object.keys(candidateRecipe.fieldAliases).length} 项、同义词 ${Object.values(candidateRecipe.optionAliases).reduce((n, m) => n + Object.keys(m).length, 0)} 项、提取器 ${candidateRecipe.extractors.length} 条），待本次草稿保存验证通过后晋升`,
      );
      return {
        usedAgent: true,
        reason: triggerReason,
        ...applied,
        recipe: candidateRecipe,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log?.(`新类目 Agent 自动适配未成功（已降级为普通脚本继续）：${msg}`);
      return {
        usedAgent: false,
        reason: 'agent_failed',
        ...localAttempt,
        recipe: activeBase,
        warning: msg,
      };
    }
  }
}

/** 将抖店 getSchema 转为统一 CategoryFieldSpec[] */
export function schemaFieldsFromDouyin(schema: unknown): CategoryFieldSpec[] {
  const root = schema && typeof schema === 'object' ? (schema as Record<string, unknown>) : {};
  const data =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : root;
  const model =
    data.model && typeof data.model === 'object' ? (data.model as Record<string, unknown>) : {};
  const cp =
    model.category_properties && typeof model.category_properties === 'object'
      ? (model.category_properties as Record<string, unknown>)
      : {};
  const items = Array.isArray(cp.items) ? (cp.items as Record<string, unknown>[]) : [];

  const fields: CategoryFieldSpec[] = [];
  for (const item of items) {
    const name = text(item.label) || text(item.property_name);
    if (!name) continue;
    const additions =
      item.additions && typeof item.additions === 'object'
        ? (item.additions as Record<string, unknown>)
        : {};
    const uiType = text(additions.ui_type);
    const measures = Array.isArray(additions.measure_templates)
      ? (additions.measure_templates as Record<string, unknown>[])
      : [];
    const options = Array.isArray(item.options)
      ? (item.options as Record<string, unknown>[])
          .map((o) => text(o.value_name) || text(o.label))
          .filter(Boolean)
      : [];

    let controlType: CategoryControlType = 'text';
    if (uiType === 'measure' || measures.length) controlType = 'measure';
    else if (uiType === 'multi_select' || item.multi === true) controlType = 'multi_select';
    else if (uiType === 'cascader') controlType = 'cascader';
    else if (uiType === 'select' || options.length) controlType = 'select';

    const units: string[] = [];
    if (measures.length) {
      for (const m of measures) {
        const mods = Array.isArray(m.value_modules)
          ? (m.value_modules as Record<string, unknown>[])
          : [];
        for (const vm of mods) {
          const uo = Array.isArray(vm.unit_options)
            ? (vm.unit_options as Record<string, unknown>[])
            : [];
          for (const u of uo) {
            const label = text(u.label) || text(u.value_name);
            if (label && !units.includes(label)) units.push(label);
          }
        }
      }
    }

    fields.push({
      id: String(item.id ?? item.property_id ?? name),
      name,
      required: item.required === true,
      controlType,
      ...(options.length && controlType !== 'measure' ? { options } : {}),
      ...(units.length ? { units } : {}),
      ...(text(item.placeholder) ? { hint: text(item.placeholder) } : {}),
    });
  }
  return fields;
}

/** 将拼多多类目模板转为统一 CategoryFieldSpec[]（与 collectTemplateProperties 一致，递归涵盖嵌套子属性） */
export function schemaFieldsFromPdd(template: unknown): CategoryFieldSpec[] {
  const root =
    template && typeof template === 'object' ? (template as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const fields: CategoryFieldSpec[] = [];

  const pushProp = (p: Record<string, unknown>) => {
    const name = text(p.name_alias) || text(p.name);
    if (!name || seen.has(name)) return;
    seen.add(name);
    const ct = Number(p.control_type ?? 0);
    const maxChoose = Number(p.choose_max_num ?? p.max_select_num ?? 1);
    let rawValues: Record<string, unknown>[] = [];
    if (Array.isArray(p.values)) {
      rawValues = p.values as Record<string, unknown>[];
    } else if (p.values && typeof p.values === 'object') {
      const valObj = p.values as Record<string, unknown>;
      if (Array.isArray(valObj.content)) {
        rawValues = valObj.content as Record<string, unknown>[];
      } else {
        for (const bucket of Object.values(valObj)) {
          if (Array.isArray(bucket)) {
            rawValues.push(...(bucket as Record<string, unknown>[]));
          } else if (
            bucket &&
            typeof bucket === 'object' &&
            Array.isArray((bucket as Record<string, unknown>).content)
          ) {
            rawValues.push(
              ...((bucket as Record<string, unknown>).content as Record<string, unknown>[]),
            );
          }
        }
      }
    }
    const options = [
      ...new Set(rawValues.map((v) => text(v.value) || text(v.name)).filter(Boolean)),
    ];

    let controlType: CategoryControlType = 'text';
    if (ct === 0) controlType = 'text';
    else if (
      ct === 2 ||
      ct === 3 ||
      p.is_multi === true ||
      (Number.isFinite(maxChoose) && maxChoose > 1)
    )
      controlType = 'multi_select';
    else controlType = 'select';

    fields.push({
      id: String(p.id ?? p.pid ?? name),
      name,
      required: p.required === true,
      controlType,
      ...(options.length ? { options } : {}),
      ...(text(p.value_unit) ? { units: [text(p.value_unit)] } : {}),
    });
  };

  const walk = (node: unknown, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (
      typeof obj.id === 'number' &&
      (typeof obj.ref_pid === 'number' || typeof obj.control_type === 'number') &&
      (typeof obj.name_alias === 'string' || typeof obj.name === 'string')
    ) {
      pushProp(obj);
    }
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'goods_properties' || k === 'spec_module' || k === 'values') continue;
      if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };

  const modules = Array.isArray(root.modules) ? (root.modules as Record<string, unknown>[]) : [];
  for (const mod of modules) {
    const props = Array.isArray(mod.propertys) ? (mod.propertys as Record<string, unknown>[]) : [];
    for (const p of props) pushProp(p);
    walk(mod, 0);
  }
  walk(root, 0);
  return fields;
}

/** 将淘宝页面扫描到的类目属性字段（含展开探测到的下拉可选项）转为统一 CategoryFieldSpec[] */
export function schemaFieldsFromTaobao(
  pageFields: Array<{
    id: string;
    label: string;
    value: string;
    hasSelect?: boolean;
    options?: string[];
  }>,
): CategoryFieldSpec[] {
  const fields: CategoryFieldSpec[] = [];
  const seen = new Set<string>();
  for (const raw of pageFields || []) {
    const required = /[*＊]/.test(raw.label || '');
    const name = normalizeFieldName(raw.label);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const options = [...new Set((raw.options || []).map((o) => text(o)).filter(Boolean))];
    const controlType: CategoryControlType =
      options.length || raw.hasSelect === true
        ? 'select'
        : raw.hasSelect === false
          ? 'text'
          : 'unknown';
    fields.push({
      id: raw.id || name,
      name,
      required,
      controlType,
      ...(options.length ? { options } : {}),
    });
  }
  return fields;
}
