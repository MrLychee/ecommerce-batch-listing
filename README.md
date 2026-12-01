<p align="center">
  <img src="docs/assets/listing-cover.webp" width="100%" alt="电商批量上架助手 · 从 Excel 到多店铺商品草稿">
</p>

<p align="center">
  <strong>拼多多、淘宝已适配　·　抖音电商（抖店）即将上线</strong>
</p>

<p align="center">
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases/latest"><img alt="最新正式版" src="https://img.shields.io/github/v/release/XXm222/ecommerce-batch-listing?label=Release&amp;labelColor=24304b&amp;color=304bb5"></a>
  <a href="https://github.com/XXm222/ecommerce-batch-listing/stargazers"><img alt="GitHub 当前 Star 数" src="https://img.shields.io/github/stars/XXm222/ecommerce-batch-listing?style=flat&amp;label=Stars&amp;labelColor=24304b&amp;color=3751bd"></a>
  <a href="https://github.com/XXm222/ecommerce-batch-listing/releases"><img alt="GitHub Release 附件累计下载次数" src="https://img.shields.io/github/downloads/XXm222/ecommerce-batch-listing/total?label=Downloads&amp;labelColor=24304b&amp;color=425ba8"></a>
</p>

<p align="center">
  <strong><a href="https://github.com/XXm222/ecommerce-batch-listing/releases/download/v0.1.66/GoodsWorkspace-0.1.66-win-x64.exe">↓ 下载 Windows x64</a></strong>
  &nbsp; · &nbsp;
  <strong><a href="https://github.com/XXm222/ecommerce-batch-listing/releases/download/v0.1.66/GoodsWorkspace-0.1.66-mac-arm64.dmg">↓ 下载 macOS · Apple Silicon</a></strong>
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
| **拼多多** | 导入含图 Excel，核对 SKU 的拼单价、单买价和库存，批量保存草稿，导出店铺在售商品。需要绑定类目属性的规格模板仍待适配。 |
| **淘宝** | 从 0.1.66 起支持。可保存单规格及双维度多规格草稿，填写 3:4 主图、白底图和已有的视频 ID，也可从千牛「出售中」列表导出商品。 |
| **抖音电商（抖店）** | 商品批量上架即将上线。 |

两个已适配平台均支持跨页勾选 **1–50 件**在售商品。单件导出为含图 Excel，多件打包成 ZIP。

## 第一次保存草稿

1. **准备工作簿。** 打开「商品资料」，选择拼多多或淘宝，下载对应平台的空白 Excel 模板。一件商品填写一份工作簿，多规格写在同一份里。
2. **导入并核对。** 点击「上传 Excel」选择一份或多份文件，也可以选择整个资料文件夹。检查商品图片、SKU 组合、价格和库存，点击「保存商品资料」。
3. **连接店铺。** 在「设置 → 浏览器连接 → 连接教程」查看 Chrome 或 Edge 的扩展安装步骤，在浏览器登录对应的商家后台。
4. **保存并发布。** 勾选商品，选择一家同平台店铺，点击「开始填写并保存草稿」。在「执行记录」查看逐件结果，再去商家后台核对并正式发布。

商用需事先取得书面授权，包括用于自己的经营性店铺。macOS 安装包使用临时签名，尚未公证。[申请商业授权](https://github.com/XXm222/ecommerce-batch-listing/issues/new) · [反馈使用问题](https://github.com/XXm222/ecommerce-batch-listing/issues)

## Star 趋势

[![本仓库 Star 趋势，截至 2026 年 12 月 1 日共有 22 个 Star。点击查看 GitHub 收藏列表。](docs/assets/star-history.png)](https://github.com/XXm222/ecommerce-batch-listing/stargazers)

图中按 **2026 年 12 月 1 日**仍保留的 Star 的收藏日期累计。页首徽章显示当前数量。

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

项目源码按 **PolyForm Noncommercial 1.0.0** 提供。第三方依赖和浏览器扩展按各自许可使用。[查看 LICENSE](LICENSE) · [查看 NOTICE](NOTICE)
