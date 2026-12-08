/**
 * 浏览器控制台版：不需要 Kimi 扩展，也不需要桥接。
 *
 * 用法：
 *   1. 在 Chrome/Edge 里登录抖店后台（任意 ffa 页面都行）。
 *   2. F12 → Console，把本文件整段粘贴回车。
 *   3. 等它跑完（109 条约 30~60 秒），会自动下载 dy-products.json。
 *   4. 把 dy-products.json 改名放到 scripts/pattern-coverage/out/products-onSale.json，
 *      再跑 node analyze.mjs 就能出覆盖率报告。
 *
 * 说明：为什么必须在页面里跑 —— 后台接口要求 URL 上带 a_bogus 签名，
 * 那是 sdk-glue.js 在页面里用浏览器指纹现算的，复制不到脚本里算。
 */
(async () => {
  const PAGE_SIZE = 50;
  const TAB = 'onSale'; // 也可以 'draft'
  const products = [];
  let total = null;

  for (let page = 0; page < 40; page++) {
    const r = await fetch(
      `/product/tproduct/list?page=${page}&pageSize=${PAGE_SIZE}&tab=${TAB}&appid=1`,
      {
        headers: { accept: 'application/json' },
      },
    );
    if (!r.ok) throw new Error(`列表 HTTP ${r.status}`);
    const j = await r.json();
    const rows = Array.isArray(j.data) ? j.data : [];
    total = j.total ?? total;
    for (const row of rows) {
      products.push({
        productId: String(row.product_id),
        name: row.name,
        status: row.status,
        priceCent: row.discount_price ?? null,
        marketPriceCent: row.market_price ?? null,
        stock: row.stock_num ?? null,
        brandId: row.brand_id ?? null,
        listCategory: {
          first: row.first_cid ?? null,
          second: row.second_cid ?? null,
          third: row.third_cid ?? null,
        },
      });
    }
    console.log(`列表第 ${page + 1} 页：${rows.length} 条（累计 ${products.length}/${total}）`);
    if (rows.length < PAGE_SIZE) break;
  }

  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    try {
      const rr = await fetch(`/product/tproduct/getSchema?product_id=${p.productId}&appid=1`, {
        headers: { accept: 'application/json' },
      });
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
      p.title = model.title?.value ?? p.name;
      p.attributes = attrs;
      p.patternAttr = attrs['花纹'] ?? attrs['花纹型号'] ?? null;
      p.specs = (model.spec_detail?.value || []).map((s) => ({
        name: s.name,
        values: (s.spec_values || []).map((v) => v.name),
      }));
      p.skuCount = (model.sku_detail?.value || []).length;
    } catch (e) {
      p.error = String(e).slice(0, 200);
    }
    if (i % 10 === 0) console.log(`详情 ${i + 1}/${products.length}`);
  }

  const payload = {
    collectedAt: new Date().toISOString(),
    tab: TAB,
    totalFromApi: total,
    count: products.length,
    products,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'dy-products.json';
  a.click();
  console.log(`完成：${products.length} 条，已下载 dy-products.json`);
})();
