/**
 * 问答卡的引用（DA-3，DL-13）：AI 只写 `{模块, 字段}`，原文由架构台从描述填——AI 抄错、编造的原文进不了卡片。
 * 模块不存在、字段在描述里是空的 → 解析失败，这条引用不显示（DA-12），不替 AI 补。
 * F5（第二十七轮审核）：也可以引一条关系 `{relation}`——原文是「起点 → 终点（类型）：说明」，页面悬停描出、单击选中这条关系。
 */
import { invariantsOf, summaryOf } from '../contract'
import { explainerOf } from '../explainer/lookup'
import type { ModelIndex } from '../types'
import type { Citation } from './protocol'

export const CITE_FIELD_LABELS: Record<Citation['field'], string> = {
  summary: '一句话',
  responsibility: '职责',
  invariants: '不变式',
  principle: '原则',
  abstraction: '切分原则',
  includes: '包含',
  excludes: '不包含',
  dataStructures: '数据结构',
  provides: '提供',
  codeRefs: '代码位置',
  interfaces: '接口',
  relations: '关系',
  explainer: '题解',
  relation: '关系',
}

export type ResolvedCitation =
  | { ok: true; module: string; name: string; field: Citation['field']; text: string; relation?: string }
  | { ok: false; module: string; field: string; reason: string }

export function resolveCitation(index: ModelIndex, cite: Citation): ResolvedCitation {
  const fail = (reason: string): ResolvedCitation => ({ ok: false, module: cite.module, field: cite.field, reason })
  if (cite.field === 'relation') {
    const r = cite.relation ? index.relations.get(cite.relation) : undefined
    if (!r) return fail(`关系「${cite.relation ?? ''}」不存在`)
    const nm = (id: string) => index.modules.get(id)?.name ?? index.actors.get(id)?.name ?? (id === index.rootId ? index.model.system.name : id)
    return {
      ok: true,
      module: r.from,
      name: `${nm(r.from)} → ${nm(r.to)}`,
      field: 'relation',
      relation: r.id,
      text: `${nm(r.from)} → ${nm(r.to)}（${r.type}）${r.description ? `：${r.description}` : ''}`,
    }
  }
  const isRoot = cite.module === index.rootId
  const m = index.modules.get(cite.module)
  if (!m && !isRoot) return fail(`模块「${cite.module}」不存在`)
  const name = m?.name ?? index.model.system.name
  const ok = (text: string | null | undefined) =>
    text?.trim() ? ({ ok: true, module: cite.module, name, field: cite.field, text: text.trim() } as const) : fail(`「${name}」的${CITE_FIELD_LABELS[cite.field]}在描述里是空的`)
  switch (cite.field) {
    case 'summary':
      return ok(m ? summaryOf(m)?.text : index.model.system.description)
    case 'responsibility':
      return ok(m?.responsibility)
    case 'invariants':
      return ok(m ? invariantsOf(m).map(i => i.text).join('；') : null)
    case 'principle':
      return ok(m ? (m.principle ?? m.abstraction) : null)
    case 'abstraction':
      return ok(m ? (m.abstraction ?? m.principle) : null)
    case 'includes':
    case 'excludes':
    case 'dataStructures':
    case 'provides':
    case 'codeRefs':
      return ok(m?.[cite.field]?.join('；'))
    case 'interfaces':
      return ok(
        [...index.interfaces.values()]
          .filter(i => i.owner === cite.module)
          .map(i => (i.signature ? `${i.name}：${i.signature}` : i.name))
          .join('；'),
      )
    case 'relations': {
      const name = (id: string) => index.modules.get(id)?.name ?? index.actors.get(id)?.name ?? id
      const ids = [...(index.outRelations.get(cite.module) ?? []), ...(index.inRelations.get(cite.module) ?? [])]
      return ok(
        ids
          .map(id => index.relations.get(id))
          .filter(r => !!r)
          .map(r => `${name(r.from)} → ${name(r.to)}（${r.type}）${r.description ? `：${r.description}` : ''}`)
          .join('；'),
      )
    }
    case 'explainer':
      return explainerOf(index, cite.module) ? ok(`${name}的题解`) : fail(`「${name}」没有题解`)
  }
}
