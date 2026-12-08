#!/usr/bin/env node
/**
 * 抖店在售清单 + 花纹字段采集（桥接模式）
 *
 * 前提：商品运营台正在运行（或 kimi-webbridge 守护进程在 127.0.0.1:10086 且浏览器已装扩展并登录抖店后台）。
 * 用法：
 *   node collect.mjs                 # 采集在售 -> out/products.json / out/products.csv
 *   node collect.mjs --tab draft     # 采草稿箱（tab=draft）
 *   node collect.mjs --session mine  # 指定桥接 session 名（复用同一标签页）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BRIDGE = process.env.DY_BRIDGE || 'http://127.0.0.1:10086';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const tab = arg('tab', 'onSale');
const session = arg('session', 'pattern-coverage');
const pageSize = Number(arg('pageSize', '50'));

async function bridge(action, args = {}) {
  const res = await fetch(`${BRIDGE}/command`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, args, session }),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${action} 失败：${JSON.stringify(json.error)}`);
  return json.data;
}

/**
 * 复用已经登录的抖店页面：
 *   1) 当前 session 已经绑着标签页 → 直接用；
 *   2) 没绑 → find_tab 找浏览器里已经打开的 fxg.jinritemai.com 标签页并借过来（不新开、不重新登录）；
 *   3) 一个都没有 → 才新开一个（这时浏览器必须已经登录抖店，否则采集会拿到空数据）。
 */
async function probeTab() {
  try {
    await bridge('evaluate', { code: '1' });
    return true;
  } catch (e) {
    const msg = String(e.message);
    if (/has no tab|tab was closed|Detached|not attached/i.test(msg)) return false;
    throw e;
  }
}

async function ensureTab() {
  if (await probeTab()) return { reused: true, opened: false };

  // 借浏览器里已经打开、已经登录着的那一页（不新开、不重新登录）。
  const found = await bridge('find_tab', { url: 'fxg.jinritemai.com' }).catch(() => null);
  if (found && found.tabId) {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 600));
      if (await probeTab()) return { reused: true, opened: false, tabId: found.tabId };
    }
  }

  await bridge('navigate', {
    url: 'https://fxg.jinritemai.com/ffa/mshop/goods/list',
    newTab: true,
  });
  await new Promise((r) => setTimeout(r, 3200));
  for (let i = 0; i < 5; i++) {
    if (await probeTab()) return { reused: false, opened: true };
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error('标签页一直不可用（可能浏览器被关闭或扩展断开）');
}

/**
 * 借来的标签页偶尔会「Detached while handling command」（页面正在加载/被切走）。
 * 这里做三次退避重试，最后一次直接新开标签页兜底。
 */
async function runWithTabRecovery(code) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await evalInPage(code);
    } catch (e) {
      lastError = e;
      const msg = String(e.message);
      if (!/Detached|has no tab|not attached|tab was closed/i.test(msg)) throw e;
      console.warn(`第 ${attempt} 次执行被打断，重试中…（${msg.slice(0, 80)}）`);
      await new Promise((r) => setTimeout(r, 1200 * attempt));
      if (attempt === 3) {
        await bridge('navigate', {
          url: 'https://fxg.jinritemai.com/ffa/mshop/goods/list',
          newTab: true,
        });
        await new Promise((r) => setTimeout(r, 3600));
      } else {
        await ensureTab().catch(() => undefined);
      }
    }
  }
  throw lastError;
}

async function evalInPage(code) {
  const data = await bridge('evaluate', { code });
  return data?.value ?? data;
}

const COLLECT = String.raw`
(async () => {
  const pageSize = __PAGE_SIZE__;
  const tab = __TAB__;
  const products = [];
  let total = null;
  for (let page = 0; page < 40; page++) {
    const r = await fetch('/product/tproduct/list?page=' + page + '&pageSize=' + pageSize + '&tab=' + tab + '&appid=1', { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('列表 HTTP ' + r.status);
    const j = await r.json();
    const rows = Array.isArray(j.data) ? j.data : [];
    total = j.total ?? total;
    for (const row of rows) products.push({
      productId: String(row.product_id),
      name: row.name,
      status: row.status,
      priceCent: row.discount_price ?? null,
      marketPriceCent: row.market_price ?? null,
      stock: row.stock_num ?? null,
      brandId: row.brand_id ?? null,
      listCategory: { first: row.first_cid ?? null, second: row.second_cid ?? null, third: row.third_cid ?? null },
    });
    if (rows.length < pageSize) break;
  }

  for (const p of products) {
    try {
      const rr = await fetch('/product/tproduct/getSchema?product_id=' + p.productId + '&appid=1', { headers: { accept: 'application/json' } });
      const jj = await rr.json();
      const model = jj?.data?.model || {};
      const items = model.category_properties?.items || [];
      const attrs = {};
      for (const it of items) {
        const label = String(it.label || '');
        if (!label) continue;
        const v = it.value;
        if (v !== null && v !== undefined && String(v) !== '') attrs[label] = String(v);
      }
      p.leafId = model.goods_category?.value?.category_leaf_id ?? null;
      p.categoryPath = model.goods_category?.value || null;
      p.title = model.title?.value ?? p.name;
      p.attributes = attrs;
      p.patternAttr = attrs['花纹'] ?? attrs['花纹型号'] ?? null;
      p.specs = (model.spec_detail?.value || []).map((s) => ({
        name: s.name,
        values: (s.spec_values || []).map((v) => v.name),
      }));
      const skus = model.sku_detail?.value || [];
      p.skuCount = Array.isArray(skus) ? skus.length : 0;
    } catch (e) {
      p.error = String(e).slice(0, 200);
    }
  }

  return { collectedAt: new Date().toISOString(), tab, totalFromApi: total, count: products.length, products };
})()
`;

(async () => {
  const tabInfo = await ensureTab();
  if (tabInfo.reused) console.log('已复用浏览器里登录着的抖店页面（不新开、不重新登录）');
  else console.log('浏览器里没有抖店页面，已新开一个（用的是浏览器现有登录态）');

  const code = COLLECT.replace('__PAGE_SIZE__', String(pageSize)).replace(
    '__TAB__',
    JSON.stringify(tab),
  );
  const result = await runWithTabRecovery(code);
  if (!result || !Array.isArray(result.products)) throw new Error('页面返回结构异常');
  fs.mkdirSync(OUT, { recursive: true });
  const jsonPath = path.join(OUT, `products-${tab}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(result, null, 2), 'utf8');

  const header = [
    'productId',
    'title',
    'leafId',
    'priceCent',
    'stock',
    'skuCount',
    'patternAttr',
    'specPreview',
  ];
  const lines = [header.join(',')];
  for (const p of result.products) {
    const specPreview = (p.specs || [])
      .flatMap((s) => s.values)
      .slice(0, 3)
      .join(' / ');
    lines.push(
      [
        p.productId,
        csv(p.title || p.name),
        p.leafId ?? '',
        p.priceCent ?? '',
        p.stock ?? '',
        p.skuCount ?? '',
        csv(p.patternAttr || ''),
        csv(specPreview),
      ].join(','),
    );
  }
  const csvPath = path.join(OUT, `products-${tab}.csv`);
  fs.writeFileSync(csvPath, '\ufeff' + lines.join('\r\n'), 'utf8');

  console.log(`采集完成：${result.count} 条（接口 total=${result.totalFromApi}），tab=${tab}`);
  console.log(`  ${jsonPath}`);
  console.log(`  ${csvPath}`);
  if (result.count !== result.totalFromApi)
    console.warn('  注意：条数与接口 total 不一致，可能还有分页或部分商品读取失败');

  if (tabInfo.opened && !process.argv.includes('--keep')) {
    await bridge('close_tab', {}).catch(() => undefined);
    console.log('已关掉本次新开的标签页（想保留加 --keep）');
  }
})().catch((e) => {
  console.error('采集失败：', e.message);
  process.exit(1);
});

function csv(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
