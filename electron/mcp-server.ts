import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  BrowserConnectionStatus,
  CollectionState,
  McpConfig,
  McpStatus,
  Product,
  Shop,
  Task,
} from '../src/types';
import { normalizePlatform, platformMeta, type PlatformId } from '../src/platforms';
import { fields, missingSkuImages, problems } from '../src/domain';

const DEFAULT_PORT = 19527;
const PROTOCOL_VERSION = '2025-03-26';
const MAX_BODY_BYTES = 2 * 1024 * 1024;

type StoredMcpConfig = {
  enabled: boolean;
  port: number;
  token: string;
};

export interface McpRuntime {
  version: string;
  templatesDir: string;
  loadConfig: () => StoredMcpConfig | undefined;
  saveConfig: (config: StoredMcpConfig) => void;
  browserConnection: () => Promise<BrowserConnectionStatus>;
  isRunnerActive: () => boolean;
  listShops: () => Shop[];
  listProducts: () => Product[];
  listTasks: () => Task[];
  importPaths: (
    paths: string[],
    autoSave: boolean,
  ) => Promise<{ products: Product[]; warnings: string[]; saved: boolean }>;
  upsertProduct: (input: Record<string, unknown>) => Promise<Product>;
  prepareAndRunDrafts: (input: {
    shopId: string;
    productIds: string[];
  }) => Promise<{ taskIds: string[]; tasks: Task[] }>;
  readShopListings: (input: { shopId: string; refresh: boolean }) => Promise<CollectionState>;
  readShopListingDetail: (input: {
    shopId: string;
    goodsId: string;
    saveToLibrary: boolean;
  }) => Promise<{ product: Product; warnings: string[]; savedToLibrary: boolean }>;
  importShopListingsToLibrary: (input: {
    shopId: string;
    goodsIds: string[];
  }) => Promise<CollectionState>;
  stopTasks: () => Promise<void>;
}

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

const maskAccount = (account: string) =>
  /^\d{11}$/.test(account) ? `${account.slice(0, 3)}****${account.slice(-4)}` : account;

function productPlatform(product: Product) {
  if (product.templateFormat === 'douyin-v1') return 'douyin' as const;
  if (product.templateFormat === 'taobao-v1') return 'taobao' as const;
  return 'pdd' as const;
}

function summarizeProduct(product: Product) {
  const platform = productPlatform(product);
  const fieldProblems = problems(product, platform);
  const missingSku = missingSkuImages(product, platform);
  return {
    id: product.id,
    code: product.code,
    title: product.title,
    platform,
    platformLabel: platformMeta(platform).label,
    category: product.category,
    brand: product.brand,
    expectedShop: product.expectedShop || '',
    skuCount: Array.isArray(product.skus) ? product.skus.length : 0,
    mainImageCount: Array.isArray(product.main) ? product.main.length : 0,
    detailImageCount: Array.isArray(product.detail) ? product.detail.length : 0,
    complete: fieldProblems.length === 0 && missingSku.length === 0,
    problems: fieldProblems,
    missingSkuImages: missingSku,
    savedAt: product.savedAt || '',
  };
}

function summarizeShop(shop: Shop) {
  const platform = normalizePlatform(shop.platform);
  const meta = platformMeta(platform);
  return {
    id: shop.id,
    name: shop.name,
    platform,
    platformLabel: meta.label,
    account: maskAccount(shop.account),
    boundId: shop.douyinShopId || (shop.mallId ? String(shop.mallId) : ''),
    loginMode: shop.loginMode || 'password',
    enabled: meta.enabled,
    draftPublishing: meta.draftPublishing,
  };
}

function summarizeTask(task: Task) {
  return {
    id: task.id,
    shopId: task.shopId,
    shopName: task.shopName,
    platform: normalizePlatform(task.platform),
    code: task.code,
    title: task.title,
    status: task.status,
    phase: task.phase || '',
    time: task.time,
    startedAt: task.startedAt || '',
    goodsId: task.result?.goodsId || task.goodsId || '',
    resultStatus: task.result?.status || '',
    error: task.error
      ? {
          code: task.error.code,
          message: task.error.message,
          recovery: task.error.recovery || '',
        }
      : null,
  };
}

const TEMPLATE_FILES: Record<
  PlatformId,
  { blank: string; example: string; format: 'v2' | 'taobao-v1' | 'douyin-v1' }
> = {
  pdd: { blank: '商品资料模板.xlsx', example: '商品资料示例.xlsx', format: 'v2' },
  douyin: { blank: '抖店商品资料模板.xlsx', example: '抖店商品资料示例.xlsx', format: 'douyin-v1' },
  taobao: { blank: '淘宝商品资料模板.xlsx', example: '淘宝商品资料示例.xlsx', format: 'taobao-v1' },
};

export const LISTING_SOP_TEXT = [
  '【电商批量上架助手 · 通用 Agent 自动上架操作指南】',
  '本软件通过 MCP 暴露本机资料库与已登录浏览器通道，支持任意外部 Agent 自主完成「发现并分析模板 → 收集整理资料 → 本机自检补漏 → 自动写入店铺草稿箱」全流程。所有操作仅保存至后台草稿箱，绝不直接发布上架，且内置串店 ID 校验。',
  '',
  '标准 5 步工作流：',
  '1. 检查通道与店铺：调用 get_workspace_status 确认 browserConnected=true，再调用 list_shops 获取目标店铺的 shopId、platform 和 boundId。',
  '2. 发现并分析上架模板：调用 list_templates 获取本机内置的各平台空白模板与示例 Excel 绝对路径；调用 get_template_spec(platform) 获取该平台的必填字段、SKU 规格结构、图片要求和 JSON 示例。你可以直接读取模板/示例 .xlsx 文件分析列结构，也可直接构造 JSON。',
  '3. 收集与整理商品资料：',
  '   - 若用户提供了原始报价单、文案、网页/文档或图片文件夹：请先提炼标题、类目、品牌、运费模板、发货时效、各 SKU 规格/团购价/单买价/库存，并核对主图与详情图。',
  '   - 若要参考或搬运某家店铺已上架的在售商品：先调用 read_shop_listings(shopId) 读取在售摘要列表（MCP 使用独立隔离通道，不影响桌面「店铺商品采集」页面）；若需要某件商品的完整 SKU、类目、品牌、属性与图片，请调用 read_shop_listing_detail(shopId, goodsId, saveToLibrary?) 读取完整详情（支持拼多多/淘宝天猫/抖店），并可选一键存入本机资料库。',
  '   - 两种入库方式任选其一：',
  '     (a) 生成符合模板列的 .xlsx（或整理成「Excel + 图片」文件夹）后调用 import_paths(paths, autoSave=true) 批量导入；',
  '     (b) 直接调用 upsert_product(code, title, category, brand, skus, templateFormat, ...) 写入或逐字段补全。',
  '4. 本机自检补漏：检查 import_paths / upsert_product / list_products 返回的 complete、problems 和 missingSkuImages；若存在缺失项，向用户补充或用 upsert_product 修正，直到 complete=true。',
  '5. 借用通道保存草稿并追踪：调用 save_to_draft(shopId, productIds) 启动自动填写与保存草稿；随后轮询 get_tasks(taskIds) 查看进度。若任务失败（error.message），按报错补齐商品资料后重新调用 save_to_draft；成功后向用户汇报后台草稿编号 goodsId，由人工最终核对发布。',
].join('\n');

function buildTemplateSpec(platform: PlatformId, templatesDir: string) {
  const meta = platformMeta(platform);
  const files = TEMPLATE_FILES[platform];
  const blankPath = path.join(templatesDir, files.blank);
  const examplePath = path.join(templatesDir, files.example);
  const requiredKeys = new Set(['code', 'title', 'category']);
  const platformFields = fields.map(([key, label]) => ({
    key,
    label,
    required: requiredKeys.has(key),
  }));
  return {
    platform,
    platformLabel: meta.label,
    templateFormat: files.format,
    enabled: meta.enabled,
    draftPublishing: meta.draftPublishing,
    templates: {
      blankWorkbookPath: fs.existsSync(blankPath) ? blankPath : '',
      exampleWorkbookPath: fs.existsSync(examplePath) ? examplePath : '',
    },
    fields: platformFields,
    skuSchema: {
      spec: '规格值（必填，如 205/55R16 91V 或 黑色-XL）',
      group: platform === 'pdd' ? '拼单价/团购价（数字字符串，如 458）' : '销售价（数字字符串）',
      single: platform === 'pdd' ? '单买价（须大于等于拼单价，如 498）' : '可选参考单价',
      stock: '库存数量（正整数字符串，如 100）',
      code: '可选 SKU 商家编码',
    },
    imageRules: {
      main: '主图至少 1 张（建议 3~5 张，800x800 以上方图）',
      detail: '详情图至少 1 张（介绍材质、参数、实拍等）',
      skuImage:
        '多规格建议每个 SKU 关联规格图；可通过商品文件夹或 Excel 内嵌图随 import_paths 一并导入',
      folderTip:
        '使用 import_paths 导入整个商品文件夹时，可将主图、详情图与 .xlsx 放在同一目录或按子目录归类，软件会自动识别并绑定图片资产。',
    },
    upsertExample: {
      code: 'DEMO-001',
      title: '示例商品标题 静音耐磨舒适款 现货速发',
      ...(platform === 'douyin' ? { shortTitle: '示例短标题' } : {}),
      category: '乘用车轮胎',
      brand: '示例品牌',
      freight: '全国包邮',
      shipping: '48小时',
      reference: '598',
      templateFormat: files.format,
      skus: [{ spec: '标准款', group: '399', single: '459', stock: '100', code: 'DEMO-001-A' }],
    },
  };
}

const TOOL_DEFINITIONS = [
  {
    name: 'get_listing_guide',
    description:
      '获取通用 Agent 自动上架完整操作指南（SOP）：包含如何发现并分析模板、收集整理商品资料、校验缺漏项、以及调用 MCP 通道自动保存到店铺草稿箱的标准流程。首次接入强烈建议先调用。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_templates',
    description:
      '列出软件内置的所有平台商品上架模板与示例 Excel 文件的本机绝对路径（拼多多/抖店/淘宝），方便 Agent 直接读取分析模板结构或基于模板生成导入表格。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_template_spec',
    description:
      '获取指定平台（pdd/douyin/taobao）的完整商品资料字段规范、必填项、SKU 结构、图片与文件夹整理规则、内置模板路径及 upsert_product JSON 示例。',
    inputSchema: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: ['pdd', 'taobao', 'douyin'],
          description: '目标电商平台，默认 pdd',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_workspace_status',
    description:
      '获取商品运营台当前状态，包括浏览器插件连接状态、是否正在执行任务、本地商品/店铺/任务数量。执行自动上架前建议先调用此工具确认浏览器已连接。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_shops',
    description:
      '列出已配置的电商店铺（拼多多/抖店/淘宝），包含店铺 ID、平台、后台绑定 ID 与是否支持草稿发布。绝不返回密码或 Cookie。',
    inputSchema: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: ['pdd', 'taobao', 'douyin'],
          description: '可选，按平台筛选店铺',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_products',
    description:
      '列出本机商品资料库中的商品及校验状态（是否齐全、缺失字段、SKU 数、主图/详情图数）。',
    inputSchema: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: ['pdd', 'taobao', 'douyin'],
          description: '可选，按目标平台模板筛选',
        },
        query: {
          type: 'string',
          description: '可选，按商品标题或商品编码模糊搜索',
        },
        onlyReady: {
          type: 'boolean',
          description: '可选，仅返回本机校验已通过的商品',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_product',
    description: '获取单个商品的完整资料、SKU 列表与精确校验问题，支持按 productId 或 code 查询。',
    inputSchema: {
      type: 'object',
      properties: {
        productId: { type: 'string', description: '商品 ID' },
        code: { type: 'string', description: '商品编码（与 productId 二选一）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'import_paths',
    description:
      '从本机磁盘直接导入一个或多个 .xlsx 商品表，或导入单个包含 Excel 与图片的商品文件夹；默认解析后直接存入资料库。',
    inputSchema: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: '本地文件或单个文件夹的绝对路径数组',
        },
        autoSave: {
          type: 'boolean',
          description: '是否自动保存到本机商品资料库，默认 true',
        },
      },
      required: ['paths'],
      additionalProperties: false,
    },
  },
  {
    name: 'upsert_product',
    description:
      '新建或更新一条商品资料并保存到本机资料库（按 id 或 code 匹配已有商品并合并字段），返回更新后的商品摘要与剩余缺失项。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '已有商品 ID（更新时可选）' },
        code: { type: 'string', description: '商品编码（必填，同一资料库内唯一）' },
        title: { type: 'string', description: '商品标题' },
        shortTitle: { type: 'string', description: '抖店短标题（可选）' },
        category: { type: 'string', description: '商品类目名称或完整类目路径' },
        brand: { type: 'string', description: '品牌名称' },
        specName: { type: 'string', description: '规格维度名称（如 尺寸 / 颜色）' },
        freight: { type: 'string', description: '运费模板名称' },
        shipping: { type: 'string', description: '发货承诺（如 48小时）' },
        reference: { type: 'string', description: '参考价 / 市场价' },
        discount: { type: 'string', description: '满件折扣（可选）' },
        expectedShop: { type: 'string', description: '目标店铺名称提示（可选）' },
        templateFormat: {
          type: 'string',
          enum: ['v2', 'taobao-v1', 'douyin-v1'],
          description: '模板平台标识：pdd 用 v2，淘宝用 taobao-v1，抖店用 douyin-v1',
        },
        skus: {
          type: 'array',
          description: '规格 SKU 数组',
          items: {
            type: 'object',
            properties: {
              spec: { type: 'string' },
              group: { type: 'string' },
              single: { type: 'string' },
              stock: { type: 'string' },
              code: { type: 'string' },
            },
          },
        },
      },
      required: ['code'],
      additionalProperties: true,
    },
  },
  {
    name: 'save_to_draft',
    description:
      '将指定商品通过已连接的浏览器通道自动填写并保存到目标店铺后台「草稿箱」（绝不直接发布上架，内置串店 ID 核对）。返回创建的任务 ID，可配合 get_tasks 轮询进度与草稿商品编号。',
    inputSchema: {
      type: 'object',
      properties: {
        shopId: { type: 'string', description: '目标店铺 ID（从 list_shops 获取）' },
        productIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: '要保存到草稿箱的商品 ID 列表',
        },
      },
      required: ['shopId', 'productIds'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_tasks',
    description: '查询草稿执行任务列表或指定 taskIds 的实时状态、当前步骤、草稿编号与失败原因。',
    inputSchema: {
      type: 'object',
      properties: {
        taskIds: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，只查询指定的任务 ID',
        },
        limit: {
          type: 'number',
          description: '可选，返回最近多少条记录，默认 20',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'read_shop_listings',
    description:
      '读取指定店铺当前后台的上架/在售商品信息（标题、商品 ID、价格、缩略图、状态）及本机对该店铺的草稿执行记录；支持拼多多、抖店、淘宝。可用于分析竞品/老店上架结构、核对是否已上架或挑选商品入库改款。',
    inputSchema: {
      type: 'object',
      properties: {
        shopId: { type: 'string', description: '目标店铺 ID（从 list_shops 获取）' },
        query: { type: 'string', description: '可选，按商品标题或商品 ID 模糊筛选' },
        limit: {
          type: 'number',
          description: '可选，最多返回多少件在售商品，默认 50，最大 200',
        },
        refresh: {
          type: 'boolean',
          description:
            '是否强制重新从已连接浏览器拉取最新在售列表，默认 true（传 false 可复用刚读取的缓存）',
        },
      },
      required: ['shopId'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_shop_listing_detail',
    description:
      '通过独立隔离的 MCP 通道读取指定店铺单件在售商品的完整详情（完整标题、类目、品牌、全部 SKU 价格与库存、类目属性、主图/详情图数量及缺失项 warnings），支持拼多多、淘宝天猫、抖店；不影响软件桌面采集页。传 saveToLibrary=true 可直接存入本机商品资料库。',
    inputSchema: {
      type: 'object',
      properties: {
        shopId: { type: 'string', description: '目标店铺 ID（从 list_shops 获取）' },
        goodsId: { type: 'string', description: '在售商品 ID（从 read_shop_listings 获取）' },
        saveToLibrary: {
          type: 'boolean',
          description: '是否同时将完整商品资料与图片存入本机商品资料库，默认 false',
        },
      },
      required: ['shopId', 'goodsId'],
      additionalProperties: false,
    },
  },
  {
    name: 'import_shop_listings_to_library',
    description:
      '将指定店铺在售列表中的部分商品（需先调用 read_shop_listings 读取列表）完整拉取并存入本机商品资料库（含标题、SKU、主图、详情图），方便后续修改或跨店存草稿。目前支持拼多多店铺。',
    inputSchema: {
      type: 'object',
      properties: {
        shopId: { type: 'string', description: '来源店铺 ID' },
        goodsIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: '要拉入资料库的商品 goodsId 列表（一次最多 50 件）',
        },
      },
      required: ['shopId', 'goodsIds'],
      additionalProperties: false,
    },
  },
  {
    name: 'stop_tasks',
    description: '安全暂停/停止当前正在运行的自动保存草稿任务。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
];

function generateToken() {
  return `gw_${randomBytes(24).toString('hex')}`;
}

function safeTokenEqual(actual: string, expected: string): boolean {
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体超过大小限制'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('无效的 JSON 请求体'));
      }
    });
    req.on('error', reject);
  });
}

function writeJson(res: ServerResponse, status: number, payload: unknown) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export class LocalMcpServer {
  private server: Server | null = null;
  private config: StoredMcpConfig;
  private running = false;
  private lastError = '';

  constructor(private runtime: McpRuntime) {
    const saved = runtime.loadConfig();
    if (
      saved &&
      saved.token &&
      Number.isInteger(saved.port) &&
      saved.port >= 1024 &&
      saved.port <= 65535
    ) {
      this.config = saved;
    } else {
      this.config = {
        enabled: false,
        port: DEFAULT_PORT,
        token: generateToken(),
      };
      runtime.saveConfig(this.config);
    }
  }

  status(): McpStatus {
    return {
      enabled: this.config.enabled,
      running: this.running,
      port: this.config.port,
      url: `http://127.0.0.1:${this.config.port}/mcp`,
      token: this.config.token,
      toolCount: TOOL_DEFINITIONS.length,
      error: this.lastError || undefined,
    };
  }

  async init(): Promise<McpStatus> {
    if (this.config.enabled) {
      await this.start();
    }
    return this.status();
  }

  async update(patch: Partial<McpConfig> & { rotateToken?: boolean }): Promise<McpStatus> {
    const nextPort =
      typeof patch.port === 'number' &&
      Number.isInteger(patch.port) &&
      patch.port >= 1024 &&
      patch.port <= 65535
        ? patch.port
        : this.config.port;
    const nextEnabled = typeof patch.enabled === 'boolean' ? patch.enabled : this.config.enabled;
    const nextToken = patch.rotateToken ? generateToken() : this.config.token;
    const portChanged = nextPort !== this.config.port;
    this.config = { enabled: nextEnabled, port: nextPort, token: nextToken };
    this.runtime.saveConfig(this.config);

    if (!nextEnabled) {
      await this.stop();
    } else if (!this.running || portChanged) {
      await this.stop();
      await this.start();
    }
    return this.status();
  }

  async start(): Promise<void> {
    if (this.running && this.server) return;
    this.lastError = '';
    const srv = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        srv.once('error', reject);
        srv.listen(this.config.port, '127.0.0.1', () => {
          srv.removeListener('error', reject);
          resolve();
        });
      });
      this.server = srv;
      this.running = true;
    } catch (error) {
      this.running = false;
      this.server = null;
      const code = (error as NodeJS.ErrnoException)?.code;
      this.lastError =
        code === 'EADDRINUSE'
          ? `端口 ${this.config.port} 已被占用，请更换其他端口`
          : error instanceof Error
            ? error.message
            : '本地 MCP 服务启动失败';
    }
  }

  async stop(): Promise<void> {
    if (!this.server) {
      this.running = false;
      return;
    }
    const srv = this.server;
    this.server = null;
    this.running = false;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  private isAllowedHost(req: IncomingMessage): boolean {
    const host = String(req.headers.host || '')
      .trim()
      .toLowerCase();
    if (!host) return false;
    return (
      host === `127.0.0.1:${this.config.port}` ||
      host === `localhost:${this.config.port}` ||
      host === `[::1]:${this.config.port}`
    );
  }

  private isAuthorized(req: IncomingMessage): boolean {
    const auth = String(req.headers.authorization || '').trim();
    if (!auth.startsWith('Bearer ')) return false;
    return safeTokenEqual(auth.slice(7).trim(), this.config.token);
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse) {
    if (!this.isAllowedHost(req)) {
      writeJson(res, 403, { error: 'Forbidden Host' });
      return;
    }

    const urlPath = (req.url || '/').split('?')[0];

    if (req.method === 'GET' && urlPath === '/health') {
      writeJson(res, 200, {
        ok: true,
        service: 'goods-workspace-mcp',
        version: this.runtime.version,
        tools: TOOL_DEFINITIONS.length,
      });
      return;
    }

    if (urlPath !== '/mcp') {
      writeJson(res, 404, { error: 'Not Found' });
      return;
    }

    if (!this.isAuthorized(req)) {
      writeJson(res, 401, {
        jsonrpc: '2.0',
        error: { code: -32001, message: '未授权：请提供正确的 Bearer Token' },
      });
      return;
    }

    if (req.method === 'DELETE') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET') {
      writeJson(res, 405, { error: '请使用 POST /mcp 发送 JSON-RPC 请求' });
      return;
    }

    if (req.method !== 'POST') {
      writeJson(res, 405, { error: 'Method Not Allowed' });
      return;
    }

    let body: JsonRpcRequest;
    try {
      body = (await readJsonBody(req)) as JsonRpcRequest;
    } catch (error) {
      writeJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32700,
          message: error instanceof Error ? error.message : 'JSON 解析失败',
        },
      });
      return;
    }

    const id = body.id ?? null;
    const method = body.method || '';

    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      res.writeHead(202);
      res.end();
      return;
    }

    try {
      if (method === 'initialize') {
        const clientVersion =
          typeof body.params?.protocolVersion === 'string'
            ? body.params.protocolVersion
            : PROTOCOL_VERSION;
        writeJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: clientVersion,
            capabilities: { tools: {}, prompts: {} },
            serverInfo: {
              name: 'goods-workspace',
              version: this.runtime.version,
            },
            instructions: LISTING_SOP_TEXT,
          },
        });
        return;
      }

      if (method === 'ping') {
        writeJson(res, 200, { jsonrpc: '2.0', id, result: {} });
        return;
      }

      if (method === 'prompts/list') {
        writeJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            prompts: [
              {
                name: 'auto_listing_workflow',
                description:
                  '通用电商自动上架工作流：分析平台模板、收集整理商品资料、本机校验并借用 MCP 通道自动保存至店铺草稿箱。',
                arguments: [
                  {
                    name: 'platform',
                    description: '目标平台（pdd / douyin / taobao），可选',
                    required: false,
                  },
                ],
              },
            ],
          },
        });
        return;
      }

      if (method === 'prompts/get') {
        const promptName = typeof body.params?.name === 'string' ? body.params.name : '';
        if (promptName !== 'auto_listing_workflow') {
          writeJson(res, 200, {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `未知 Prompt：${promptName}` },
          });
          return;
        }
        const rawPlatform = (body.params?.arguments as Record<string, unknown> | undefined)
          ?.platform;
        const platformHint =
          typeof rawPlatform === 'string' && rawPlatform.trim()
            ? `\n\n本次优先面向平台：${normalizePlatform(rawPlatform)}，请先调用 get_template_spec(platform="${normalizePlatform(rawPlatform)}") 获取该平台规范。`
            : '';
        writeJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            description: '通用电商自动上架工作流指南',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `${LISTING_SOP_TEXT}${platformHint}`,
                },
              },
            ],
          },
        });
        return;
      }

      if (method === 'tools/list') {
        writeJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: { tools: TOOL_DEFINITIONS },
        });
        return;
      }

      if (method === 'tools/call') {
        const toolName = typeof body.params?.name === 'string' ? body.params.name : '';
        const args =
          body.params?.arguments && typeof body.params.arguments === 'object'
            ? (body.params.arguments as Record<string, unknown>)
            : {};
        try {
          const data = await this.callTool(toolName, args);
          writeJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              structuredContent: data,
            },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          writeJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [{ type: 'text', text: message }],
            },
          });
        }
        return;
      }

      writeJson(res, 200, {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `不支持的 MCP 方法：${method}` },
      });
    } catch (error) {
      writeJson(res, 500, {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : '内部错误',
        },
      });
    }
  }

  private async callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    switch (name) {
      case 'get_listing_guide': {
        return {
          guide: LISTING_SOP_TEXT,
          templatesDir: this.runtime.templatesDir,
          safetyRules: [
            '仅保存至店铺后台草稿箱，绝不直接发布上架',
            '必须显式指定 shopId，并由软件执行串店 ID 核对',
            '凭据与 Cookie 由桌面端与浏览器扩展托管，绝不外泄',
          ],
          recommendedSequence: [
            'get_workspace_status',
            'list_shops',
            'list_templates',
            'get_template_spec',
            'import_paths / upsert_product',
            'save_to_draft',
            'get_tasks',
          ],
        };
      }

      case 'list_templates': {
        const platforms: PlatformId[] = ['pdd', 'douyin', 'taobao'];
        const templates = platforms.map((platform) => {
          const meta = platformMeta(platform);
          const files = TEMPLATE_FILES[platform];
          const blankPath = path.join(this.runtime.templatesDir, files.blank);
          const examplePath = path.join(this.runtime.templatesDir, files.example);
          return {
            platform,
            platformLabel: meta.label,
            templateFormat: files.format,
            enabled: meta.enabled,
            draftPublishing: meta.draftPublishing,
            blankWorkbookPath: fs.existsSync(blankPath) ? blankPath : '',
            exampleWorkbookPath: fs.existsSync(examplePath) ? examplePath : '',
          };
        });
        const extraFiles = fs.existsSync(this.runtime.templatesDir)
          ? fs
              .readdirSync(this.runtime.templatesDir)
              .filter((f) => f.toLowerCase().endsWith('.xlsx'))
              .map((f) => path.join(this.runtime.templatesDir, f))
          : [];
        return {
          templatesDir: this.runtime.templatesDir,
          templates,
          allWorkbookPaths: extraFiles,
        };
      }

      case 'get_template_spec': {
        const platform = normalizePlatform(args.platform);
        return buildTemplateSpec(platform, this.runtime.templatesDir);
      }

      case 'get_workspace_status': {
        const browser = await this.runtime.browserConnection();
        const products = this.runtime.listProducts();
        const shops = this.runtime.listShops();
        const tasks = this.runtime.listTasks();
        return {
          version: this.runtime.version,
          browserConnected: browser.state === 'ready',
          browserState: browser.state,
          browserMessage: browser.message,
          runnerActive: this.runtime.isRunnerActive(),
          counts: {
            products: products.length,
            shops: shops.length,
            tasks: tasks.length,
          },
        };
      }

      case 'list_shops': {
        const filterPlatform =
          typeof args.platform === 'string' ? normalizePlatform(args.platform) : null;
        const shops = this.runtime
          .listShops()
          .map(summarizeShop)
          .filter((shop) => (!filterPlatform ? true : shop.platform === filterPlatform));
        return { shops, total: shops.length };
      }

      case 'list_products': {
        const filterPlatform =
          typeof args.platform === 'string' ? normalizePlatform(args.platform) : null;
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const onlyReady = args.onlyReady === true;
        const products = this.runtime
          .listProducts()
          .map(summarizeProduct)
          .filter((item) => {
            if (filterPlatform && item.platform !== filterPlatform) return false;
            if (onlyReady && !item.complete) return false;
            if (
              query &&
              !item.title.toLowerCase().includes(query) &&
              !item.code.toLowerCase().includes(query)
            ) {
              return false;
            }
            return true;
          });
        return { products, total: products.length };
      }

      case 'get_product': {
        const id = typeof args.productId === 'string' ? args.productId.trim() : '';
        const code = typeof args.code === 'string' ? args.code.trim() : '';
        if (!id && !code) throw new Error('请提供 productId 或 code');
        const found = this.runtime
          .listProducts()
          .find((item) => (id ? item.id === id : item.code === code));
        if (!found) throw new Error('未找到对应的商品资料');
        return {
          summary: summarizeProduct(found),
          product: found,
        };
      }

      case 'import_paths': {
        const raw = Array.isArray(args.paths)
          ? args.paths.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
          : [];
        if (!raw.length) throw new Error('请至少提供一个本地文件路径或文件夹路径');
        const autoSave = args.autoSave !== false;
        const result = await this.runtime.importPaths(raw, autoSave);
        return {
          saved: result.saved,
          count: result.products.length,
          warnings: result.warnings,
          products: result.products.map(summarizeProduct),
        };
      }

      case 'upsert_product': {
        const saved = await this.runtime.upsertProduct(args);
        return {
          saved: true,
          summary: summarizeProduct(saved),
        };
      }

      case 'save_to_draft': {
        const shopId = typeof args.shopId === 'string' ? args.shopId.trim() : '';
        const productIds = Array.isArray(args.productIds)
          ? args.productIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          : [];
        if (!shopId) throw new Error('请提供目标 shopId');
        if (!productIds.length) throw new Error('请提供至少一个 productIds');
        const result = await this.runtime.prepareAndRunDrafts({ shopId, productIds });
        return {
          started: true,
          taskIds: result.taskIds,
          tasks: result.tasks.map(summarizeTask),
        };
      }

      case 'get_tasks': {
        const filterIds = Array.isArray(args.taskIds)
          ? new Set(args.taskIds.filter((id): id is string => typeof id === 'string'))
          : null;
        const limit =
          typeof args.limit === 'number' && args.limit > 0
            ? Math.min(100, Math.floor(args.limit))
            : 20;
        let tasks = this.runtime.listTasks();
        if (filterIds && filterIds.size > 0) {
          tasks = tasks.filter((t) => filterIds.has(t.id));
        } else {
          tasks = tasks.slice(0, limit);
        }
        return {
          runnerActive: this.runtime.isRunnerActive(),
          tasks: tasks.map(summarizeTask),
        };
      }

      case 'read_shop_listings': {
        const shopId = typeof args.shopId === 'string' ? args.shopId.trim() : '';
        if (!shopId) throw new Error('请提供目标 shopId');
        const shop = this.runtime.listShops().find((s) => s.id === shopId);
        if (!shop) throw new Error(`未找到目标店铺：${shopId}`);
        const refresh = args.refresh !== false;
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const limit =
          typeof args.limit === 'number' && args.limit > 0
            ? Math.min(200, Math.floor(args.limit))
            : 50;
        const state = await this.runtime.readShopListings({ shopId, refresh });
        const allGoods = Array.isArray(state.goods) ? state.goods : [];
        const filtered = query
          ? allGoods.filter(
              (g) =>
                String(g.title || '')
                  .toLowerCase()
                  .includes(query) ||
                String(g.goodsId || '')
                  .toLowerCase()
                  .includes(query),
            )
          : allGoods;
        const localDraftHistory = this.runtime
          .listTasks()
          .filter((t) => t.shopId === shopId)
          .slice(0, 20)
          .map(summarizeTask);
        return {
          shop: summarizeShop(shop),
          status: state.status,
          message: state.message || '',
          completeList: state.completeList,
          totalOnline: allGoods.length,
          matchedCount: filtered.length,
          returnedCount: Math.min(filtered.length, limit),
          goods: filtered.slice(0, limit).map((g) => ({
            goodsId: g.goodsId,
            title: g.title,
            price: g.price || '',
            thumbnail: g.thumbnail || '',
            status: g.status || 'listed',
            message: g.message || '',
          })),
          localDraftHistory,
          hint: '列表接口仅包含基础摘要（标题/价格/商品ID）；如需某件商品的完整 SKU、类目、品牌、类目属性与图片，请调用 read_shop_listing_detail(shopId, goodsId)。',
        };
      }

      case 'read_shop_listing_detail': {
        const shopId = typeof args.shopId === 'string' ? args.shopId.trim() : '';
        const goodsId = typeof args.goodsId === 'string' ? args.goodsId.trim() : '';
        if (!shopId) throw new Error('请提供目标 shopId');
        if (!goodsId) throw new Error('请提供目标 goodsId');
        const saveToLibrary = args.saveToLibrary === true;
        const { product, warnings, savedToLibrary } = await this.runtime.readShopListingDetail({
          shopId,
          goodsId,
          saveToLibrary,
        });
        return {
          savedToLibrary,
          warnings,
          summary: summarizeProduct(product),
          product: {
            id: product.id,
            code: product.code,
            outerId: product.outerId || '',
            title: product.title,
            shortTitle: product.shortTitle || '',
            category: product.category,
            brand: product.brand,
            freight: product.freight,
            shipping: product.shipping,
            reference: product.reference,
            templateFormat: product.templateFormat || '',
            attributes: product.attributes || [],
            skus: product.skus || [],
            mainImages: product.main || [],
            detailImages: product.detail || [],
            taobao: product.taobao || null,
          },
        };
      }

      case 'import_shop_listings_to_library': {
        const shopId = typeof args.shopId === 'string' ? args.shopId.trim() : '';
        const goodsIds = Array.isArray(args.goodsIds)
          ? args.goodsIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '')
          : [];
        if (!shopId) throw new Error('请提供来源 shopId');
        if (!goodsIds.length || goodsIds.length > 50) {
          throw new Error('请提供 1 至 50 个有效的 goodsIds');
        }
        const state = await this.runtime.importShopListingsToLibrary({ shopId, goodsIds });
        const idSet = new Set(goodsIds);
        const importedProducts = this.runtime
          .listProducts()
          .filter(
            (p) => p.collectionSource?.shopId === shopId && idSet.has(p.collectionSource.goodsId),
          )
          .map(summarizeProduct);
        return {
          status: state.status,
          message: state.message || '',
          completed: state.completed,
          total: state.total,
          importedCount: importedProducts.length,
          products: importedProducts,
        };
      }

      case 'stop_tasks': {
        await this.runtime.stopTasks();
        return { stopped: true, runnerActive: this.runtime.isRunnerActive() };
      }

      default:
        throw new Error(`未知工具：${name}`);
    }
  }
}
