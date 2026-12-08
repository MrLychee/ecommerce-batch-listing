const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseJsonOrJsonp,
  normalizeTaobaoImageUrl,
  extractTaobaoListFromJson,
  extractTaobaoItemFromJson,
} = require('../dist-electron/electron/platforms/taobao-collector');

test('parseJsonOrJsonp 能同时解析 JSON 和淘宝 mtop JSONP 响应', () => {
  assert.deepEqual(parseJsonOrJsonp('{"ok":true}'), { ok: true });
  assert.deepEqual(parseJsonOrJsonp('mtopjsonp12({"data":{"totalCount":42}});'), {
    data: { totalCount: 42 },
  });
  assert.equal(parseJsonOrJsonp('not-json'), null);
});

test('normalizeTaobaoImageUrl 补全协议并去除缩略图后缀', () => {
  assert.equal(
    normalizeTaobaoImageUrl('//img.alicdn.com/bao/uploaded/i1/demo.jpg_120x120q90_.webp'),
    'https://img.alicdn.com/bao/uploaded/i1/demo.jpg',
  );
  assert.equal(
    normalizeTaobaoImageUrl('https://img.alicdn.com/imgextra/a.png_80x80.jpg'),
    'https://img.alicdn.com/imgextra/a.png',
  );
});

test('extractTaobaoListFromJson 从千牛列表接口 JSON 中提取商品与总数', () => {
  const payload = parseJsonOrJsonp(
    'mtopjsonp3(' +
      JSON.stringify({
        data: {
          totalCount: 2,
          items: [
            {
              itemId: '7890123456',
              title: '赛轮轮胎 205/55R16 91V',
              price: '328.00',
              picUrl: '//img.alicdn.com/i1/a.jpg_120x120.jpg',
              editUrl: '//item.publish.taobao.com/sell/publish.htm?itemId=7890123456',
            },
            {
              numIid: 7890123457,
              itemName: '邓禄普轮胎 215/60R17',
              reservePrice: 458,
              img: 'https://img.alicdn.com/i2/b.jpg',
            },
          ],
        },
      }) +
      ')',
  );
  const res = extractTaobaoListFromJson(payload);
  assert.equal(res.total, 2);
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].goodsId, '7890123456');
  assert.equal(
    res.items[0].editUrl,
    'https://item.publish.taobao.com/sell/publish.htm?itemId=7890123456',
  );
  assert.equal(res.items[1].goodsId, '7890123457');
  assert.equal(res.items[1].price, '458');
});

test('extractTaobaoItemFromJson 从编辑页接口响应提取主图、详情图与 SKU', () => {
  const payload = {
    data: {
      itemId: '7890123456',
      title: '赛轮轮胎 205/55R16',
      outerId: 'SL-2055516',
      catName: '乘用车轮胎',
      brandName: '赛轮',
      price: '328',
      quantity: '80',
      mainImages: [{ url: '//img.alicdn.com/i1/main1.jpg_120x120q90_.webp' }],
      desc: '<p><img src="//img.alicdn.com/i1/detail1.jpg"/></p>',
      skuList: [
        {
          props: [{ text: '205/55R16 91V' }],
          skuPrice: '328',
          skuQuantity: '80',
          skuOuterId: 'SL-01',
        },
      ],
    },
  };
  const item = extractTaobaoItemFromJson(payload, '7890123456');
  assert.ok(item);
  assert.equal(item.title, '赛轮轮胎 205/55R16');
  assert.equal(item.brand, '赛轮');
  assert.deepEqual(item.main, ['https://img.alicdn.com/i1/main1.jpg']);
  assert.deepEqual(item.detail, ['https://img.alicdn.com/i1/detail1.jpg']);
  assert.equal(item.skus.length, 1);
  assert.equal(item.skus[0].code, 'SL-01');
  assert.equal(extractTaobaoItemFromJson(payload, '9999999999'), null);
});

test('extractTaobaoListFromJson 兼容千牛新版多层嵌套与对象包装字段', () => {
  const payload = {
    ret: ['SUCCESS::调用成功'],
    data: {
      page: {
        components: {
          table: {
            props: {
              pagination: { totalCount: '12' },
              dataSource: [
                {
                  item_id: '8881234567',
                  title: { text: '天猫测试女装连衣裙' },
                  price: { value: '199.00' },
                  picUrl: { src: '//img.alicdn.com/i2/dress.jpg_120x120q90_.webp' },
                  editLink: {
                    url: '//sell.publish.tmall.com/tmall/itemEdit.htm?itemId=8881234567',
                  },
                },
              ],
            },
          },
        },
      },
    },
  };
  const res = extractTaobaoListFromJson(payload);
  assert.equal(res.total, 12);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].goodsId, '8881234567');
  assert.equal(res.items[0].title, '天猫测试女装连衣裙');
  assert.equal(res.items[0].price, '199.00');
  assert.equal(res.items[0].thumbnail, 'https://img.alicdn.com/i2/dress.jpg');
  assert.equal(
    res.items[0].editUrl,
    'https://sell.publish.tmall.com/tmall/itemEdit.htm?itemId=8881234567',
  );
});
