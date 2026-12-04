const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const JSZip = require('jszip');
const { XMLParser } = require('fast-xml-parser');
const { parseWorkbook } = require('../dist-electron/electron/importer');
const { exportProductWorkbook } = require('../dist-electron/electron/workbook-export');
test('operator export keeps identifiers, zero stock, image bytes/order and supports template reimport', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'goods-export-'));
  try {
    for (const kind of ['商品资料', '淘宝商品资料']) {
      const [p] = await parseWorkbook(path.resolve(`resources/templates/${kind}示例.xlsx`), dir);
      p.code = '0000123';
      p.title = '=SUM(A1:A2) & <商品>';
      p.skus[0].stock = '0';
      p.skus[0].code = '0000456';
      if (p.skus.length > 1) p.skus[1].code = '0000457';
      if (kind === '商品资料') {
        p.install = { delivery: 'store', template: '到店模版1' };
        p.attributes = [
          { name: '产地', value: '中国大陆' },
          { name: '使用对象', value: '通用' },
          { name: '轮胎类型', value: '四季胎' },
        ];
        for (const sku of p.skus) sku.rim = '防爆胎18英寸';
      }
      const file = path.join(dir, `${kind}.xlsx`),
        bytes = await exportProductWorkbook(
          p,
          path.resolve(`resources/templates/${kind}模板.xlsx`),
          dir,
        );
      await fs.writeFile(file, bytes);
      const [back] = await parseWorkbook(file, dir);
      assert.equal(back.code, p.code);
      assert.equal(back.title, p.title);
      assert.equal(back.skus[0].stock, '0');
      assert.deepEqual(
        back.skus.map((s) => [s.options, s.group, s.single, s.stock]),
        p.skus.map((s) => [s.options, s.group, s.single, s.stock]),
      );
      if (kind === '商品资料') assert.equal(back.skus[0].code, '0000456');
      else assert.deepEqual(back.taobao, p.taobao);
      if (kind === '商品资料') {
        assert.deepEqual(back.install, p.install);
        assert.deepEqual(
          back.skus.map((s) => s.rim),
          p.skus.map((s) => s.rim),
        );
        assert.deepEqual(
          (back.attributes || []).map((a) => [a.name, a.value]),
          p.attributes.map((a) => [a.name, a.value]),
        );
      }
      for (const key of ['main', 'detail', 'threeToFour', 'whiteBg', 'usp'])
        assert.deepEqual(
          (back[key] || []).map((n) => back.images[n].id),
          (p[key] || []).map((n) => p.images[n].id),
        );
      assert.deepEqual(
        back.skus.map((s) => (s.image ? back.images[s.image].id : null)),
        p.skus.map((s) => (s.image ? p.images[s.image].id : null)),
      );
      const zip = await JSZip.loadAsync(bytes),
        parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' });
      const s = parser.parse(await zip.file('xl/worksheets/sheet2.xml').async('string'));
      const row = s.worksheet.sheetData.row.find((r) => Number(r['@r']) === 5),
        price = row.c.find((c) => c['@r'] === (kind === '商品资料' ? 'F5' : 'E5'));
      assert.equal(price['@t'], 'n');
      assert.equal(
        (await zip.file('xl/worksheets/sheet1.xml').async('string')).includes('<f>'),
        false,
      );
      const main = p.main[0],
        id = p.images[main].id;
      await fs.writeFile(path.join(dir, id), Buffer.from('corrupt image'));
      await assert.rejects(
        exportProductWorkbook(p, path.resolve(`resources/templates/${kind}模板.xlsx`), dir),
      );
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('抖店资料库 Excel 往返保留发货、限购、短标题、特殊图位和安装开关', async () => {
  const {
    newProduct,
    douyinInstallation,
    DOUYIN_TEMPLATE_FORMAT,
  } = require('../dist-electron/src/domain');
  const { importFiles } = require('../dist-electron/electron/importer');
  const { sanitizeProducts } = require('../dist-electron/electron/product-service');
  const { productWorkbookTemplate } = require('../dist-electron/electron/workbook-export');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'douyin-workbook-'));
  try {
    const [example] = await parseWorkbook('resources/templates/商品资料示例.xlsx', dir);
    const p = newProduct('DEMO-ROUNDTRIP-01', '演示商品');
    p.templateFormat = DOUYIN_TEMPLATE_FORMAT;
    p.shortTitle = '演示短标题';
    p.videoId = 'demo-video';
    p.sale = {
      presell_type: '1',
      delivery_delay_day: '2',
      reduce_type: '1',
      max_buy_num: 0,
      start_sale_type: '1',
      reference_price_enable: false,
      freight_id: '1000001',
    };
    p.skus[0] = { spec: '默认规格', group: '19.95', single: '19.95', stock: '2' };
    const image = example.images[example.main[0]];
    p.threeToFour = ['portrait.png'];
    p.whiteBg = ['white.png'];
    p.images = Object.fromEntries(
      [...p.threeToFour, ...p.whiteBg].map((name) => [name, { ...image, name }]),
    );
    const store = { all: (table) => (table === 'assets' ? [image] : []) };
    const [saved] = sanitizeProducts(store, [p]);
    assert.ok(saved.images['portrait.png'] && saved.images['white.png']);
    assert.equal(productWorkbookTemplate(saved, []), '抖店商品资料模板.xlsx');
    const template = path.join('resources/templates', productWorkbookTemplate(saved, []));
    const bytes = await exportProductWorkbook(saved, template, dir);
    const workbook = path.join(dir, 'operator.xlsx');
    await fs.writeFile(workbook, bytes);
    const [back] = await parseWorkbook(workbook, dir);
    assert.equal(back.templateFormat, DOUYIN_TEMPLATE_FORMAT);
    assert.equal(back.shortTitle, p.shortTitle);
    assert.equal(back.videoId, p.videoId);
    assert.deepEqual(back.sale, p.sale);
    assert.ok(back.images[back.threeToFour[0]] && back.images[back.whiteBg[0]]);
    assert.equal(back.skus[0].code, '');
    assert.equal(douyinInstallation(back), undefined);

    const zip = await JSZip.loadAsync(bytes);
    const infoFile = 'xl/worksheets/sheet1.xml';
    const putCell = (xml, address, value) =>
      xml.replace(
        new RegExp('<c r="' + address + '"[^>]*(?:/>|>[\\s\\S]*?</c>)'),
        '<c r="' + address + '" t="inlineStr"><is><t>' + value + '</t></is></c>',
      );
    const info = putCell(await zip.file(infoFile).async('string'), 'B19', '过期安装模板');
    assert.ok(info.includes('过期安装模板'));
    zip.file(infoFile, info);

    const imageFile = 'xl/worksheets/sheet3.xml';
    let imageSheet = await zip.file(imageFile).async('string');
    const portraitRow = [...imageSheet.matchAll(/<row r="(\d+)"[\s\S]*?<\/row>/g)].find((row) =>
      row[0].includes('3:4主图'),
    )[1];
    imageSheet = putCell(imageSheet, 'C' + portraitRow, 'portrait.png').replace(
      /<drawing\b[^>]*\/>/g,
      '',
    );
    assert.ok(imageSheet.includes('portrait.png'));
    await fs.writeFile(path.join(dir, 'portrait.png'), await fs.readFile(path.join(dir, image.id)));
    zip.file(imageFile, imageSheet);
    zip.remove('xl/worksheets/_rels/sheet3.xml.rels');
    await fs.writeFile(workbook, await zip.generateAsync({ type: 'nodebuffer' }));
    const result = await importFiles([workbook, path.join(dir, 'portrait.png')], dir, true);
    assert.deepEqual(result.failures, []);
    assert.equal(result.products[0].images['portrait.png'].id, image.id);
    assert.equal(douyinInstallation(result.products[0]), undefined);
  } finally {
    await fs.rm(dir, { force: true, recursive: true });
  }
});
