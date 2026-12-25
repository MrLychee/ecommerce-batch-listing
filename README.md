<p align="center">
  <a href="https://xxm222.github.io/ecommerce-batch-listing/"><img src="docs/assets/goods-workspace.svg" width="100%" alt="电商批量上架助手 · Goods Workspace · 整理一次商品资料，按店批量保存草稿"></a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Apache-2.0 License" src="https://img.shields.io/badge/License-Apache--2.0-315ED8"></a>
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases/latest"><img alt="最新正式版" src="https://img.shields.io/github/v/release/XXm222/ecommerce-batch-listing?label=Release&amp;color=315ED8"></a>
  <a href="https://github.com/XXm222/ecommerce-batch-listing/actions/workflows/ci.yml"><img alt="主分支构建与测试" src="https://img.shields.io/github/actions/workflow/status/XXm222/ecommerce-batch-listing/ci.yml?branch=main&amp;label=CI"></a>
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases"><img alt="发布附件累计下载次数" src="https://img.shields.io/github/downloads/XXm222/ecommerce-batch-listing/total?color=315ED8&amp;label=Downloads"></a>
</p>

<p align="center">
  <a href="https://xxm222.github.io/ecommerce-batch-listing/">官网</a> · <a href="#核心能力">核心能力</a> · <a href="#平台与功能">平台模板</a> · <a href="#第一次保存草稿">上手指南</a> · <a href="#集成与开发">MCP 与开发</a> · <a href="#请作者喝杯咖啡">请喝咖啡</a> · <a href="#开源许可与类目适配服务">免费商用与类目适配</a> · <a href="https://github.com/XXm222/shop-pulse">姐妹项目 ShopPulse ↗</a>
</p>

**电商批量上架助手**支持拼多多、淘宝 / 天猫和抖店。原 Pro 商业版与标准版现已**全面合并至本仓库**，基于 **Apache-2.0 协议开源并免费商用**：内置原生 **AI 生图工作台**、**新类目自适配 Agent（按需介入 + 本地规则沉淀）**、**比特浏览器免扩展多店并发（1–10 店）**、**多店差异化一键防重**、**在售采集与跨平台复制**，以及 **23 个全链路 MCP 工具**。**所有自动化任务均只保存到草稿箱，正式发布由你在商家后台确认。**

<p align="center">
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases/download/v0.2.2/GoodsWorkspace-0.2.2-win-x64.exe"><img src="docs/assets/download-windows.svg" alt="下载 Windows x64 安装包" width="152"></a>
  &nbsp;
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases/download/v0.2.2/GoodsWorkspace-0.2.2-mac-arm64.dmg"><img src="docs/assets/download-macos.svg" alt="下载 macOS Apple 芯片安装包" width="152"></a>
</p>

<p align="center">
  最新正式版 <a href="https://github.com/XXm222/ecommerce-batch-listing/releases/tag/v0.2.2">v0.2.2</a> · <a href="https://github.com/XXm222/ecommerce-batch-listing/releases/download/v0.2.2/SHA256SUMS.txt">SHA-256 校验值</a> · <a href="CHANGELOG.md">更新记录</a>
</p>

<p align="center"><sub>遵循 <a href="LICENSE">Apache-2.0</a> 开源协议 · <strong>商用免费</strong>（v0.2.0 已内置全部原 Pro 能力） · <strong>二次分发须在 <a href="NOTICE">NOTICE</a> 中写明本项目出处</strong> · 特定类目代适配按服务收费</sub></p>

> [!TIP]
> **同系列开源项目推荐 · [ShopPulse（多平台电商经营监控 + 客服聊天自动质检）](https://github.com/XXm222/shop-pulse)**
>
> 批量上架只是第一步，铺完货后的日常盯盘与客服复盘可以用 **[ShopPulse](https://github.com/XXm222/shop-pulse)**：已适配拼多多、淘宝/天猫、抖店、京东，内置本地指纹浏览器多店定时采集器、客服聊天自动质检与只读 MCP，纯 SQLite + Docker 开箱即用，**MIT 开源免费商用**，欢迎 Star 支持！

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/preview-still.webp">
  <img src="docs/assets/listing-preview.webp" width="100%" alt="电商批量上架助手桌面演示。查看三平台商品列表、选择目标平台、更换主图并逐项核对规格价格。">
</picture>
<p align="center"><sub>桌面演示 · 使用虚构商品数据 · <a href="docs/assets/preview-still.webp">查看静态大图</a></sub></p>

## 核心能力

本仓库已包含全部核心能力，不再区分开源版与 Pro 版，个人自营与企业团队均可免费商用：

### 1. 比特浏览器免扩展直连与多店并发上新

- **免扩展零配置直连**：自动连接本机比特浏览器本地 API（`http://127.0.0.1:54345`），在「店铺管理」一键拉取 Chrome 内核环境窗口并绑定至各店铺，不再依赖手动安装与维护 Chrome 扩展（系统浏览器扩展模式仍保留为兼容兜底）。
- **多店铺真并发调度**：按比特窗口通道隔离调度，支持同时为 **1–10 家店铺**并发保存草稿（设置中可调并发上限，默认 3 并发），内置启动交错防拥堵、同店严格串行与单店失败互不干扰机制。
- **多店进度视图**：选店弹窗支持多选并发启动，并在「商品执行进度」中清晰展示各店铺的保存进度与结果。

### 2. 多店同时上新 · 一键防重与差异化调价

- **按需展开、不改原资料**：勾选 2 家及以上店铺并发上新时，自动弹出「差异化调价与防同质化」卡片；规则仅作用于本次任务快照，绝不污染本机商品库原价与原图。
- **一键防重**：保留 1 号店原资料，为 2 / 3 / … 号店自动错峰分配主图轮换 / 副图重排与 `S2-` / `S3-` SKU 编码前缀。
- **按店精细化微调**：支持按店铺独立配置涨跌比例（`%`）或固定加减金额、价格尾数（整元 / `.9` / `.8` / `.99`）、主图重排策略、SKU 编码前缀及标题前后缀（超长自动截断符合 60 字符权重限制）。

### 3. 原生桌面端「AI 生图工作台」（BYOK 自带模型）

- **3 步出图 → 一键选店上架**：同时勾选拼多多 / 淘宝 / 抖店，拖入 1–5 张商品实拍参考图（或直接从商品库选品），写一段产品说明即可自动生成各平台合规标题、主图与详情图。
- **6 套内置电商分镜模板**：通用爆款、家居百货、3C 数码、美妆医药、服饰鞋包、食品冲饮，默认按产品说明自动识别品类模板，也可手动切换并自定义主图（1–10 张）、详情图（0–20 张）及淘宝 3:4 主图 / 白底图 / 卖点图。
- **4 种主流协议（BYOK，软件不抽成）**：支持 OpenAI 兼容、Gemini / Nano Banana 原生、火山引擎方舟即梦 Seedream、阿里云百炼通义万相 DashScope；API Key 经系统 `safeStorage` 加密存于本机。
- **自动合规裁切压缩**：出图后由 Electron `nativeImage` 自动居中裁切与 `<3MB` 压缩，直接满足各平台尺寸与体积要求，确认后一键入库并唤起多店选店弹窗。

### 4. 内置「新类目自适配 Agent」（按需介入 · 沉淀本地 JSON 规则）

- **平时零 AI 消耗，仅遇新类目按需介入**：脚本负责读取三平台实时后台类目属性（拼多多模板、抖店 Schema、淘宝发品页下拉可选项），Agent 不直接操控浏览器；只有在首次遇到未适配新类目、平台属性改版或新同义词时介入一次，产出声明式 JSON 类目规则（字段映射、选项同义词、标题/规格正则提取、保守默认值）。
- **三态安全治理（候选规则 → 验证通过 → 正式启用）**：
  - **候选规则**：仅本次任务试用，草稿保存验证成功前**绝不复用**，也不覆盖已正式启用的线上规则；
  - **验证通过**：真实草稿保存并读回成功后自动晋升，可在「设置 → 新类目自适配 Agent」展开查看规则明细，人工核对后一键**正式启用**（也支持按需开启验证后自动启用）；
  - **正式启用**：后续同类目商品全程走本机确定性引擎，**0 Token、0 延迟**直接执行。
- **双重防瞎填护栏**：硬拦截 3C 认证/品牌/许可证/保质期/成分等合规敏感字段，以及颜色/材质/接口/尺寸/型号/肯定性功能宣称等单品普通属性进入类目默认值。
- **规则可导出/导入共享**：沉淀的规则为纯 JSON（不含账号、Cookie 或密钥），支持在设置中一键导出或导入社区共享规则，免 AI 复用。

### 5. 全链路本机 MCP 服务（23 个工具）

在「设置 → 连接与环境 → MCP 通道」开启本机 Streamable HTTP MCP 服务（`127.0.0.1:19527/mcp`，Bearer 独立密钥鉴权）后，Claude Desktop、Cursor、OpenClaw 等外部 AI Agent 可在不接触明文 API Key 与店铺密码的前提下，串联 **AI 生图 → 审图 → 入库 → 在售采集 → 多店保存草稿** 完整流程。

<details>
<summary><strong>查看全量 23 个 MCP 工具分类</strong></summary>

- **基础资料、采集与草稿（15 个）**：工作台状态、店铺列表、模板列表与规范（`get_template_spec`）、在售商品列表与详情采集（`read_shop_listings` / `read_shop_listing_detail`）、导入与增改商品（`import_paths` / `upsert_product` / `list_products`）、保存草稿（`save_to_draft`）与任务查询（`get_tasks`）等。
- **AI 生图与审图入库（8 个）**：`ai_image_list_providers`、`ai_image_import_references`、`ai_image_generate_titles`、`ai_image_plan_slots`、`ai_image_generate_slot`、`ai_image_generate_batch`、`ai_image_preview_asset`、`ai_image_commit_product`。

完整实现见 [electron/mcp-server.ts](electron/mcp-server.ts)。

</details>

## 请作者喝杯咖啡

如果 **电商批量上架助手** 帮你的店铺省下了大量做图、整理规格和逐店铺货的时间，欢迎点个 **Star ⭐**，也可以请作者喝杯咖啡，支持项目持续维护与适配更多平台和类目：

<p align="center">
  <img src="docs/assets/alipay-coffee.jpg" width="210" alt="支付宝赞赏码 · 请作者喝杯咖啡">
  <br>
  <sub>打开支付宝扫一扫，请作者喝杯咖啡 ☕（完全自愿，感谢支持！）</sub>
</p>

<a name="类目覆盖现状"></a>

## 平台与功能

下表列出已在真实店铺验证的草稿范围。软件坚持**只对真店跑通的类目宣称可用**，遇到未覆盖类目会明确停止并给出原因，绝不盲填。

| 平台 | 已验证可保存草稿 | 使用前请确认 | Excel 资料 |
| --- | --- | --- | --- |
| **拼多多** | 普通商品，含文本与下拉类目属性 | 核对拼单价与单买价。需要绑定类目属性的规格模板仍待适配 | [模板](resources/templates/商品资料模板.xlsx) · [示例](resources/templates/商品资料示例.xlsx) |
| **淘宝 / 天猫** | 常规单规格、双维度多规格及乘用车轮胎等标准类目（兼容 C 店与天猫） | 可填 3:4 主图、白底图、卖点图和视频 ID。复杂类目请先确认 | [模板](resources/templates/淘宝商品资料模板.xlsx) · [示例](resources/templates/淘宝商品资料示例.xlsx) |
| **抖店** | 乘用车轮胎，已核对 24 项属性，其中 14 项必填 | 非乘用车轮胎和手机数据线仅完成部分配置，尚未验证草稿 | [模板](resources/templates/抖店商品资料模板.xlsx) · [示例](resources/templates/抖店商品资料示例.xlsx) |

<details>
<summary><strong>已有在售商品，如何复用图片和规格？</strong></summary>

打开「店铺商品采集」，选择自己的来源店铺，勾选 1–50 件商品。单件导出为 Excel，多件打包为 ZIP。

- **拼多多**可直接选择「存入资料库」。再次采集同一件商品时，保留已有的本地修改。
- **淘宝 / 天猫、抖店**支持导出含图 Excel 后在「商品资料」导入，也可通过 MCP 的 `read_shop_listing_detail` 一键入库。
- 在「商品资料」中支持跨平台复制独立资料（保留图片和规格，清空原平台店铺绑定）以及「批量导出资料」交给同事复用。

</details>

<details>
<summary><strong>怎样确认自己的类目能否使用？</strong></summary>

先确认店铺已开通目标类目。常规新类目可在「设置 → 新类目自适配 Agent」中配置 OpenAI 兼容模型（支持 DeepSeek、通义千问、Kimi、本机 Ollama 等），首次保存草稿时自动生成候选属性规则并按「验证通过 → 正式启用」沉淀复用；抖店也可在「商品资料 → 模板下载 → 按类目导出属性清单」中查看具体类目的必填项、选项和单位。

建议用一件有代表性的商品验证完整流程。对于涉及特殊规格控件、多维 SKU 或特种资质流程的复杂类目，有技术能力的用户可以参照源码**自行免费适配**；如果不方便自行开发、希望由我们代为适配并真店跑通，见文末[类目适配服务](#开源许可与类目适配服务)。

</details>

## 第一次保存草稿

安装前可在[发布页](https://github.com/XXm222/ecommerce-batch-listing/releases/latest)核对文件名与校验值。当前 Windows x64 安装包未签名，macOS 安装包适用于 Apple 芯片（临时签名，首次打开可在「系统设置 → 隐私与安全性」放行）。

1. **准备商品。** 可通过「商品资料 → 模板下载」准备 Excel，或在「AI 生图」直接上传实拍参考图生成套图，或从「店铺商品采集」复用自家在售商品。
2. **导入并检查。** 点击「上传 Excel」或「选择文件夹」。核对主图顺序、规格图、价格和库存，点击「保存商品资料」。这一步只写入本机 SQLite 资料库。
3. **核对店铺。** 推荐启动本机比特浏览器并在「店铺管理」绑定各店铺对应的 Chrome 窗口（也可在「设置 → 连接与环境」按教程使用系统浏览器扩展兼容模式），并完成登录核对。抖店需绑定后台店铺编号。
4. **保存草稿。** 勾选商品，点击「选择店铺」（可多选并发并开启一键防重），确认目标店铺后点击「开始填写并保存草稿」。在「执行记录」查看结果，再到商家后台复核并正式发布。

> [!TIP]
> 界面显示「本机检查通过」时，平台仍会校验类目和店铺权限。如果结果显示「待核对」，请先在对应店铺的草稿箱查找，避免重复提交。

[查看使用文档](项目文档/README.md) · [报告问题](https://github.com/XXm222/ecommerce-batch-listing/issues/new) · [查看已知问题](https://github.com/XXm222/ecommerce-batch-listing/issues)

## 集成与开发

<details>
<summary><strong>通过 MCP 接入 AI 助手</strong></summary>

在「设置 → 连接与环境 → MCP 通道」启用服务，点击「复制配置」，将配置添加到支持 MCP 的客户端。配置包含访问密钥，请勿公开分享。

首次接入时，建议先用只读任务确认配置是否生效：

> 查看淘宝商品模板，列出必填字段和图片要求。不要修改资料或保存草稿。

支持调用 `get_template_spec` 读取模板规范、`ai_image_plan_slots` / `ai_image_generate_batch` 生成合规商品图、`ai_image_commit_product` / `upsert_product` 入库、`save_to_draft` 保存草稿，以及 `get_tasks` 查询结果。

</details>

<details>
<summary><strong>本地开发、测试与构建</strong></summary>

桌面端使用 Electron、React、TypeScript 和 Vite，本机资料库使用 SQLite（sql.js）。开发环境与 [CI](.github/workflows/ci.yml) 使用 Node.js 24.19.0 和 pnpm 11.19.0。

```bash
git clone https://github.com/XXm222/ecommerce-batch-listing.git
cd ecommerce-batch-listing
pnpm install --frozen-lockfile
node node_modules/electron/install.js
pnpm dev
```

`pnpm dev` 同时启动 Vite 和 Electron。可用 `GOODS_WORKSPACE_DATA_DIR` 指定独立的测试资料目录。

```bash
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

</details>

## 开源许可与类目适配服务

- **免费商用（Apache-2.0）**：本项目全部代码与功能均按 [Apache License 2.0](LICENSE) 开源，**个人自营网店、企业多店运营及团队内部部署均可免费商用**，无需购买软件商业授权。
- **类目适配说明**：
  - **自行适配免费**：有研发或动手能力的用户可自由修改源码、自行适配任意平台或叶子类目，我们不收取任何费用，也欢迎提交 PR 共建。
  - **代做类目适配收费**：不同平台与叶子类目的必填属性、规格模板差异较大；如果你没有技术团队，希望由我们协助完成特定平台/类目/店铺流程的专项适配与真店联调，请通过下方联系方式沟通需求与报价。
- **二次分发须注明出处**：依据 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)，无论是否修改、是否用于商业用途，**二次分发源码、重新打包安装包或发布衍生项目时，均必须清楚写明原项目名称与仓库地址**（`电商批量上架助手 / 商品运营台项目 · https://github.com/XXm222/ecommerce-batch-listing`），随附完整的 `LICENSE` 与 `NOTICE` 文件，并在改动文件中标明修改说明。

如需**收费类目适配**或专项店铺流程定制，联系时请说明**经营平台、具体类目路径和规格示例**：

<p align="center">
  <a href="https://xxm222.github.io/ecommerce-batch-listing/#contact"><img src="docs/assets/contact-wechat.png" width="144" alt="微信咨询二维码一"></a>
  &nbsp;&nbsp;
  <a href="https://xxm222.github.io/ecommerce-batch-listing/#contact"><img src="docs/assets/wechat-secondary.png" width="144" alt="微信咨询二维码二"></a>
  <br>
  <sub>任选一个二维码，用微信扫码，备注「上架助手 · 类目适配」</sub><br>
  <a href="mailto:suhmyh@foxmail.com">suhmyh@foxmail.com</a> · <a href="https://xxm222.github.io/ecommerce-batch-listing/#contact">咨询类目适配服务</a>
</p>

## 同系列开源项目

- **[ShopPulse](https://github.com/XXm222/shop-pulse)**（MIT 开源免费）：多平台电商经营监控与客服质检平台，已适配拼多多、淘宝 / 天猫、抖店、京东，含本地指纹浏览器多店定时采集器、客服聊天自动质检与只读 MCP，纯 SQLite + Docker 开箱即用。

第三方依赖与浏览器组件适用各自许可。详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。
