/**
 * 原则支撑链的索引（ADR-0099；CL-3、CL-5、CL-6；M34–M36）。
 * 输入是校验后的模型（principles/ 目录的合并 + 模块、不变式、规则上的落点）；输出类型契约 `PrinciplesIndex`。
 * 反向关系（基于它的结论、落点清单）都在这里算，描述里只写一个方向（CL-3）。纯函数，换一个前端照样要用 → 模型层。
 */
import { invariantsOf } from '../contract'
import type { ArchModel, PrinciplesModel } from '../types'
import {
  parseConclusionRef,
  type Conclusion,
  type ConclusionId,
  type ConclusionStatus,
  type ConclusionVersion,
  type Landing,
  type PrinciplesIndex,
} from '../contracts/principles'

/** 领域规则落点所在的文档（结论 `rules` 写的编号在这份文档的表格里，EV-22 `sd:<文档>#rule:<编号>`） */
export const DOMAIN_RULES_DOC = 'docs/02-domain.md'

/** 落点引用的写法（EV-22、agent-interface §14） */
export const moduleLandingRef = (module: string) => `m:${module}`
export const invariantLandingRef = (module: string, k: number) => `m:${module}#inv${k}`
export const moduleRuleLandingRef = (module: string) => `u:module:${module}`
export const orderRuleLandingRef = (parent: string, id: string) => `u:order:${parent}/${id}`
export const domainRuleLandingRef = (code: string, doc = DOMAIN_RULES_DOC) => `sd:${doc}#rule:${code}`

/**
 * CL-5：现行版——state 为 current 的最高版本；有 target 新版本时上一版仍是现行。没有 current 版本（只有目标版，新立的结论）为 undefined。
 */
export function currentVersion(c: Pick<Conclusion, 'versions'>): ConclusionVersion | undefined {
  let cur: ConclusionVersion | undefined
  for (const v of c.versions) if (v.state === 'current' && (!cur || v.v > cur.v)) cur = v
  return cur
}

/** 最新一版（目标版存在时就是它） */
export const latestVersion = (c: Pick<Conclusion, 'versions'>): ConclusionVersion | undefined =>
  c.versions.reduce<ConclusionVersion | undefined>((a, v) => (!a || v.v > a.v ? v : a), undefined)

/** 目标版：最新一版且 state 为 target */
export function targetVersion(c: Pick<Conclusion, 'versions'>): ConclusionVersion | undefined {
  const last = latestVersion(c)
  return last?.state === 'target' ? last : undefined
}

/**
 * 「活着的」版本：现行版与目标版（基于、落点按它们算；旧版本不算）。
 */
export const liveVersions = (c: Pick<Conclusion, 'versions'>): ConclusionVersion[] =>
  [currentVersion(c), targetVersion(c)].filter((v): v is ConclusionVersion => !!v)

/** 引用的 ID（去掉 @v<N>）；结论 ID 规整为连字符 */
export const refId = (ref: string): string => parseConclusionRef(ref).id

/**
 * CL-5：取代生效的条件——接替者有现行版（目标态的取代在归档时才生效）。返回 被取代 ID → 接替者 ID。
 */
export function supersededMap(conclusions: readonly Conclusion[]): Map<ConclusionId, ConclusionId> {
  const out = new Map<ConclusionId, ConclusionId>()
  for (const c of conclusions) {
    if (!currentVersion(c)) continue
    for (const s of c.supersedes ?? []) if (!out.has(refId(s))) out.set(refId(s), c.id)
  }
  return out
}

/** CL-5：一条结论的状态 */
export function conclusionStatus(c: Conclusion, superseded: ReadonlyMap<ConclusionId, ConclusionId>): ConclusionStatus {
  if (superseded.has(c.id)) return 'superseded'
  return currentVersion(c) ? 'current' : 'target'
}

/** CL-5：某一版的状态（`--version N`）：现行版 current、目标版 target、其余 old-version；整条已取代时都是 superseded */
export function versionStatus(c: Conclusion, v: number, superseded: ReadonlyMap<ConclusionId, ConclusionId>): ConclusionStatus | undefined {
  const ver = c.versions.find(x => x.v === v)
  if (!ver) return undefined
  if (superseded.has(c.id)) return 'superseded'
  if (currentVersion(c)?.v === v) return 'current'
  if (targetVersion(c)?.v === v) return 'target'
  return 'old-version'
}

/** CL-3：落点由模块 `conclusions`、不变式 `conclusion`、rules.yaml 与次序规则的 `conclusion`、结论版本的 `rules` 反推 */
export function landingsOf(model: Pick<ArchModel, 'modules' | 'rules' | 'orders'>, conclusions: readonly Conclusion[]): Landing[] {
  const out: Landing[] = []
  const push = (kind: Landing['kind'], ref: string, raw: string) => {
    const { id, version } = parseConclusionRef(raw)
    out.push({ kind, ref, conclusion: id, ...(version !== undefined ? { version } : {}) })
  }
  for (const m of model.modules) {
    for (const c of m.conclusions ?? []) push('module', moduleLandingRef(m.id), c)
    invariantsOf(m).forEach((inv, i) => {
      if (inv.conclusion) push('invariant', invariantLandingRef(m.id, i + 1), inv.conclusion)
    })
  }
  for (const r of model.rules?.modules ?? []) if (r.conclusion) push('rule', moduleRuleLandingRef(r.module), r.conclusion)
  for (const r of model.orders ?? []) if (r.conclusion) push('rule', orderRuleLandingRef(r.parent, r.id), r.conclusion)
  for (const c of conclusions) {
    const v = currentVersion(c) ?? targetVersion(c)
    for (const code of v?.rules ?? []) out.push({ kind: 'domain-rule', ref: domainRuleLandingRef(code), conclusion: c.id })
  }
  return out
}

/** 索引（CL-3、CL-6）。`prin` 缺省取 model.principles；没有时返回 undefined（原则链未启用） */
export function principlesIndex(model: Pick<ArchModel, 'modules' | 'rules' | 'orders' | 'principles'>, prin: PrinciplesModel | undefined = model.principles): PrinciplesIndex | undefined {
  if (!prin) return undefined
  const strip = <T extends { src?: unknown }>(x: T): Omit<T, 'src'> => {
    const { src: _src, ...rest } = x
    return rest
  }
  const goals = new Map(prin.goals.map(g => [g.id, strip(g)]))
  const principles = new Map(prin.principles.map(p => [p.id, strip(p)]))
  const conclusions = new Map(prin.conclusions.map(c => [c.id, strip(c) as Conclusion]))
  const list = [...conclusions.values()]
  const superseded = supersededMap(list)
  const basedOnBy = new Map<string, ConclusionId[]>()
  for (const c of list) {
    if (superseded.has(c.id)) continue
    const seen = new Set<string>()
    for (const v of liveVersions(c))
      for (const b of v.basedOn) {
        const id = refId(b)
        if (seen.has(id)) continue
        seen.add(id)
        const arr = basedOnBy.get(id) ?? []
        arr.push(c.id)
        basedOnBy.set(id, arr)
      }
  }
  return {
    goals,
    themes: prin.themes.map(strip),
    principles,
    conclusions,
    landings: landingsOf(model, list),
    readonly: [...prin.readonly],
    sources: prin.sources.map(({ src: _src, ...s }) => s),
    statusOf: id => {
      const c = conclusions.get(refId(id))
      return c ? conclusionStatus(c, superseded) : undefined
    },
    basedOnBy: id => basedOnBy.get(refId(id)) ?? [],
  }
}
