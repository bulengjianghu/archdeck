/**
 * 原则目录与落点引用的校验（ADR-0099；CL-4、CL-7 的错误级、M34–M36）。由 validate() 调用。
 * 错误：编号重复（后一条丢弃）、版本号不对、失效引用（principle.ref-missing）、基于成环（principle.cycle）。
 * 提示：旧字段 adrs / 不变式 adr（principle.legacy-adr，M35，只在启用了原则链的项目报）。
 * 待办级（引用旧版本、引用已取代、孤儿、无落点）不在这里——它们是核对，由 check.ts 给返工清单（TD-29）。
 */
import { invariantsOf } from '../contract'
import { normalizeConclusionId, parseConclusionRef, principleRefKind } from '../contracts/principles'
import type { ArchModel, ModuleEntity, PrinciplesModel, SourceLoc } from '../types'

type Report = (code: string, message: string, src?: SourceLoc) => void

export interface PrinciplesChecked {
  err: Report
  info: Report
  modules: ReadonlyMap<string, ModuleEntity>
}

function dedupe<T extends { id: string; src: SourceLoc }>(list: readonly T[], what: string, err: Report): T[] {
  const seen = new Map<string, T>()
  for (const x of list) {
    const prev = seen.get(x.id)
    if (prev) err('principle.dup-id', `${what}「${x.id}」重复（先在 ${prev.src.file} 声明），这一条被忽略`, x.src)
    else seen.set(x.id, x)
  }
  return [...seen.values()]
}

/**
 * 校验并规整原则目录；返回去掉重复后的目录（引用错误只报、不删——界面要能显示「失效引用」所在）。
 * 模型里没有 principles/ 但有落点引用结论时，引用全部报 principle.ref-missing。
 */
export function checkPrinciplesModel(input: ArchModel, c: PrinciplesChecked): PrinciplesModel | undefined {
  const prin = input.principles
  const goals = dedupe(prin?.goals ?? [], '目标', c.err)
  const themes = dedupe(prin?.themes ?? [], '主题', c.err)
  const principles = dedupe(prin?.principles ?? [], '原则', c.err)
  const conclusions = dedupe(prin?.conclusions ?? [], '结论', c.err)
  const goalIds = new Set(goals.map(g => g.id))
  const principleIds = new Set(principles.map(p => p.id))
  const byId = new Map(conclusions.map(x => [x.id, x]))
  const themeIds = new Set(themes.map(t => t.id))

  /** 引用一个结论（可钉版本）：不存在 / 版本不存在都是失效引用 */
  const conclusionRef = (raw: string, where: string, src: SourceLoc | undefined) => {
    const { id, version } = parseConclusionRef(raw)
    const target = byId.get(id)
    if (!target) c.err('principle.ref-missing', `${where}引用的结论「${id}」不存在（M35）`, src)
    else if (version !== undefined && !target.versions.some(v => v.v === version))
      c.err('principle.ref-missing', `${where}引用的结论「${id}」没有第 ${version} 版`, src)
  }
  /** 基于：原则或结论 */
  const basisRef = (raw: string, where: string, src: SourceLoc) => {
    const id = normalizeConclusionId(parseConclusionRef(raw).id)
    if (principleIds.has(id)) return
    if (principleRefKind(id) === 'principle' && !byId.has(id)) {
      c.err('principle.ref-missing', `${where}基于的原则「${id}」不存在`, src)
      return
    }
    if (principleRefKind(id) === 'goal') {
      c.err('principle.ref-missing', `${where}的 basedOn 写了目标「${id}」——目标写在 for（为了），basedOn 只收原则或结论（CL-3）`, src)
      return
    }
    conclusionRef(raw, where, src)
  }
  const goalRef = (id: string, where: string, src: SourceLoc) => {
    if (!goalIds.has(id)) c.err('principle.ref-missing', `${where}为了的目标「${id}」不存在`, src)
  }

  for (const p of principles) for (const g of p.for) goalRef(g, `原则「${p.id}」`, p.src)
  for (const x of conclusions) {
    const where = `结论「${x.id}」`
    if (themes.length && !themeIds.has(x.theme)) c.err('principle.ref-missing', `${where}的主题「${x.theme}」没有在 themes 里登记（04 §3.12）`, x.src)
    const nums = x.versions.map(v => v.v)
    if (new Set(nums).size !== nums.length || nums.some((n, i) => n !== i + 1))
      c.err('principle.version', `${where}的版本号应从 1 起连续、不重复（现在是 ${nums.join('、')}）`, x.src)
    if (x.versions.filter(v => v.state === 'current').length > 1)
      c.err('principle.version', `${where}有多个 state: current 的版本——只有最新的现行版是 current，之前的写 old（CL-5）`, x.src)
    // R-05（CL-5）：版本状态的形状——old… → current → 至多一个 target（设计副本里才有 target；根目录不写由 lint 另查，rootVersionIssues）
    else {
      const states = [...x.versions].sort((a, b) => a.v - b.v).map(v => v.state)
      const cur = states.indexOf('current')
      const tgt = states.indexOf('target')
      if (cur < 0 && tgt < 0) c.err('principle.version', `${where}没有现行版（全部是 old）：最新的现行版写 current（CL-5）`, x.src)
      else if (states.filter(s => s === 'target').length > 1 || (tgt >= 0 && tgt !== states.length - 1))
        c.err('principle.version', `${where}的 target 只能是最新一版、至多一个（CL-5）`, x.src)
      else if (cur >= 0 && states.slice(cur + 1).some(s => s !== 'target'))
        c.err('principle.version', `${where}的 current 不是最新一版：current 之后只能跟一个目标版，旧版写在它前面（CL-5）`, x.src)
      else if (cur < 0 && states.slice(0, tgt).some(s => s === 'old'))
        c.err('principle.version', `${where}只有旧版和目标版、没有现行版（CL-5）`, x.src)
    }
    for (const v of x.versions) {
      for (const b of v.basedOn) basisRef(b, `${where}第 ${v.v} 版`, x.src)
      for (const g of v.for ?? []) goalRef(g, `${where}第 ${v.v} 版`, x.src)
    }
    for (const s of x.supersedes ?? []) {
      if (normalizeConclusionId(s) === x.id) c.err('principle.ref-missing', `${where}取代了它自己`, x.src)
      else conclusionRef(s, `${where}的 supersedes `, x.src)
    }
  }

  // CL-4：基于不成环（含跨版本；只看结论之间）
  const edges = new Map<string, string[]>()
  for (const x of conclusions)
    edges.set(
      x.id,
      x.versions.flatMap(v => v.basedOn.map(b => parseConclusionRef(b).id)).filter(id => byId.has(id)),
    )
  const state = new Map<string, 1 | 2>()
  const reported = new Set<string>()
  const visit = (id: string, stack: string[]) => {
    state.set(id, 1)
    for (const to of edges.get(id) ?? []) {
      if (state.get(to) === 1) {
        const cyc = [...stack.slice(stack.indexOf(to)), to]
        const key = [...cyc].sort().join('|')
        if (!reported.has(key)) {
          reported.add(key)
          c.err('principle.cycle', `结论的基于成环：${cyc.join(' → ')}（CL-4）`, byId.get(to)?.src)
        }
      } else if (!state.has(to)) visit(to, [...stack, to])
    }
    state.set(id, 2)
  }
  for (const x of conclusions) if (!state.has(x.id)) visit(x.id, [x.id])

  // M35：落点一侧的引用
  const enabled = !!prin
  for (const m of c.modules.values()) {
    for (const ref of m.conclusions ?? []) conclusionRef(ref, `模块「${m.id}」的 conclusions `, m.src)
    invariantsOf(m).forEach((inv, i) => {
      if (inv.conclusion) conclusionRef(inv.conclusion, `模块「${m.id}」第 ${i + 1} 条不变式`, m.src)
    })
    if (!enabled) continue
    const legacyInv = invariantsOf(m).some(inv => inv.adr !== undefined && !inv.conclusion)
    if (m.adrs?.length || legacyInv)
      c.info(
        'principle.legacy-adr',
        `模块「${m.id}」还在用旧字段${m.adrs?.length ? ` adrs: [${m.adrs.join(', ')}]` : ''}${legacyInv ? `${m.adrs?.length ? '、' : ' '}不变式 adr` : ''}：迁到结论（模块 conclusions、不变式 conclusion，M35）`,
        m.src,
      )
  }
  for (const r of input.rules?.modules ?? []) if (r.conclusion) conclusionRef(r.conclusion, `rules.yaml 里「${r.module}」的规则`, input.rulesSrc)
  for (const r of input.orders ?? []) if (r.conclusion) conclusionRef(r.conclusion, `次序规则「${r.parent}/${r.id}」`, r.src)

  // AN-6：来源登记——同一文档只登记一次；取代者是结论时按失效引用查（ds: / m: 不在这里查）
  const sources: NonNullable<typeof prin>['sources'] = []
  for (const s of prin?.sources ?? []) {
    if (sources.some(x => x.doc === s.doc)) {
      c.err('dup-id', `来源「${s.doc}」登记了不止一次，后面的被忽略`, s.src)
      continue
    }
    sources.push(s)
    if (s.fate === 'replaced' && !s.replacedBy?.length) c.info('principle.source-replaced', `来源「${s.doc}」标了已取代，没写取代它的（replacedBy）`, s.src)
    for (const r of s.replacedBy ?? []) if (!/^(ds|m):/.test(r)) conclusionRef(r, `来源「${s.doc}」的 replacedBy `, s.src)
  }

  if (!enabled) return undefined
  return { goals, themes, principles, conclusions, readonly: [...(prin?.readonly ?? [])], sources }
}
