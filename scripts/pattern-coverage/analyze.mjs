#!/usr/bin/env node
/**
 * 花纹覆盖分析：把「店铺在售」与「本地知识库花纹」做双向差集。
 *
 * 用法：
 *   node analyze.mjs                       # 读 out/products-onSale.json + local-patterns.txt
 *   node analyze.mjs --in out/products-onSale.json --local local-patterns.txt
 *
 * 输出：
 *   out/coverage.csv   一行一个「花纹」（本地/在售 两个来源合并）
 *   out/patterns-in-shop.csv  从在售商品里抽出来的花纹候选（含出现次数与样例商品）
 *   out/report.md      汇总报告
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const inFile = path.resolve(HERE, arg('in', path.join(OUT, 'products-onSale.json')));
const localFile = path.resolve(HERE, arg('local', path.join(HERE, 'local-patterns.txt')));

// ---------- 归一化 ----------
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toUpperCase()
    .replace(/邓禄普|DUNLOP/g, ' ')
    .replace(/[（）()【】\[\]「」『』、，,;；:：/\\|+*·—\-_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 规格名里的「噪音」：尺寸、负荷速度、常见后缀标记。 */
const NOISE = [
  /\b\d{3}\s*\/?\s*\d{2}\s*Z?R\s*\d{2}\b/g, // 205/55R16、205 55R16、215 50ZR17
  /\b\d{2,3}\s*[A-Z]{1,2}\b/g, // 91V / 102H / 88W XL
  /\b\d+(\.\d+)?\s*(INCH|寸|J)\b/g,
  /\b(XL|ZR|RF|RFT|RFT|MFS|MO|AO|SEAL|ELT|TL|TT|SC)\b/g,
  /\b\d{4,}\b/g,
];

/** 是否「像花纹」：去掉尺寸与载重后剩下的英文主体。 */
function stripNoise(text) {
  let s = normalize(text);
  for (const re of NOISE) s = s.replace(re, ' ');
  s = s.replace(/[\u4e00-\u9fa5]+/g, ' '); // 中文（车型/slogan）不算花纹
  s = s.replace(/\b\d+\b/g, ' '); // 纯数字残留
  return s.replace(/\s+/g, ' ').trim();
}

/** 紧凑比较键：去掉所有空白，便于「MAXX050」与「MAXX 050」互通。 */
function compact(text) {
  return normalize(text).replace(/\s+/g, '');
}

function tokens(text) {
  return normalize(text).split(' ').filter(Boolean);
}

/** 两个花纹名是否指同一个：紧凑包含，或词集合互为子集。 */
function samePattern(a, b) {
  const ca = compact(a);
  const cb = compact(b);
  if (!ca || !cb) return false;
  if (ca.includes(cb) || cb.includes(ca)) return true;
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  const [small, big] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
  if (small.size === 0) return false;
  for (const t of small) if (!big.has(t)) return false;
  return true;
}

function readLocal(file) {
  if (!fs.existsSync(file)) return [];
  const rows = [];
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line
      .split('|')
      .map((x) => x.trim())
      .filter(Boolean);
    const canonical = parts[0];
    const aliases = parts.slice(1);
    rows.push({ canonical, aliases, keys: [canonical, ...aliases].map(normalize).filter(Boolean) });
  }
  return rows;
}

function main() {
  if (!fs.existsSync(inFile)) throw new Error(`找不到采集结果：${inFile}（先跑 collect.mjs）`);
  const data = JSON.parse(fs.readFileSync(inFile, 'utf8'));
  const products = data.products || [];
  const local = readLocal(localFile);

  // 每个商品的「可搜索文本」：标题 + 花纹属性 + 全部规格值
  for (const p of products) {
    const specText = (p.specs || []).flatMap((s) => s.values).join(' ');
    p.searchText = normalize([p.title, p.name, p.patternAttr, specText].filter(Boolean).join(' '));
    p.specStripped = (p.specs || [])
      .flatMap((s) => s.values)
      .map(stripNoise)
      .filter(Boolean);
  }

  // ---------- 方向一：本地花纹 → 是否在售 ----------
  const localRows = local.map((item) => {
    const hits = products.filter((p) =>
      item.keys.some((k) => k && compact(p.searchText).includes(compact(k))),
    );
    return {
      pattern: item.canonical,
      aliases: item.aliases.join(' / '),
      inShop: hits.length > 0,
      productCount: hits.length,
      samples: hits.slice(0, 3).map((p) => p.title || p.name),
    };
  });

  // ---------- 方向二：在售花纹候选 → 本地有没有 ----------
  const candidateMap = new Map();
  for (const p of products) {
    const seenInProduct = new Set();
    for (const s of p.specStripped) {
      if (!s || s.length < 4) continue;
      if (!/[A-Z]{3,}/.test(s)) continue; // 至少含一个英文单词，过滤纯数字
      if (/^(SPORT|MAXX|SAVE|TREK|DIREZZA)$/.test(s)) continue; // 太宽的单词不算花纹
      let entry = candidateMap.get(s);
      if (!entry) {
        entry = { key: s, products: [], skus: 0 };
        candidateMap.set(s, entry);
      }
      entry.skus += 1;
      if (!seenInProduct.has(s)) {
        entry.products.push({ productId: p.productId, title: p.title || p.name, specCount: 1 });
        seenInProduct.add(s);
      }
    }
  }

  const shopRows = [...candidateMap.values()]
    .sort((a, b) => b.skus - a.skus)
    .map((e) => {
      const matched = local.filter((item) => item.keys.some((k) => k && samePattern(k, e.key)));
      return {
        pattern: e.key,
        matchedLocal: matched.map((m) => m.canonical),
        productCount: e.products.length,
        skuCount: e.skus,
        samples: e.products.slice(0, 2).map((x) => x.title),
      };
    });

  // ---------- 方向三：在售商品里没有命中任何本地花纹的（人工确认新花纹用） ----------
  const unmatchedProducts = products.filter(
    (p) =>
      !local.some((item) => item.keys.some((k) => k && compact(p.searchText).includes(compact(k)))),
  );
  const unmatchedLines = ['商品ID,标题,类目叶子,SKU数,样例规格'];
  for (const p of unmatchedProducts) {
    const specPreview = (p.specs || [])
      .flatMap((x) => x.values)
      .slice(0, 3)
      .join(' / ');
    unmatchedLines.push(
      [
        p.productId,
        csv(p.title || p.name),
        p.leafId ?? '',
        p.skuCount ?? '',
        csv(specPreview),
      ].join(','),
    );
  }

  const unmatchedSkuLines = ['商品ID,标题,规格值,猜测花纹'];
  const seenSku = new Set();
  for (const p of products) {
    const localHit = local.some((item) =>
      item.keys.some((k) => k && compact(p.searchText).includes(compact(k))),
    );
    if (localHit) continue;
    for (const s of (p.specs || []).flatMap((x) => x.values)) {
      const key = p.productId + '|' + s;
      if (seenSku.has(key)) continue;
      seenSku.add(key);
      unmatchedSkuLines.push(
        [p.productId, csv(p.title || p.name), csv(s), csv(stripNoise(s))].join(','),
      );
    }
  }

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, 'unmatched-skus.csv'),
    '\ufeff' + unmatchedSkuLines.join('\r\n'),
    'utf8',
  );
  fs.writeFileSync(
    path.join(OUT, 'unmatched-products.csv'),
    '\ufeff' + unmatchedLines.join('\r\n'),
    'utf8',
  );

  // coverage.csv：合并两边
  const covLines = ['花纹,来源,状态,商品数,SKU数,说明'];
  for (const r of localRows) {
    covLines.push(
      [
        csv(r.pattern),
        '本地',
        r.inShop ? '在售' : '未在售',
        r.productCount,
        '',
        csv(r.inShop ? `命中商品：${r.samples.join(' / ')}` : '本地有、店铺没有对应在售商品'),
      ].join(','),
    );
  }
  for (const s of shopRows) {
    if (s.matchedLocal.length) continue;
    covLines.push(
      [
        csv(s.pattern),
        '在售',
        '本地缺',
        s.productCount,
        s.skuCount,
        csv(`样例：${s.samples.join(' / ')}`),
      ].join(','),
    );
  }
  fs.writeFileSync(path.join(OUT, 'coverage.csv'), '\ufeff' + covLines.join('\r\n'), 'utf8');

  const shopLines = ['花纹候选,匹配到的本地花纹,商品数,SKU数,样例商品'];
  for (const s of shopRows) {
    shopLines.push(
      [
        csv(s.pattern),
        csv(s.matchedLocal.join(' / ')),
        s.productCount,
        s.skuCount,
        csv(s.samples.join(' / ')),
      ].join(','),
    );
  }
  fs.writeFileSync(
    path.join(OUT, 'patterns-in-shop.csv'),
    '\ufeff' + shopLines.join('\r\n'),
    'utf8',
  );

  const inShop = localRows.filter((r) => r.inShop);
  const notInShop = localRows.filter((r) => !r.inShop);
  const missingLocal = shopRows.filter((s) => !s.matchedLocal.length);
  const totalSkus = products.reduce((n, p) => n + (p.skuCount || 0), 0);

  const report = [
    '# 花纹覆盖报告',
    '',
    `- 采集文件：\`${path.basename(inFile)}\``,
    `- 本地花纹表：\`${path.basename(localFile)}\`（${local.length} 条）`,
    `- 在售商品：**${products.length}** 条，SKU 合计 **${totalSkus}** 条`,
    `- 从在售商品里抽出的花纹候选：**${shopRows.length}** 个`,
    '',
    '## 一、本地花纹 → 是否在售',
    '',
    `- 在售：**${inShop.length}** 个`,
    `- 未在售：**${notInShop.length}** 个`,
    '',
    ...(notInShop.length
      ? ['未在售清单：', ...notInShop.map((r) => `- ${r.pattern}`), '']
      : ['（本地表为空或全部在售）', '']),
    '## 二、在售花纹 → 本地是否覆盖',
    '',
    `- 本地缺：**${missingLocal.length}** 个`,
    '',
    ...(missingLocal.length
      ? [
          '本地缺清单（按 SKU 数排序，前 40 条）：',
          ...missingLocal
            .slice(0, 40)
            .map((s) => `- ${s.pattern}（${s.skuCount} SKU / ${s.productCount} 商品）`),
          '',
        ]
      : ['（全部命中本地表）', '']),
    '## 三、在售但没有命中任何本地花纹的商品（重点看这里）',
    '',
    `共 **${unmatchedProducts.length}** 个商品/条目，明细见 \`out/unmatched-products.csv\`。这些要么是新花纹，要么是本地表写法对不上。`,
    '',
    ...unmatchedProducts
      .slice(0, 20)
      .map((p) => `- ${p.title || p.name}（${p.skuCount ?? 0} SKU）`),
    ...(unmatchedProducts.length > 20 ? [`- …其余 ${unmatchedProducts.length - 20} 条见 CSV`] : []),
    '',
    '## 四、启发式抽出的花纹候选（可能有噪音，仅供人工参考）',
    '',
    '| 花纹候选 | 本地匹配 | 商品数 | SKU 数 |',
    '| --- | --- | ---: | ---: |',
    ...shopRows
      .slice(0, 40)
      .map(
        (s) =>
          `| ${s.pattern} | ${s.matchedLocal.join(' / ') || '—'} | ${s.productCount} | ${s.skuCount} |`,
      ),
    '',
    `共 ${shopRows.length} 个候选，只列前 40 个；更准的清单看 \`out/unmatched-skus.csv\`（未命中本地花纹的每个 SKU 一行）。`,
    '',
  ].join('\n');

  fs.writeFileSync(path.join(OUT, 'report.md'), report, 'utf8');

  console.log(`在售商品 ${products.length} 条 / SKU ${totalSkus} 条`);
  console.log(`本地花纹 ${local.length} 条 → 在售 ${inShop.length}、未在售 ${notInShop.length}`);
  console.log(`在售花纹候选 ${shopRows.length} 个 → 本地缺 ${missingLocal.length}`);
  console.log(`输出：${path.join(OUT, 'report.md')}`);
  console.log(`      ${path.join(OUT, 'coverage.csv')}`);
  console.log(`      ${path.join(OUT, 'patterns-in-shop.csv')}`);
  console.log(`      ${path.join(OUT, 'unmatched-skus.csv')}`);
}

function csv(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

main();
