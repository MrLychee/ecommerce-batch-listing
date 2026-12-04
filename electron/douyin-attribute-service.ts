import type { Shop } from '../src/types';
import { DouyinApiDraft } from './platforms/douyin-api-draft';
import { attributeRowsFromSchema, type DouyinAttributeRow } from './douyin-attribute-sheet';

export async function fetchCategoryAttributes(
  api: DouyinApiDraft,
  shop: Shop,
  categoryId: string,
): Promise<DouyinAttributeRow[]> {
  if (!/^\d+$/.test(categoryId)) throw Error('请先选择类目，类目编号只能是数字');
  const bound = DouyinApiDraft.boundShopId(shop);
  const schema = await api.schema(
    shop,
    { patch: () => {}, step: async (_name, work) => work(), guard: () => {} },
    categoryId,
  );
  if (String(schema.context?.shop_id || '').trim() !== bound)
    throw Error('当前店铺编号与所选店铺不一致，请切换后重新导出');
  const rows = attributeRowsFromSchema(schema);
  if (!rows.length) throw Error('这个类目没有返回属性，请确认选的是最末一级类目');
  return rows;
}
