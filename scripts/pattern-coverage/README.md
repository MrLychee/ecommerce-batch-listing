# 花纹覆盖小工具

回答两个问题：

1. 本地知识库里的花纹，哪些**这家店在售**、哪些**没在售**；
2. 这家店在售的花纹，哪些**本地没有**（要补全）。

和自动上架主程序完全独立：只读抖店后台，不建草稿、不改任何数据。

## 一、为什么不能脱离浏览器

抖店后台接口要在 URL 上带 `a_bogus` 签名，而它由页面里的 `sdk-glue.js` 结合浏览器指纹现算，
**复制不出来、也算不出来**。所以取数只有两条路：

| 方式 | 需要什么 | 适合谁 |
| --- | --- | --- |
| `collect.mjs`（桥接） | 商品运营台在运行，或 kimi-webbridge + 浏览器扩展已连上 | 日常批量跑 |
| `console-snippet.js` | 只要求浏览器里登录着抖店后台 | 不想装扩展 / 给别人用 |

两者产出同一个 `out/products-onSale.json`，后续分析完全一样。

## 二、跑法

```bat
:: 1) 取在售清单（二选一）
node scripts\pattern-coverage\collect.mjs

::    或者：打开抖店后台 → F12 → Console → 粘贴 console-snippet.js 全文
::    下载到的 dy-products.json 改名成 out\products-onSale.json

:: 2) 把本地花纹写进 local-patterns.txt（一行一个，别名用 | 分隔）

:: 3) 出报告
node scripts\pattern-coverage\analyze.mjs
```

产物都在 `scripts/pattern-coverage/out/`：

| 文件 | 内容 |
| --- | --- |
| `products-onSale.csv` | 在售商品清单（商品ID、标题、类目叶子、价格、库存、SKU 数、花纹属性、样例规格） |
| `coverage.csv` | 双向差集：本地花纹→是否在售；在售花纹→本地是否缺 |
| `patterns-in-shop.csv` | 从规格名里启发式抽出的花纹候选（带噪音，仅供参考） |
| `unmatched-products.csv` | 在售但**没命中任何本地花纹**的商品，人工确认新花纹就看它 |
| `report.md` | 上面这些的汇总报告 |

## 三、匹配规则（可预期，不靠模型）

- 归一化：全角转半角、转大写、去掉 `邓禄普/DUNLOP` 前缀与标点，忽略空格差异（`MAXX050` = `MAXX 050`）。
- 本地花纹命中：在「标题 + 花纹属性 + 全部规格值」里做包含匹配。
- 同义判定：紧凑字符串互相包含，或词集合互为子集（`MAXX 050` ≈ `SPORT MAXX 050+`）。
- 别名：`local-patterns.txt` 里一行写 `主名 | 别名1 | 别名2`。

## 四、已知边界

- 「花纹属性」在这家店 **93/109 个商品里存在但值为空**，真正的花纹名写在规格名里
  （例：`205/45R17 88W XL SPORT MAXX LUX SC`）。所以匹配必须看规格名，不能只看属性。
- 16 个商品属于非轮胎类目，没有花纹概念，会被 `unmatched-products.csv` 一并列出，人工一眼跳过即可。
- `patterns-in-shop.csv` 是启发式的：它会剥掉尺寸/载重/速度（`205/55R16 91V XL`）再取剩余英文，
  但遇到 `84HENASAVE` 这种载重与花纹粘连的写法仍会带出噪音 —— 判断覆盖率请以「未命中商品清单」为准。
- 只读：脚本只发 `list` 与 `getSchema` 两个 GET，不调用任何写接口。
