/**
 * 归档的判定与「估与实际」（DL-47、DL-49，TK-5、TK-6，ADR-0063 决策 4、9）：三关——核验一致（X4）、棘轮无新增（U8）、
 * 草图指纹与认可记录一致（DL-35）——各给一行结论；认可时记下的影响面与实际改了的模块对比。纯函数：
 * 核验、门禁错误、指纹比对与描述指纹都由调用方算好传进来（页面、写端点、命令行同一套）。
 */
import type { DesignEstimate, DesignStatus } from '../design'
import { driftText, type ApprovalDrift, type TransitionContext } from './approval'
import type { Issue, ModelIndex, SketchEntity } from '../types'
import { principleIssues, rootVersionIssues } from '../principles/check'
import { flattenSketch } from './check'
import { archiveVerdict } from './lifecycle'
import type { SketchCheck } from './types'

export type ArchiveGateKey = 'consistent' | 'ratchet' | 'drift'

export interface ArchiveGate {
  key: ArchiveGateKey
  /** 关名（任务单头、归档预览） */
  label: string
  ok: boolean
  /** 一句说明：过时说过了什么，不过时说差在哪 */
  detail: string
  /** 没判（棘轮要算整份代码事实，前后两关没过时不算） */
  skipped?: boolean
}

export interface ArchiveGates {
  gates: ArchiveGate[]
  /** 三关全绿 */
  ok: boolean
  /** 第一道没过的关（「归档」灰时的提示） */
  first: ArchiveGate | null
}

export const ARCHIVE_GATE_LABELS: Record<ArchiveGateKey, string> = { consistent: '核验一致', ratchet: '棘轮无新增、关系已证实', drift: '草图指纹一致' }

export interface ArchiveGateInput {
  /** 本设计各张草图对当前版本的核验（按原严重度，DL-45 的门禁降级不作用于这里） */
  checks: readonly SketchCheck[]
  /** 当前版本的门禁错误（U8：rule.new、cycle.grew）；代码事实不可得时为 null；没算（undefined）时这一关记「暂不判」 */
  gateErrors?: readonly { message: string }[] | null
  /** gateErrors 为 null 时的原因 */
  ratchetUnknown?: string
  /** DL-88：本设计新增或改指的关系里，代码事实里未证实或当前版本没有的（「A → B」）；没算时不给 */
  unproven?: readonly string[]
  /** 认可指纹比对（DL-35） */
  drift: ApprovalDrift
}

/**
 * DL-47：棘轮要不要算——它要读整份源码算治理报告（秒级），核验一致与草图指纹两关都过了才值得算；
 * 调用方先用 needsRatchet 判，再决定传不传 gateErrors
 */
export const needsRatchet = (checks: readonly SketchCheck[], drift: ApprovalDrift): boolean => !!checks.length && checks.every(c => archiveVerdict(c).ok) && drift.intact

/** DL-47：三关各一行 */
export function archiveGates(input: ArchiveGateInput): ArchiveGates {
  const verdicts = input.checks.map(archiveVerdict)
  const bad = verdicts.find(v => !v.ok)
  const consistent: ArchiveGate = !input.checks.length
    ? { key: 'consistent', label: ARCHIVE_GATE_LABELS.consistent, ok: false, detail: '设计没有草图，没有可核验的意图' }
    : bad
      ? { key: 'consistent', label: ARCHIVE_GATE_LABELS.consistent, ok: false, detail: `草图「${bad.check.mount ?? bad.check.sketch}」${bad.reason}` }
      : { key: 'consistent', label: ARCHIVE_GATE_LABELS.consistent, ok: true, detail: `${input.checks.length} 张草图与当前版本一致` }
  const errs = input.gateErrors
  const ratchet: ArchiveGate =
    errs === undefined
      ? { key: 'ratchet', label: ARCHIVE_GATE_LABELS.ratchet, ok: false, skipped: true, detail: '核验一致与草图指纹两关过了再判' }
      : errs === null
      ? { key: 'ratchet', label: ARCHIVE_GATE_LABELS.ratchet, ok: false, detail: input.ratchetUnknown ?? '代码事实不可得，判断不了棘轮' }
      : errs.length
        ? { key: 'ratchet', label: ARCHIVE_GATE_LABELS.ratchet, ok: false, detail: `规则有 ${errs.length} 条新违反：${errs[0].message}` }
        : input.unproven?.length
          ? {
              key: 'ratchet',
              label: ARCHIVE_GATE_LABELS.ratchet,
              ok: false,
              detail: `本设计的关系有 ${input.unproven.length} 条在代码事实里未证实（只改了描述、代码没跟上？）：${input.unproven.slice(0, 3).join('、')}`,
            }
          : { key: 'ratchet', label: ARCHIVE_GATE_LABELS.ratchet, ok: true, detail: `规则没有新违反${input.unproven ? '，本设计的关系在代码事实里都已证实（必要条件）' : ''}` }
  const drift: ArchiveGate = { key: 'drift', label: ARCHIVE_GATE_LABELS.drift, ok: input.drift.intact, detail: driftText(input.drift) }
  const gates = [consistent, ratchet, drift]
  // 第一道没过的关：判过的优先（暂不判的棘轮不挡在没过的指纹关前面）
  const first = gates.find(g => !g.ok && !g.skipped) ?? gates.find(g => !g.ok) ?? null
  return { gates, ok: !first, first }
}

/** 三关的结果交给迁移表（DL-32）的条件 */
export const gateContext = (g: ArchiveGates, drift: ApprovalDrift): TransitionContext => ({
  consistent: g.gates[0].ok,
  ratchet: g.gates[1].ok,
  drift,
})

/** DL-49：两份「模块 → 描述指纹」之间改了、删了、新加的模块（各自按 ID 排序） */
export function changedModules(before: Readonly<Record<string, string>>, after: Readonly<Record<string, string>>) {
  const changed = Object.keys(before)
    .filter(id => id in after && after[id] !== before[id])
    .sort()
  const removed = Object.keys(before)
    .filter(id => !(id in after))
    .sort()
  const added = Object.keys(after)
    .filter(id => !(id in before))
    .sort()
  return { changed, removed, added }
}

/**
 * DL-49（收尾 S2）：本设计覆盖的模块——各张草图的挂载点、草图里的模块，以及它们在当前版本里的后代。
 * 「认可以来的改动」里落在这里的归第一组（本设计的），新加的模块落在这里也算本设计的
 */
export function designCover(entities: readonly SketchEntity[], index: ModelIndex): Set<string> {
  const roots = new Set<string>()
  for (const e of entities) {
    roots.add(e.def.mount)
    for (const m of flattenSketch(e)) roots.add(m.id)
  }
  const out = new Set(roots)
  for (const id of index.modules.keys()) if ((index.pathOf.get(id) ?? []).some(a => roots.has(a))) out.add(id)
  return out
}

export interface EstimateGap {
  /** 认可时记下了估算 */
  recorded: boolean
  /** 估牵动的模块数；全是新框时为 null（「新」，不给数） */
  estimated: number | null
  /** 实际：第一组与第二组的合计（同期其他改动不计） */
  actual: number
  /** 认可时就有、描述变了或删了的（不含同期其他改动） */
  touched: string[]
  /** 新加的模块（本设计覆盖里的） */
  added: string[]
  /** 估了没改 */
  spared: string[]
  /** 改了没估（本设计覆盖里改了、认可时没估到的） */
  missed: string[]
  /** 第一组：本设计覆盖的（草图模块及后代、新加），改了与新加的 */
  covered: string[]
  /** 第二组：估算内的（不在覆盖里、在估的直接改动与一跳里；第二十五轮前的估算为传入闭包） */
  closure: string[]
  /** 第三组：同期其他改动（两者之外），单列、不计入实际与差 */
  others: string[]
}

/** DL-49：认可时的估算与此刻当前版本的描述指纹对比；cover 为本设计覆盖的模块（designCover） */
export function estimateGap(estimate: DesignEstimate | undefined, now: Readonly<Record<string, string>>, cover: ReadonlySet<string>): EstimateGap {
  if (!estimate) return { recorded: false, estimated: null, actual: 0, touched: [], added: [], spared: [], missed: [], covered: [], closure: [], others: [] }
  const { changed, removed, added: fresh } = changedModules(estimate.current, now)
  const touchedAll = [...changed, ...removed].sort()
  const est = new Set(estimate.modules)
  const all = [...touchedAll, ...fresh].sort()
  const covered = all.filter(id => cover.has(id))
  const closure = all.filter(id => !cover.has(id) && est.has(id))
  const mine = new Set([...covered, ...closure])
  const touched = touchedAll.filter(id => mine.has(id))
  const hit = new Set(touchedAll)
  return {
    recorded: true,
    estimated: estimate.fresh ? null : estimate.modules.length,
    actual: covered.length + closure.length,
    touched,
    added: fresh.filter(id => mine.has(id)),
    spared: [...est].filter(id => !hit.has(id)).sort(),
    missed: touched.filter(id => cover.has(id) && !est.has(id)),
    covered,
    closure,
    others: all.filter(id => !mine.has(id)),
  }
}

/** 归档预览的一行：「认可时估牵动 N · 实际改了 N′」，同期其他改动单列一句 */
export function gapLine(g: EstimateGap): string {
  if (!g.recorded) return '认可时没有记下估算，无从比对'
  return `认可时估直接改动与一跳 ${g.estimated === null ? '新' : g.estimated} · 实际改了 ${g.actual}${g.added.length ? `（其中新加 ${g.added.length}）` : ''}${g.others.length ? ` · 另有同期其他改动 ${g.others.length}` : ''}`
}

/** DL-50：归档预览（写端点算、页面与命令行同一份）——三关、估与实际、将写确认记录的模块、将晋升替换的持久草图；不能归档时带原因 */
export interface ArchivePreview {
  status: DesignStatus
  gates: ArchiveGates
  gap: EstimateGap
  covered: string[]
  promotes: string[]
  reason?: string
  /** X48：晋升合并——每个被替换的持久草图，按 ID 保留了哪些模块的哪些字段 */
  promotion?: PromotionSummary[]
  /** X50：将写进人拥有的意图文件的每一处（分层、角色、骨架名称；去重的分层） */
  intent?: { file: string; what: string }[]
  /** X49：晋升前后当前版本 lint:model 的问题数（三关的另两关过了才算，同棘轮） */
  lint?: LintDelta
  /** lint 没算或算不了的原因 */
  lintNote?: string
}

/** X48：一份晋升合并的摘要（归档预览「写入」节） */
export interface PromotionSummary {
  /** 被替换的持久草图 ID */
  target: string
  /** 写到哪个文件（相对项目描述目录） */
  file: string
  /** 按 ID 对上、保留了字段的模块数与字段总数 */
  modules: number
  fields: number
  /** 被合并的人拥有文件（2-3：分层去重等）——由意图晋升补上 */
  notes?: string[]
}

/** X49：一份描述的问题数（错误、提醒）与各代码的条数 */
export interface LintCount {
  errors: number
  warnings: number
  byCode: Record<string, number>
}

/** X49：晋升前后的对比；grew 为提醒数增加（预览标红，人看过再确认，不拦归档） */
export interface LintDelta {
  before: LintCount
  after: LintCount
  grew: boolean
  /** 增加了的代码：前 → 后 */
  increased: { code: string; before: number; after: number }[]
}

/** X49：问题清单 → 计数（info 不计） */
export function lintCount(issues: readonly { severity: string; code: string }[]): LintCount {
  const byCode: Record<string, number> = {}
  let errors = 0
  let warnings = 0
  for (const i of issues) {
    if (i.severity === 'error') errors++
    else if (i.severity === 'warning') warnings++
    else continue
    byCode[i.code] = (byCode[i.code] ?? 0) + 1
  }
  return { errors, warnings, byCode }
}

/**
 * 验收 #3：归档 lint 对比计的口径——lint:model 对「当前版本」那一项里按文件能算的部分：
 * 模型自身、源码归属与治理（调用方给），加原则类核对（归档会晋升结论，要算进来）。
 * 不含 lint:model 另算的：设计各轮与草图版本、人拥有文件指纹、写日志、来源锚点、清晰度——所以两边总数可以不同，预览文字写明。
 */
export function archiveLintIssues(index: Pick<ModelIndex, 'principles'>, issues: readonly Issue[]): Issue[] {
  return [...issues, ...(index.principles ? [...rootVersionIssues(index), ...principleIssues(index)] : [])]
}

/** 预览里 lint 对比的口径说明（与 lint_model 总数不同的原因） */
export const ARCHIVE_LINT_SCOPE = '只计当前版本的模型、源码归属、治理与原则类；lint_model 另含设计各轮、草图版本、人拥有文件指纹、写日志与来源锚点，总数可以不同'

/** X49：前后对比——错误或提醒数增加即 grew，列出增加了的代码 */
export function lintDelta(before: LintCount, after: LintCount): LintDelta {
  const codes = new Set([...Object.keys(before.byCode), ...Object.keys(after.byCode)])
  const increased = [...codes]
    .map(code => ({ code, before: before.byCode[code] ?? 0, after: after.byCode[code] ?? 0 }))
    .filter(x => x.after > x.before)
    .sort((a, b) => b.after - b.before - (a.after - a.before) || a.code.localeCompare(b.code))
  return { before, after, grew: after.errors > before.errors || after.warnings > before.warnings, increased }
}

/** X49：预览里的一行「归档前 N 个提醒 → 归档后 N′」 */
export function lintLine(d: LintDelta): string {
  const part = (c: LintCount) => `${c.errors} 个错误、${c.warnings} 个提醒`
  return `lint:model（当前版本）归档前 ${part(d.before)} → 归档后 ${part(d.after)}${d.grew ? `（增加：${d.increased.map(x => `${x.code} ${x.before}→${x.after}`).join('、')}）` : ''}`
}

/** DL-50：归档预览的文字版（命令行 `arch sketch preview`）：三关、估与实际、写入（确认记录、晋升合并保留了什么）、lint 前后 */
export function archivePreviewText(p: ArchivePreview): string {
  const out = [
    ...p.gates.gates.map(g => `${g.skipped ? '–' : g.ok ? '✓' : '✗'} ${g.label} · ${g.detail}`),
    gapLine(p.gap),
    `确认记录 ${p.covered.length} 个模块`,
    ...(p.promotion ?? []).map(x => `晋升合并 ${x.target} → ${x.file}：按 ID 保留了 ${x.modules} 个模块的 ${x.fields} 处字段${x.notes?.length ? `；${x.notes.join('；')}` : ''}`),
    ...(p.intent ?? []).map(x => `写意图 ${x.file}：${x.what}`),
    ...(p.lint ? [`${p.lint.grew ? '⚠ ' : ''}${lintLine(p.lint)}`, `  口径：${ARCHIVE_LINT_SCOPE}`] : p.lintNote ? [`lint 对比：${p.lintNote}`] : []),
  ]
  if (p.reason) out.push(`不能归档：${p.reason}`)
  return out.join('\n')
}
