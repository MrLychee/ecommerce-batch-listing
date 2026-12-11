<p align="center">
  <img src="docs/assets/listing-cover.webp" width="100%" alt="电商批量上架助手 · 从 Excel 到多店铺商品草稿">
</p>

**源码公开，经营性使用须事先取得书面商业授权。** 个人经营自己的网店、企业内部批量上架、为客户代运营或代上架都属于经营性使用。公开许可允许的用途见 [PolyForm Noncommercial 1.0.0](LICENSE) 和 [许可声明](NOTICE)。

[申请商业授权](https://github.com/XXm222/ecommerce-batch-listing/issues/new) · [团队版商业使用许可合同（模板）](COMMERCIAL.md)

Required Notice: Copyright (c) 2026 商品运营台项目 (https://github.com/XXm222/ecommerce-batch-listing)

<p align="center">
  <strong>拼多多、淘宝、抖音电商（抖店）已适配　·　京麦待开发</strong>
</p>

<p align="center">
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases/latest"><img alt="最新正式版" src="https://img.shields.io/github/v/release/XXm222/ecommerce-batch-listing?label=Release&amp;labelColor=24304b&amp;color=304bb5"></a>
  <a href="https://github.com/XXm222/ecommerce-batch-listing/stargazers"><img alt="GitHub 当前 Star 数" src="https://img.shields.io/github/stars/XXm222/ecommerce-batch-listing?style=flat&amp;label=Stars&amp;labelColor=24304b&amp;color=3751bd"></a>
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases"><img alt="GitHub Release 附件累计下载次数" src="https://img.shields.io/github/downloads/XXm222/ecommerce-batch-listing/total?label=Downloads&amp;labelColor=24304b&amp;color=425ba8"></a>
</p>

<p align="center">
  <strong><a href="https://github.com/XXm222/ecommerce-batch-listing/releases/download/v0.1.70/GoodsWorkspace-0.1.70-win-x64.exe">↓ 下载 Windows x64</a></strong>
  &nbsp; · &nbsp;
  <strong><a href="https://github.com/XXm222/ecommerce-batch-listing/releases/download/v0.1.70/GoodsWorkspace-0.1.70-mac-arm64.dmg">↓ 下载 macOS · Apple Silicon</a></strong>
  &nbsp; · &nbsp;
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases/latest">版本说明与校验值</a>
</p>

## 给多家店铺上新

**一件商品铺多店，只需整理一次资料。** 从 Excel 导入商品图片、规格、价格和库存，在桌面端核对后，为第一家店保存草稿。换一家同平台店铺，可以继续使用已保存的资料。

**多件商品一起上新，可以每家店选不同的款。** 一次导入多份工作簿，按第一家店的上新清单勾选商品，批量保存草稿。轮到下一家店时，重新勾选它需要的商品即可。每批对应一家店铺，正式发布由商家在各店后台确认。

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/preview-still.webp">
  <img src="docs/assets/listing-preview.webp" width="100%" alt="0.1.66 桌面演示。先在商品图片页调整三张虚构色卡的顺序，再到规格与价格页逐行核对颜色、价格和库存。">
</picture>

## 平台与功能

| 平台 | 当前能做什么 |
| --- | --- |
| **拼多多** | 导入含图 Excel，核对 SKU 的拼单价、单买价和库存，批量保存草稿，导出或一键存入资料库店铺在售商品。需要绑定类目属性的规格模板仍待适配。 |
| **淘宝 / 天猫** | 支持千牛登录（含 `主账号:子账号`）、保存单规格及双维度多规格草稿（支持轮胎类目规格自动拆解与 SKU 商家编码）、填写 3:4 主图/白底图/视频 ID，以及从千牛「出售中」列表采集导出商品。 |
| **抖音电商（抖店）** | 可导入抖店 Excel、按类目导出属性清单、采集在售商品、批量保存并读回草稿。执行前须核对登录并绑定后台店铺编号。 |

三个平台均可勾选在售商品导出。单件导出为含图 Excel，多件打包成 ZIP。

### 0.1.69 新增与升级

- **内置本机 MCP 协议通道（外部 Agent 接入）**：在「设置 → 连接与环境 → MCP 通道」一键启用并复制配置，即可让外部 AI Agent（Claude Desktop、Cursor、OpenClaw 等）通过本机 Streamable HTTP（`127.0.0.1:19527/mcp`，Bearer 密钥鉴权）调用 15 个高层业务工具——自主读取各平台模板规范、隔离采集店铺在售与详情、导入/维护商品资料库并安全保存至后台草稿箱（绝不直接发布，内置串店校验）。
- **资料库与采集体验升级**：全站升级黑曜石极简视觉与宽屏自适应布局；商品资料支持一键切换目标平台、单件/批量删除商品、主图大图快览、编码一键复制与全局 `Ctrl + K` 快捷搜索；店铺商品采集新增商品预览弹窗、状态分段筛选、单件快捷「入库」与失败项「重试」。
- **资料库采集入库与离线分享**：在「店铺商品采集」勾选在售商品点「存入资料库」，即可保存图片、规格、价格和库存（重复采集保留本地修改）；在「商品资料」点「批量导出资料」，可离线勾选 1–50 件导出为含图 Excel 或 ZIP。

## 类目覆盖现状

平台的类目树是平台级的（抖店一级类目几十个、叶子类目上万），软件**只覆盖在真店里跑通过的类目**，不是全量。当前进度：

| 平台 | 已真店验证（可保存草稿） | 只做到配置与映射 | 未覆盖 |
| --- | --- | --- | --- |
| **抖音电商（抖店）** | 整车及配件 › 汽车零配件 › 轮胎 › 乘用车轮胎（24 项类目属性，14 项必填） | 非乘用车轮胎（22 项属性）；3C 数码及配件 › 手机及配件 › 手机数据线（品牌业务 ID 缺证据，主动失败关闭） | 其余类目 |
| **拼多多** | 普通商品，含类目属性 | — | 需要「绑定类目属性的规格模板」的商品 |
| **淘宝 / 天猫** | 乘用车轮胎 / 汽车轮胎等标准类目及常规单/双维度多规格商品 | — | 其余复杂定制类目 |

未覆盖时的行为是**停下来并说明原因**，不会替你猜属性填上去：

- 抖店取不到该类目的服务端 schema、或这家店没开通这个类目时，该件商品会在「执行记录」里写明原因后停止，不留下填了一半的草稿。
- 属性项不是写死的。轮胎 24 项、手机数据线 19 项，各不一样；模板里的属性区是按类目实时导出的（商品资料 → 下载模板 → 按类目导出属性清单），别拿别的类目的属性表硬套。

另外，**同一平台下不同类目也不一定通用**：

- 类目属性、必填项、下拉选项、单位都不一样（抖店轮胎 24 项、手机数据线 19 项）。属性清单按类目导出，不能跨类目拿来就用。
- 规格与价格的结构也会变：类目支持的规格维度数、有没有「规格图」、能不能开到店安装，随类目和店铺而不同。
- 所以「一套资料铺多店」的前提是**同平台、同类目**。换类目请重新导出属性清单、重新核对必填，再保存草稿。

想补一个类目，需要三样东西：① 一家已开通该类目的店；② 一件按该类目能真正发布的最小商品；③ 该类目的 schema 导出（上面那个入口点一下就有）。通过真店验证后再更新上表。需要专项适配时，可通过 Issue 说明平台与类目。店铺适配、类目适配和定制开发需另行约定。

## 第一次保存草稿

1. **准备工作簿。** 打开「商品资料」，选择目标平台，下载对应平台的空白 Excel 模板。一件商品填写一份工作簿，多规格写在同一份里。
2. **导入并核对。** 点击「上传 Excel」选择一份或多份文件，也可以选择整个资料文件夹。检查商品图片、SKU 组合、价格和库存，点击「保存商品资料」。
3. **连接店铺。** 在「设置 → 浏览器连接 → 连接教程」查看 Chrome 或 Edge 的扩展安装步骤，在浏览器登录对应的商家后台。
4. **保存并发布。** 勾选商品，选择一家同平台店铺，点击「开始填写并保存草稿」。在「执行记录」查看逐件结果，再去商家后台核对并正式发布。

macOS 安装包使用临时签名，尚未公证。[反馈使用问题](https://github.com/XXm222/ecommerce-batch-listing/issues)

## 公开许可与商业授权

在 [公开许可](LICENSE) 允许的范围内，可以使用、修改和分发原版或修改版。分发时须向接收方提供许可全文或许可网址，并原样转交 [NOTICE](NOTICE) 中以 `Required Notice:` 开头的每一行。许可列明的组织用途及法律允许的使用按相应规定处理。第三方组件适用各自的许可。

**团队版按使用软件的电脑台数授权一年。** 仅限获授权企业的员工经营本企业自营店铺。授权覆盖当前版本及授权期内发布的官方新版本，允许企业为自身业务自行微调。原版、修改版和衍生版本适用相同的商用范围。

团队版不含定制开发或修改版维护。不得凭团队授权向关联企业或客户提供软件、为第三方代运营或代上架，也不得对外分发、贴牌、转售、出租、转让或转授权。

[申请商业授权](https://github.com/XXm222/ecommerce-batch-listing/issues/new) 时请说明主体类型、用途和预计使用的电脑台数。提交申请或下载[合同模板](COMMERCIAL.md)不会自动获得授权，具体范围以权利人出具的书面许可为准。

<details>
<summary><strong>本地开发与检查</strong></summary>

桌面端使用 Electron、React、TypeScript、Vite 和 SQLite（sql.js）。项目开发环境为 Node.js 24.19.0 和 pnpm 11.19.0。

```bash
git clone https://github.com/XXm222/ecommerce-batch-listing.git
cd ecommerce-batch-listing
pnpm install --frozen-lockfile
node node_modules/electron/install.js
pnpm dev
```

`pnpm dev` 同时启动 Vite 和 Electron。可通过 `GOODS_WORKSPACE_DATA_DIR` 指定独立的测试资料目录。

```bash
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

</details>
