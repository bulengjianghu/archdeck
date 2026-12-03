/**
 * 模块摘要（MSU-1–MSU-4，契约「第三轮补充」S2，89 号方案 S2）：给 GIX 卡上落点图的图例——每个模块一句话职责、在哪一层、放在谁下面、
 * 打开架构台选中它的深链。只按描述（与可选的约定草图）查表，不看代码。纯函数
 */
import { summaryOf } from '../contract'
import { moduleName } from '../names'
import type { ModelIndex, ModuleDef } from '../types'

/** 约定草图里的一个模块（接入层按草图父链平铺好，MSU-3）；parentId 缺省或为根挂载即系统根 */
export interface PlannedModuleInput {
  id: string
  parentId?: string
  node: Pick<ModuleDef, 'name' | 'summary' | 'responsibility'>
}

export interface SummaryStratum {
  id: string
  name: string
  /** 声明这一层的父模块（根为系统 ID） */
  parent: string
}

export interface ModuleSummary {
  id: string
  found: boolean
  /** 描述里没有、来自约定草图的新模块（MSU-3） */
  planned: boolean
  name: string | null
  summary: string | null
  /** summary 没写、由 responsibility 首句截断（M30 待提炼） */
  summaryPending: boolean
  /** 最外一层（strata 的第一条） */
  stratum: SummaryStratum | null
  /** 祖先链上的层，从外到内 */
  strata: SummaryStratum[]
  parent: { id: string; name: string } | null
  /** 不含根地址的深链路径（MSU-2） */
  deepLink: string | null
  /** planned 时深链实际选中的描述里的祖先 */
  anchor: { id: string; name: string } | null
}

export interface ModuleSummaries {
  home: string
  modules: ModuleSummary[]
  unknown: string[]
}

const enc = encodeURIComponent

/** MSU-2：项目首页 */
export const projectHome = (project: string): string => `/#/p/${enc(project)}`

/** MSU-2：选中模块的深链——父模块不是根时带 level（N6），sel 用 X1 的 m: 前缀 */
export function moduleDeepLink(index: ModelIndex, project: string, id: string): string {
  const parent = index.modules.get(id)?.parentId ?? index.rootId
  const level = parent === index.rootId ? '' : `level=${enc(parent)}&`
  return `${projectHome(project)}?${level}sel=m:${enc(id)}`
}

/** MSU-1：祖先链（含自己）上每个声明了分层的父模块给的那一层，从外到内 */
function strataAlong(index: ModelIndex, id: string): SummaryStratum[] {
  return (index.pathOf.get(id) ?? []).flatMap(n => {
    const s = index.stratumOf.get(n)
    return s ? [{ id: s.id, name: s.name || s.id, parent: s.parent }] : []
  })
}

const missing = (id: string): ModuleSummary => ({
  id,
  found: false,
  planned: false,
  name: null,
  summary: null,
  summaryPending: false,
  stratum: null,
  strata: [],
  parent: null,
  deepLink: null,
  anchor: null,
})

/**
 * MSU-1–MSU-4：按给的顺序（去重）逐个返回摘要；描述里没有的，在约定草图的模块里时按约定新建（MSU-3），都没有为 found: false（MSU-4）。
 * 草图由接入层平铺（架构治理不依赖意图，rules.yaml）
 */
export function moduleSummaries(index: ModelIndex, project: string, ids: readonly string[], planned: readonly PlannedModuleInput[] = []): ModuleSummaries {
  const located = planned
  const inSketch = new Map(located.map(m => [m.id, m]))
  const nameOf = (id: string) => (index.modules.has(id) || id === index.rootId ? moduleName(index, id) : (inSketch.get(id)?.node.name ?? id))
  /** 草图父链往上，描述里最近的祖先 */
  const anchorOf = (id: string): string => {
    const seen = new Set([id])
    let p = inSketch.get(id)?.parentId
    while (p && !index.modules.has(p) && p !== index.rootId && !seen.has(p)) {
      seen.add(p)
      p = inSketch.get(p)?.parentId
    }
    return p && (index.modules.has(p) || p === index.rootId) ? p : index.rootId
  }

  const modules = [...new Set(ids.map(x => x.trim()).filter(Boolean))].map((id): ModuleSummary => {
    const m = index.modules.get(id)
    if (m) {
      const s = summaryOf(m)
      const strata = strataAlong(index, id)
      return {
        id,
        found: true,
        planned: false,
        name: m.name,
        summary: s?.text ?? null,
        summaryPending: s?.pending ?? false,
        stratum: strata[0] ?? null,
        strata,
        parent: { id: m.parentId, name: nameOf(m.parentId) },
        deepLink: moduleDeepLink(index, project, id),
        anchor: null,
      }
    }
    const planned = inSketch.get(id)
    if (!planned) return missing(id)
    const s = summaryOf(planned.node)
    const anchor = anchorOf(id)
    const strata = anchor === index.rootId ? [] : strataAlong(index, anchor)
    const parentId = planned.parentId ?? index.rootId
    return {
      id,
      found: true,
      planned: true,
      name: planned.node.name ?? id,
      summary: s?.text ?? null,
      summaryPending: s?.pending ?? false,
      stratum: strata[0] ?? null,
      strata,
      parent: { id: parentId, name: nameOf(parentId) },
      deepLink: anchor === index.rootId ? projectHome(project) : moduleDeepLink(index, project, anchor),
      anchor: { id: anchor, name: nameOf(anchor) },
    }
  })
  return { home: projectHome(project), modules, unknown: modules.filter(m => !m.found).map(m => m.id) }
}
