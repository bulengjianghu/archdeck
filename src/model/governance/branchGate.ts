/**
 * 架构检查（GT-1–GT-6，契约 X3，ADR-0094）：同一份描述下 base 与 head 两次实算的治理报告相比，只对新增开火——
 * 新增违规、环度上升、新增未描述依赖、人拥有文件未登记；每条附违反的原则原文（照抄描述，不转述）。
 * 纯函数：两份报告怎么来（按提交取代码事实，I1）在接入层；这里只比较、取原文。
 */
import { invariantsOf } from '../contract'
import { moduleName, orderByKey, stratumByKey } from '../names'
import type { InvariantDef, Issue, ModelIndex, RuleKind, SourceLoc } from '../types'
import type { Cycle, Cyclicity, FileDep, GovernanceReport, ModuleDep, Violation } from './types'

/** 模块：id 给机器、name 给人（契约 §0.2） */
export interface GateModule {
  id: string
  name: string
}

export type PrincipleSource = 'stratum' | 'order' | 'rule' | 'invariant' | 'abstraction'

/** 一句原则原文（GT-3）；at 是出处「<描述目录>/<文件>#<YAML 路径>」 */
export interface GatePrinciple {
  source: PrincipleSource
  text: string
  adr?: string
  at: string
  /** 没有逐条原则时给的背景（父模块的 abstraction，GT-4） */
  fallback?: true
}

export interface GateEvidence {
  from: string
  line: number
  to: string
  via?: string
}

export interface GateViolation {
  key: string
  kind: RuleKind
  from: GateModule
  to: GateModule
  rule: string
  principles: GatePrinciple[]
  evidence: GateEvidence[]
  more: number
  anchor: string
}

export interface GateCycle {
  members: GateModule[]
  principles: GatePrinciple[]
}

export interface GateUndescribed {
  key: string
  from: GateModule
  to: GateModule
  evidence: GateEvidence[]
  more: number
  principles: GatePrinciple[]
  anchor: string
}

/**
 * R3（第二轮，L-89，契约「第二轮补充」）：约定新建的模块——约定草图里写了、描述里还没有，base→head 新加的源码文件里有归属正好是它的父模块的；
 * 只提示、不判红，合入后由说明书任务补进描述。怎么算在交付（rework/sketchAgainst.ts 的 plannedNewModules），这里只带着走
 */
export interface PlannedNewModule {
  /** 草图里的模块 ID */
  id: string
  /** 草图里的模块名 */
  name: string
  /** 描述里的父模块 ID（按草图父链接到的最近祖先） */
  parent: string
  /** 落在父模块下、分给它的新文件（源码根相对路径，排序） */
  files: string[]
}

export interface GateResult {
  verdict: 'green' | 'red'
  summary: string
  violations: GateViolation[]
  violationsKnown: number
  /** A-3（联调 48）：base 有、head 没有了的未豁免违规条数（消掉的；不影响红绿） */
  violationsRemoved: number
  cycles: { base: Cyclicity; head: Cyclicity; grew: boolean; added: GateCycle[] }
  undescribed: GateUndescribed[]
  /** C-1(a)（联调 54，59 §1）：新增的没描述依赖里被约定草图关系覆盖的——约定内的新连线，描述待跟上；不判红 */
  plannedUndescribed: GateUndescribed[]
  /** R3（L-89）：约定新建、代码已落在父模块下的模块；不判红 */
  plannedNewModules: PlannedNewModule[]
  owned: { file: string; state: 'changed' }[]
  counts: { violations: number; cyclesAdded: number; undescribed: number; plannedUndescribed: number; plannedNewModules: number; owned: number }
}

/** 一边的材料：治理报告的子集 */
export type GateSide = Pick<GovernanceReport, 'violations' | 'moduleCycles' | 'cyclicity' | 'undescribed'>

export interface GateInput {
  /** head 的描述（两边共用，I1） */
  index: ModelIndex
  base: GateSide
  head: GateSide
  /** head 的描述问题（取 owned.changed，GT-5） */
  headIssues: readonly Issue[]
  /** 出处前缀：项目描述目录相对架构台的路径，如 model/<项目 ID> */
  modelDir: string
  /** C-1(a)：给了约定草图时，这条模块依赖是否被草图关系覆盖（`arch gate --sketch`，覆盖口径同 SK-6） */
  planned?: (from: string, to: string) => boolean
  /** R3（L-89）：约定新建的模块（调用方按约定草图与新加的文件算好，plannedNewModules） */
  plannedNew?: readonly PlannedNewModule[]
}

const EVIDENCE_LIMIT = 5

const evidenceOf = (files: readonly FileDep[]) => ({
  evidence: files.slice(0, EVIDENCE_LIMIT).map(f => ({ from: f.from, line: f.line, to: f.to, ...(f.via && f.via !== f.to ? { via: f.via } : {}) })),
  more: Math.max(0, files.length - EVIDENCE_LIMIT),
})

const adrText = (adr: number | undefined) => (adr === undefined ? {} : { adr: `ADR-${String(adr).padStart(4, '0')}` })

/** GT-1：违规按键比；已豁免的不算 */
const live = (vs: readonly Violation[]) => vs.filter(v => v.status !== 'allowed')

/** GT-2：环按成员集合比；容忍的环不算 */
const cycleKey = (c: Cycle) => [...c.members].sort().join('\0')

export function compareGate(input: GateInput): GateResult {
  const { index, base, head } = input
  const mod = (id: string): GateModule => ({ id, name: moduleName(index, id) })
  const at = (src: SourceLoc | undefined, field: string) => `${input.modelDir}/${src?.file ?? '?'}#${src?.path ? `${src.path}.${field}` : field}`

  // GT-3：原则原文
  const invariantPrinciples = (kind: RuleKind, ruleAt: string): GatePrinciple[] => {
    const ref = `${kind}:${ruleAt}`
    const out: GatePrinciple[] = []
    for (const m of index.modules.values()) {
      const raw = m.invariants ?? []
      raw.forEach((x, i) => {
        const inv: InvariantDef | undefined = invariantsOf({ invariants: [x] })[0]
        if (inv?.rule === ref) out.push({ source: 'invariant', text: inv.text, ...adrText(inv.adr), at: at(m.src, `invariants.${i}`) })
      })
    }
    return out
  }
  const rulePrinciples = (v: Violation): GatePrinciple[] => {
    const out: GatePrinciple[] = []
    if (v.kind === 'layer') {
      const s = stratumByKey(index, v.at)
      if (s) {
        if (s.admits) out.push({ source: 'stratum', text: s.admits, at: at(s.src, 'admits') })
        if (s.asks) out.push({ source: 'stratum', text: s.asks, at: at(s.src, 'asks') })
        if (!s.admits && !s.asks && s.abstraction) out.push({ source: 'stratum', text: s.abstraction, at: at(s.src, 'abstraction') })
      }
    } else if (v.kind === 'order') {
      const o = orderByKey(index, v.at)
      if (o) out.push({ source: 'order', text: o.text, ...adrText(o.adr), at: at(o.src, 'text') })
    } else {
      const rules = index.model.rules?.modules ?? []
      const i = rules.findIndex(r => r.module === v.at)
      const file = `${input.modelDir}/${index.model.rulesSrc?.file ?? 'rules.yaml'}`
      // 没写 reason 时给规则的机器说明（契约 §3.4）
      out.push({ source: 'rule', text: (i >= 0 && rules[i].reason) || v.reason, at: i >= 0 ? `${file}#modules.${i}${rules[i].reason ? '.reason' : ''}` : file })
    }
    return [...out, ...invariantPrinciples(v.kind, v.at)]
  }
  // GT-4：环与未描述依赖没有逐条原则——从给定模块往上找第一个写了 abstraction 的祖先（不含自身），标 fallback
  const abstractionOf = (start: string | undefined): GatePrinciple[] => {
    for (let id = start; id && id !== index.rootId; id = index.modules.get(id)?.parentId) {
      const m = index.modules.get(id)
      if (m?.abstraction) return [{ source: 'abstraction', text: m.abstraction, at: at(m.src, 'abstraction'), fallback: true }]
    }
    return []
  }
  const parentOf = (id: string) => index.modules.get(id)?.parentId
  /** 环成员的最近公共祖先（不含成员自身） */
  const commonParent = (members: readonly string[]): string | undefined => {
    const paths = members.map(m => (index.pathOf.get(m) ?? []).slice(0, -1))
    if (!paths.length) return undefined
    let lca: string | undefined
    for (let i = 0; i < paths[0].length; i++) {
      const x = paths[0][i]
      if (paths.every(p => p[i] === x)) lca = x
      else break
    }
    return lca
  }

  /** 环的背景：成员的最近公共祖先的原则；公共祖先是根（环跨了根下的层）时给各成员所在父模块的原则，按出处去重 */
  const cyclePrinciples = (members: readonly string[]): GatePrinciple[] => {
    const common = abstractionOf(commonParent(members))
    if (common.length) return common
    const seen = new Set<string>()
    return members.flatMap(m => abstractionOf(parentOf(m))).filter(p => !seen.has(p.at) && !!seen.add(p.at))
  }

  // GT-1：新增违规
  const baseKeys = new Set(live(base.violations).map(v => v.key))
  const headLive = live(head.violations)
  const violations = headLive
    .filter(v => !baseKeys.has(v.key))
    .map(
      (v): GateViolation => ({
        key: v.key,
        kind: v.kind,
        from: mod(v.from),
        to: mod(v.to),
        rule: v.reason,
        principles: rulePrinciples(v),
        ...evidenceOf(v.files),
        anchor: `d:${v.from}->${v.to}`,
      }),
    )
  const violationsKnown = headLive.length - violations.length
  // A-3：消掉的违规（base 的未豁免违规键不在 head 的未豁免违规里）
  const headKeys = new Set(headLive.map(v => v.key))
  const violationsRemoved = [...baseKeys].filter(k => !headKeys.has(k)).length

  // GT-2：环度上升与新出现的环
  const grew = head.cyclicity.modules > base.cyclicity.modules || head.cyclicity.files > base.cyclicity.files
  const baseCycles = new Set(base.moduleCycles.filter(c => !c.tolerated).map(cycleKey))
  const added = head.moduleCycles
    .filter(c => !c.tolerated && !baseCycles.has(cycleKey(c)))
    .map((c): GateCycle => ({ members: c.members.map(mod), principles: cyclePrinciples(c.members) }))

  // GT-4：新增未描述依赖
  const baseUndescribed = new Set(base.undescribed.map(d => d.key))
  const toUndescribed = (d: ModuleDep): GateUndescribed => ({
    key: d.key,
    from: mod(d.from),
    to: mod(d.to),
    ...evidenceOf(d.files),
    principles: abstractionOf(parentOf(d.from)),
    anchor: `d:${d.from}->${d.to}`,
  })
  const newUndescribed = head.undescribed.filter(d => !baseUndescribed.has(d.key))
  // C-1(a)：约定草图关系覆盖的另列，不判红（描述由合入后 C6 判过期、G11 自建任务跟上）
  const isPlanned = (d: ModuleDep) => !!input.planned?.(d.from, d.to)
  const undescribed = newUndescribed.filter(d => !isPlanned(d)).map(toUndescribed)
  const plannedUndescribed = newUndescribed.filter(isPlanned).map(toUndescribed)

  // R3（L-89）：约定新建的模块，只带着走、不判红
  const plannedNewModules = [...(input.plannedNew ?? [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  // GT-5：人拥有文件未登记
  const owned = [...new Set(input.headIssues.filter(i => i.code === 'owned.changed' && i.file).map(i => i.file!))].map(file => ({ file, state: 'changed' as const }))

  const counts = {
    violations: violations.length,
    cyclesAdded: grew ? added.length : 0,
    undescribed: undescribed.length,
    plannedUndescribed: plannedUndescribed.length,
    plannedNewModules: plannedNewModules.length,
    owned: owned.length,
  }
  // GT-6：任一类有新增即红
  const red = violations.length > 0 || grew || undescribed.length > 0 || owned.length > 0
  return {
    verdict: red ? 'red' : 'green',
    summary: summaryOf(counts, grew, violationsRemoved),
    violations,
    violationsKnown,
    violationsRemoved,
    cycles: { base: base.cyclicity, head: head.cyclicity, grew, added },
    undescribed,
    plannedUndescribed,
    plannedNewModules,
    owned,
    counts,
  }
}

/** 一句人话（契约 §3.6 summary） */
function summaryOf(c: GateResult['counts'], grew: boolean, removed = 0): string {
  return [
    c.violations ? `新增 ${c.violations} 处违反架构规矩` : '没有新增违反架构规矩',
    grew ? `环度上升${c.cyclesAdded ? `（新出现 ${c.cyclesAdded} 个环）` : ''}` : '环没有增加',
    c.undescribed ? `新增 ${c.undescribed} 条没描述的依赖` : '没有新增没描述的依赖',
    ...(c.plannedUndescribed ? [`约定内的新连线，描述待跟上 ${c.plannedUndescribed} 条`] : []),
    ...(c.plannedNewModules ? [`约定新建的模块 ${c.plannedNewModules} 个，合入后说明书补上`] : []),
    ...(c.owned ? [`${c.owned} 个人拥有的文件改了没登记`] : []),
    ...(removed ? [`消掉 ${removed} 处违反架构规矩`] : []),
  ].join('；')
}
