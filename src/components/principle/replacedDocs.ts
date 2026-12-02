/**
 * 「已由结构取代」的文档（第二十九轮 ⑰；负责人 12-02：方案 md 由结构替代，md 只作来源与导出物）。
 * 【待定】去向是负责人在讨论里定的、数据里还没有出处；接上数据（principles/ 的 sources 或文档头标注）之前先列在这里，见报告「交协调者裁」。
 */
export interface ReplacedDoc {
  path: string
  name: string
  /** 去向：退役 / 改为生成 */
  fate: string
}

export const REPLACED_DOCS: ReplacedDoc[] = [
  { path: 'docs/03-architecture.md', name: '架构概览（模块表）', fate: '退役' },
  { path: 'docs/04-description-format.md', name: '描述格式（字段表）', fate: '改为生成' },
]
