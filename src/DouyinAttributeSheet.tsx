import { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, LoaderCircle, RefreshCw } from 'lucide-react';
import { CategoryField } from './CategoryPicker';
import { platformMeta } from './platforms';
import type { Shop } from './types';

/**
 * 按类目导出属性清单。
 *
 * 为什么需要它：抖店每个叶子类目的属性集合都不一样（轮胎 24 项、手机数据线 19 项、
 * 服饰又是另一套），模板里写死任何一套都只对一个类目有效。这里直接读后台 schema，
 * 把「属性名称 / 后台必填 / 填写说明」按后台原样导出，粘进商品模板的属性区即可。
 */
export function DouyinAttributeSheet() {
  const [shops, setShops] = useState<Shop[]>([]);
  const [shopId, setShopId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [categoryPath, setCategoryPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ path: string; count: number; required: number } | null>(
    null,
  );

  useEffect(() => {
    let alive = true;
    void window.desktop
      .load()
      .then((workspace) => {
        if (!alive) return;
        const douyin = (workspace.shops || []).filter(
          (shop) => shop.platform === 'douyin' && platformMeta(shop.platform).enabled,
        );
        setShops(douyin);
        setShopId((current) => current || douyin[0]?.id || '');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const exportSheet = useCallback(async () => {
    if (!shopId || !categoryId) {
      setError('先选抖店店铺和最末一级类目');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await window.desktop.douyinAttributeSheet({
        shopId,
        categoryId,
        categoryPath,
      });
      setSaved(result);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '导出失败，请重试');
    } finally {
      setBusy(false);
    }
  }, [shopId, categoryId, categoryPath]);

  return (
    <section className="attribute-sheet" aria-label="按类目导出属性清单">
      <div className="template-section-head">
        <span className="template-step">抖店</span>
        <h3>按类目导出属性清单</h3>
      </div>
      <p className="attribute-sheet-desc">
        抖店每个叶子类目的属性、必填项与下拉选项都不同，这里只读取后台字段，不会发布或保存任何商品；换类目时请重新导出。
      </p>

      <div className="attribute-sheet-form">
        {shops.length > 1 ? (
          <label className="attribute-sheet-field">
            <span>目标店铺</span>
            <select
              value={shopId}
              disabled={busy}
              onChange={(event) => {
                setShopId(event.target.value);
                setCategoryId('');
                setCategoryPath('');
                setSaved(null);
                setError('');
              }}
            >
              {shops.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <div className="attribute-sheet-field">
          <span>目标类目</span>
          <div className="category-picker-row">
            <div className={`category-picker-value${categoryPath ? ' filled' : ''}`}>
              {categoryPath || (shopId ? '尚未选择类目' : '请先在店铺管理中添加抖店店铺')}
            </div>
            <div className="category-picker-actions">
              {shopId ? (
                <CategoryField
                  key={shopId}
                  value={categoryPath}
                  shopId={shopId}
                  onChange={(selection) => {
                    setCategoryId(String(selection.id));
                    setCategoryPath(selection.path);
                    setSaved(null);
                  }}
                />
              ) : null}
              <button
                className="button primary"
                type="button"
                onClick={() => void exportSheet()}
                disabled={busy || !categoryId}
              >
                {busy ? (
                  <LoaderCircle size={15} strokeWidth={1.75} aria-hidden="true" className="spin" />
                ) : (
                  <FileSpreadsheet size={15} strokeWidth={1.75} aria-hidden="true" />
                )}
                {busy ? '读取属性中…' : '导出该类目属性表'}
              </button>
              {saved ? (
                <button
                  className="button"
                  type="button"
                  onClick={() => void exportSheet()}
                  disabled={busy}
                  aria-label="重新导出"
                >
                  <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
                  重新导出
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {error ? <p className="env-check-error">{error}</p> : null}
      {saved ? (
        <div className="attribute-sheet-saved">
          <strong>
            已导出 {saved.count} 行属性（后台必填 {saved.required} 行）
          </strong>
          <p>{saved.path}</p>
          <p>
            把「属性名称 / 填写值 /
            后台必填」三列整段粘到商品模板的属性区即可；名称不要改，换类目后请重新导出。
          </p>
        </div>
      ) : null}
    </section>
  );
}
