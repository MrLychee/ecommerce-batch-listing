import type { ReactNode } from 'react';
import { Modal } from './components';
import { DouyinAttributeSheet } from './DouyinAttributeSheet';

export function TemplateDownload({
  onClose,
  actions,
}: {
  onClose: () => void;
  actions: ReactNode;
}) {
  return (
    <Modal
      title="模板下载"
      subtitle="商品资料、规格清单与图片清单各一页，一份表格对应一件商品"
      onClose={onClose}
      footer={
        <>
          <span className="footer-note">模板无需填写店铺和后台链接</span>
          <button className="button" type="button" onClick={onClose}>
            关闭
          </button>
        </>
      }
    >
      <div className="modal-body template-body">
        <div className="template-download-hero">
          <div className="template-download-copy">
            <strong>选择目标平台并下载模板</strong>
            <span>空白模板用于新建商品，填写示例包含参考数据与内嵌图片</span>
          </div>
          {actions}
        </div>

        <section className="template-section">
          <div className="template-section-head">
            <span className="template-step">01</span>
            <h3>填写商品与不同款式</h3>
          </div>
          <p>
            在商品资料页填写黄色格；规格清单一行填一种，例如拼多多填“紫色＋大号”，抖店填“205/55R16
            91V”。每行分别填价格和库存，“区分方式”填颜色、尺寸或容量，“具体选项”填具体值。只有一种区分方式时第二组留空；无可选款式时两组均留空，编码与图片选填。
          </p>
          <p>
            各平台列略有差异：拼多多含“轮辋直径”，抖店含“商品编码（商家编码）”，天猫无独立编码列（货号走商品编码），按所选平台模板填写即可。表格预留
            20 行，更多组合可复制最后一行继续填写（本机每件最多读取 100 行）。
          </p>
          <div className="template-callout">
            同一平台下，<strong>不同类目也不一定通用</strong>
            ：类目属性、必填项、下拉选项与规格模板可能完全不同（如抖店轮胎与手机数据线）。换类目时请先重新导出该类目的属性清单再填写。
          </div>
        </section>

        <div className="template-attr-wrap">
          <DouyinAttributeSheet />
        </div>

        <div className="template-grid">
          <section className="template-section">
            <div className="template-section-head">
              <span className="template-step">02</span>
              <h3>图片内嵌与导出</h3>
            </div>
            <p>
              图片较多时，可先填文字资料导入
              App，在编辑弹窗批量添加轮播图、详情图和规格图，再点“导出当前商品
              Excel”，系统会自动把图片嵌入表格，方便分享与复用。
            </p>
            <p>
              图片直接保存在工作簿中，无需额外文件夹。推荐 Excel/WPS
              普通浮动图片（左上角放在对应格内，一格一张），也支持 WPS DISPIMG 单元格图片。
            </p>
          </section>

          <section className="template-section">
            <div className="template-section-head">
              <span className="template-step">03</span>
              <h3>保存后选择店铺</h3>
            </div>
            <p>
              同商品保持同一商品编码，重复导入时可核对差异并选择更新或跳过。保存后勾选商品，再选择或添加目标店铺。
            </p>
            <p>
              批量上新支持一次上传多份 Excel，也可以直接选择文件夹，自动匹配表格、主图与详情图。
            </p>
          </section>
        </div>
      </div>
    </Modal>
  );
}
