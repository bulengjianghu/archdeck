/**
 * 原则类核对（ADR-0099 决策 4；CL-7、TD-29、TD-30、M3）——lint:model、返工清单与 desk.todo 同一个纯函数。
 * 这里只出待办级：引用旧版本、引用已取代（待修）；无人引用的原则（待确认）；无落点的结论（提示）。
 * 错误级（失效引用、成环）在 validate.ts；锚点（drift / doc-behind / missing）在 anchors.ts。
 * 「声称落实却违反」「依据变了」不另出件：给原有违规件、需复核件加原则标签（tagViolation、CL-8）。
 */
import { conclusionLabel, parseConclusionRef, type BasisChange, type ConclusionId, type Landing, type PrincipleCheckKind, type PrinciplesIndex } from '../contracts/principles'
import type { Issue, ModelIndex } from '../types'
import { currentVersion, liveVersions, refId, targetVersion } from './index'

export type { BasisChange }

export interface PrincipleFinding {
  kind: PrincipleCheckKind
  /** 稳定键 = 返工项 id = 待办键；`t:<key>` 是它的依据锚点（EV-23） */
  key: string
  /** 引用方（落点 ref、`cl:<ID>`、`pr:<ID>`） */
  owner: string
  /** TD-30：所属模块——引用方是落点时挂落点所在模块；原则 / 结论本身的挂系统（null） */
  module: string | null
  conclusion?: ConclusionId
  /** 引用方钉的版本 */
  version?: number
  /** 被引结论的现行版 */
  current?: number
  /** TD-31：涉及的原则（往上追到的原则 ID） */
  principles: string[]
  /** 人话一句（待办的 conclusion） */
  text: string
}

/** 落点 ref → 所在模块（TD-30）：m:<模块>[#inv<k>] → 模块；u:module:<模块> → 模块；u:order:<父>/<规则> → 父模块；领域规则 → null */
export function landingModule(ref: string): string | null {
  let m = /^m:([^#]+)/.exec(ref)
  if (m) return m[1]
  m = /^u:module:(.+)$/.exec(ref)
  if (m) return m[1]
  m = /^u:order:([^/]+)\//.exec(ref)
  return m ? m[1] : null
}

/** 往上追到的原则（经结论的基于，含现行与目标版；已取代的不走）；结果按出现次序去重 */
export function principlesOf(p: PrinciplesIndex, start: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const walk = (id: string) => {
    const key = refId(id)
    if (seen.has(key)) return
    seen.add(key)
    if (p.principles.has(key)) {
      out.push(key)
      return
    }
    const c = p.conclusions.get(key)
    if (!c) return
    for (const v of liveVersions(c)) for (const b of v.basedOn) walk(b)
  }
  walk(start)
  return out
}

const owned = (l: Landing) => (l.kind === 'module' ? '模块' : l.kind === 'invariant' ? '不变式' : l.kind === 'rule' ? '规则' : '领域规则')

/** CL-7 的待办级核对（索引没有 principles 时为空） */
export function principleFindings(index: Pick<ModelIndex, 'principles'>): PrincipleFinding[] {
  const p = index.principles
  if (!p) return []
  const out: PrincipleFinding[] = []
  const tags = new Map<string, string[]>()
  const tagOf = (id: string) => tags.get(id) ?? (tags.set(id, principlesOf(p, id)), tags.get(id)!)
  const seenKeys = new Map<string, number>()
  const keyed = (base: string) => {
    const n = seenKeys.get(base) ?? 0
    seenKeys.set(base, n + 1)
    return n ? `${base}:${n}` : base
  }

  /** 一处引用（钉没钉版本）对被引结论的判断 */
  const judge = (owner: string, module: string | null, raw: string, who: string) => {
    const { id, version } = parseConclusionRef(raw)
    const c = p.conclusions.get(id)
    if (!c) return // 失效引用是错误，validate.ts 报
    const status = p.statusOf(id)
    const label = conclusionLabel(id)
    if (status === 'superseded') {
      const by = [...p.conclusions.values()].find(x => (x.supersedes ?? []).some(s => refId(s) === id) && currentVersion(x))
      out.push({
        kind: 'principle.ref-superseded',
        key: keyed(`principle.ref-superseded:${owner}`),
        owner,
        module,
        conclusion: id,
        principles: tagOf(id),
        text: `${who}引的 ${label} 已被${by ? ` ${conclusionLabel(by.id)}` : ''}取代`,
      })
      return
    }
    const cur = currentVersion(c)
    // CL-5：有目标版时引用上一版（现行版）不算旧；钉的是现行版或目标版都不算
    if (version === undefined || !cur || version === cur.v || version === targetVersion(c)?.v) return
    out.push({
      kind: 'principle.ref-old',
      key: keyed(`principle.ref-old:${owner}`),
      owner,
      module,
      conclusion: id,
      version,
      current: cur.v,
      principles: tagOf(id),
      text: `${who}引的是 ${label} 第 ${version} 版，现行是第 ${cur.v} 版`,
    })
  }

  for (const l of p.landings) {
    if (l.kind === 'domain-rule') continue // 结论自己的 rules，不是引用
    const m = landingModule(l.ref)
    judge(l.ref, m, l.version !== undefined ? `${l.conclusion}@v${l.version}` : l.conclusion, owned(l))
  }
  for (const c of p.conclusions.values()) {
    if (p.statusOf(c.id) === 'superseded') continue
    const seen = new Set<string>()
    for (const v of liveVersions(c))
      for (const b of v.basedOn) {
        if (p.principles.has(refId(b)) || seen.has(b)) continue
        seen.add(b)
        judge(`cl:${c.id}`, null, b, `结论 ${conclusionLabel(c.id)} `)
      }
  }

  // 无人引用的原则（待确认）：没有现行 / 目标结论基于它
  for (const pr of p.principles.values())
    if (!p.basedOnBy(pr.id).length)
      out.push({ kind: 'principle.orphan', key: `principle.orphan:pr:${pr.id}`, owner: `pr:${pr.id}`, module: null, principles: [pr.id], text: `原则「${pr.name}」没有任何结论基于它` })

  // 无落点的结论（提示，M3）：现行或目标、未取代，没有任何落点（领域规则也算落点）
  const landed = new Set(p.landings.map(l => l.conclusion))
  for (const c of p.conclusions.values()) {
    const st = p.statusOf(c.id)
    if (st === 'superseded' || landed.has(c.id)) continue
    out.push({
      kind: 'principle.no-landing',
      key: `principle.no-landing:cl:${c.id}`,
      owner: `cl:${c.id}`,
      module: null,
      conclusion: c.id,
      principles: tagOf(c.id),
      text: `结论 ${conclusionLabel(c.id)}「${c.name}」没有落点`,
    })
  }
  return out
}

/**
 * CL-7「声称落实却违反」：违规件按规则落点找结论、往上追原则（同一件只加标签，不另出件）。
 * rule = 规则落点 ref（u:module:<模块> 或 u:order:<父>/<规则>）。
 */
export function principlesOfRule(index: Pick<ModelIndex, 'principles'>, rule: string): string[] {
  const p = index.principles
  if (!p) return []
  const out = new Set<string>()
  for (const l of p.landings) if (l.ref === rule) for (const id of principlesOf(p, l.conclusion)) out.add(id)
  return [...out]
}

/** 模块的结论（模块 conclusions 与不变式 conclusion，去重，带钉的版本） */
export function conclusionsOfModule(index: Pick<ModelIndex, 'principles'>, module: string): { id: ConclusionId; version?: number }[] {
  const p = index.principles
  if (!p) return []
  const out = new Map<string, { id: string; version?: number }>()
  for (const l of p.landings) {
    if (l.kind !== 'module' && l.kind !== 'invariant') continue
    if (landingModule(l.ref) !== module) continue
    if (!out.has(l.conclusion)) out.set(l.conclusion, { id: l.conclusion, ...(l.version !== undefined ? { version: l.version } : {}) })
  }
  return [...out.values()]
}

/**
 * lint:model 的原则类条目（AP-78、TD-29）：与返工清单同一批发现——待修、待确认为 warning，无落点合成一条 info。
 * 只对当前版本（设计版本的结论在目标态里，核对由检查单管）。
 */
export function principleIssues(index: Pick<ModelIndex, 'principles'>): Issue[] {
  const all = principleFindings(index)
  const out: Issue[] = all.filter(f => f.kind !== 'principle.no-landing').map(f => ({ severity: 'warning' as const, code: f.kind, message: f.text }))
  const none = all.filter(f => f.kind === 'principle.no-landing')
  if (none.length) out.push({ severity: 'info', code: 'principle.no-landing', message: `${none.length} 条结论无落点（提示，不计件，M3）` })
  return out
}


/** CL-8：since = 确认日期（YYYY-MM-DD）；生效日期晚于它的才算（同一天视为确认时已知） */
export function basisChanges(index: Pick<ModelIndex, 'principles'>, module: string, since: string): BasisChange[] {
  const p = index.principles
  if (!p) return []
  const out: BasisChange[] = []
  for (const ref of conclusionsOfModule(index, module)) {
    const c = p.conclusions.get(ref.id)
    if (!c) continue
    if (p.statusOf(c.id) === 'superseded') {
      const by = [...p.conclusions.values()].find(x => (x.supersedes ?? []).some(s => refId(s) === c.id) && (currentVersion(x)?.at ?? '') > since)
      if (by) out.push({ conclusion: c.id, supersededBy: by.id, text: `依据变了：${conclusionLabel(c.id)} 已被 ${conclusionLabel(by.id)} 取代` })
      continue
    }
    const cur = currentVersion(c)
    if (!cur || cur.v <= 1 || cur.at <= since) continue
    const from = c.versions.filter(v => v.v < cur.v).reduce((a, v) => Math.max(a, v.v), 0)
    out.push({ conclusion: c.id, ...(from ? { from } : {}), to: cur.v, text: `依据变了：${conclusionLabel(c.id)}${from ? ` 第 ${from} 版` : ''} → 第 ${cur.v} 版` })
  }
  return out
}

/**
 * R-05（CL-10）：当前版本根目录的结论只写现行与旧版——目标态由已认可未归档的设计算出，根目录不写 target
 * （写了会和设计算出的目标版叠出两个）。只对当前版本（lint:model 带项目时）；设计副本里的 target 是合法的。
 */
export function rootVersionIssues(index: Pick<ModelIndex, 'principles'>): Issue[] {
  const p = index.principles
  if (!p) return []
  const out: Issue[] = []
  for (const c of p.conclusions.values())
    if (c.versions.some(v => v.state === 'target'))
      out.push({ severity: 'error', code: 'principle.version', message: `结论「${c.id}」在根目录写了 state: target：目标态由已认可的设计算出，根目录只写 current 与 old（CL-10）` })
  return out
}
