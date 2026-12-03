/**
 * 融合 W2 · T2.1（契约 X2、X4，ADR-0094 I1、I3、I5）的接入：
 * - `arch diff`（GD-1–GD-5）：两次只读加载（同 arch gate）+ 两个提交之间改了哪些文件，交给模型层 diffSides（compareGate + compareDiff，任务视角同一个入口，D8）；
 * - `arch sketch-check --sketch <文件>`（SK-1–SK-4）：读入外部草图，包成 {design, file} 交给 parseDesignSketches 与 checkSketches，
 *   核验对象是 I1 在 head 上的加载结果；偏差带稳定键；不判红绿；
 * - `arch slice`（SL-1–SL-8）：画什么由模型层 sliceOf* 算出（纯数据），布局与 SVG 由 vite-node 子进程跑 scripts/export/slice-cli.ts
 *   （ADR-0094「导出走子进程」，仿 arch baseline 调布局量具）；本文件不引布局。
 * 全部只读：不写 ledger、基线、指纹，不改任何工作树。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { changedBetween } from '../checkout'
import { parse as parseYaml } from 'yaml'
import {
  checkSketchAgainstHead,
  diffSides,
  plannedCover,
  type AddedDep,
  load as loadFiles,
  moduleName,
  parseDesignSketches,
  sliceAnchors,
  sliceOfDiff,
  sliceOfModules,
  sliceOfSketch,
  SliceError,
  SLICE_LEGEND,
  type AcceptedDeviation,
  type ChangedFile,
  type DiffResult,
  type GateResult,
  type ModelIndex,
  type PlannedNewModule,
  type SketchDef,
  type SketchDeviation,
  type SliceSpec,
} from '../../src/model'
import { GateError, docHead, loadOne, loadSides, plannedNewOf, type GateOptions, type Side } from './gate'

// ── 两个提交之间改了哪些文件 ──

/** 源码根相对路径的改动清单（checkout.ts 的 changedBetween，任务视角同一条，D8）；取不到为 GateError('checkout') */
export function changedFiles(liveRoot: string, base: string, head: string | null): ChangedFile[] {
  try {
    return changedBetween(liveRoot, base, head)
  } catch (e) {
    throw new GateError('checkout', (e as Error).message)
  }
}

// ── 外部草图（I5） ──

export interface ExternalSketch {
  def: SketchDef
  /** 传入时的文件名（按调用方写的） */
  file: string
  sha1: string
  parseIssues: { message: string; at: string }[]
  /** parseDesignSketches 的结果（design = 草图 ID） */
  entities: ReturnType<typeof parseDesignSketches>
}

/** 读外部草图（SK-1）：架构台草图格式（顶层 sketch:）；读不到、解析不出草图为 GateError('sketch') */
export function readExternalSketch(full: string, shown = full): ExternalSketch {
  let text: string
  try {
    text = fs.readFileSync(full, 'utf8')
  } catch (e) {
    throw new GateError('sketch', `读不到草图文件 ${shown}（${(e as Error).message.split('\n')[0]}）`)
  }
  let id = 'sketch'
  try {
    const raw = parseYaml(text) as { sketch?: { id?: unknown; mount?: unknown } } | null
    if (typeof raw?.sketch?.id === 'string') id = raw.sketch.id
    if (!raw?.sketch) throw new Error('没有顶层 sketch:')
  } catch (e) {
    throw new GateError('sketch', `草图文件 ${shown} 解析不了：${(e as Error).message.split('\n')[0]}`)
  }
  // 包成设计草图的文件（X4）：路径按设计草图的约定写，草图 ID 当设计 ID
  const file = { path: `designs/${id}/sketches/${path.basename(full).replace(/[^A-Za-z0-9._-]/g, '_') || 'sketch.yaml'}`, text }
  const entities = parseDesignSketches([{ design: id, file }])
  const parseIssues = loadFiles([file])
    .issues.filter(i => i.severity === 'error')
    .map(i => ({ message: i.message, at: `${shown}${i.path ? `#${i.path}` : ''}${i.line ? `:${i.line}` : ''}` }))
  if (!entities.length) throw new GateError('sketch', `草图文件 ${shown} 没有可核验的草图${parseIssues[0] ? `：${parseIssues[0].message}` : ''}`)
  return { def: entities[0].def, file: shown, sha1: createHash('sha1').update(text).digest('hex'), parseIssues, entities }
}

/** --accepted：YAML 列表 {deviation, reason}（同 design.yaml 的 accepted） */
export function readAccepted(full: string | undefined): AcceptedDeviation[] {
  if (!full) return []
  let raw: unknown
  try {
    raw = parseYaml(fs.readFileSync(full, 'utf8'))
  } catch (e) {
    throw new GateError('usage', `读不到已认可的偏差 ${full}（${(e as Error).message.split('\n')[0]}）`)
  }
  const list = Array.isArray(raw) ? raw : ((raw as { accepted?: unknown[] } | null)?.accepted ?? [])
  return list.flatMap(x => {
    const a = x as { deviation?: unknown; reason?: unknown }
    return typeof a?.deviation === 'string' ? [{ deviation: a.deviation, reason: typeof a.reason === 'string' ? a.reason : '' }] : []
  })
}

export interface SketchDeviationDoc {
  key: string
  code: string
  severity: SketchDeviation['severity']
  title: string
  message: string
  target: { modules?: { id: string; name: string }[]; relation?: string; interface?: string }
  anchor?: string
  rules: string[]
  accepted?: { reason: string }
  /** SK-3（I5）：关系在 head 的代码事实里已有依赖、只是描述没跟上——降为 info，附文件依赖条数 */
  satisfiedBy?: { code: number }
  /** A-5（联调 54）：描述里已有一条更粗的关系覆盖它（关系 ID 与两端） */
  coveredBy?: { relation: string; from: { id: string; name: string }; to: { id: string; name: string } }
  /** R3（L-89）：约定新建、代码已落在父模块下的模块——missing-module 降为 info */
  plannedNew?: { parent: { id: string; name: string }; files: string[] }
}

export interface SketchCheckResult {
  sketch: { id: string; mount?: string; file: string; sha1: string }
  against: { ref: string; commit: string | null }
  parseIssues: { message: string; at: string }[]
  deviations: SketchDeviationDoc[]
  counts: { error: number; warning: number; info: number }
  consistent: boolean
  /** R3（L-89）：约定新建的模块；没有 base 时为空数组 */
  plannedNewModules: PlannedNewModule[]
}

/** SK-2：人话一句——按种类给模板，只用模块与接口的名字（不出 ID） */
function deviationTitle(index: ModelIndex, def: SketchDef, d: SketchDeviation): string {
  const ms = (d.target.modules ?? []).map(id => `「${nameIn(index, def, id)}」`)
  const rel = d.target.relation ? (def.relations ?? []).find(r => r.id === d.target.relation) : undefined
  const relText = rel ? `「${nameIn(index, def, rel.from)}」到「${nameIn(index, def, rel.to)}」的交互` : '一条交互'
  const itf = d.target.interface
    ? `「${index.interfaces.get(d.target.interface)?.name ?? def.interfaces?.find(x => x.id === d.target.interface)?.name ?? '一个接口'}」`
    : '一个接口'
  switch (d.code) {
    case 'sketch.missing-relation':
      return `约定里有${relText}，现在没有`
    case 'sketch.missing-module':
      return `约定要有「${nameIn(index, def, entityOf(d))}」，现在没有`
    case 'sketch.extra-child':
      return `${ms[0] ?? '一个模块'}下面多出了约定里没有的模块`
    case 'sketch.field':
      return `${ms[0] ?? '一个模块'}的写法和约定不一致`
    case 'sketch.contradiction':
      return `约定和${ms[0] ?? '现有结构'}现在的结构矛盾`
    case 'sketch.missing-interface':
      return `约定的接口${itf}，现在没有`
    case 'sketch.interface-owner':
      return `接口${itf}归谁和约定不一致`
    case 'sketch.missing-implementer':
      return `约定由${ms[0] ?? '一个模块'}实现接口${itf}，现在没有`
    case 'sketch.not-applied':
      return `约定的改动${ms.length ? `（${ms.join('、')}）` : ''}还没做`
    case 'sketch.not-removed':
      return `约定要去掉的「${nameIn(index, def, entityOf(d))}」还在`
    case 'sketch.unplanned':
      return `约定外的新连线：${ms[0] ?? '一个模块'}→${ms[1] ?? '一个模块'}，约定里没有`
    default:
      return replaceIds(index, def, d.message)
  }
}

/** 稳定键里的实体 ID（<种类>:<实体 ID>） */
const entityOf = (d: Pick<SketchDeviation, 'key'>) => d.key.slice(d.key.indexOf(':') + 1)

const nameIn = (index: ModelIndex, def: SketchDef, id: string) =>
  index.modules.has(id) ? moduleName(index, id) : (flatDefs(def.modules).find(m => m.id === id)?.name ?? id)
const flatDefs = (ms: SketchDef['modules'] = []): NonNullable<SketchDef['modules']> => ms.flatMap(m => [m, ...flatDefs(m.children)])

/** 未知种类：原文里的模块 ID 换成名字（长的先换） */
function replaceIds(index: ModelIndex, def: SketchDef, text: string): string {
  const ids = [...new Set([...index.modules.keys(), ...flatDefs(def.modules).map(m => m.id)])].sort((a, b) => b.length - a.length)
  let out = text
  for (const id of ids) if (out.includes(id)) out = out.split(id).join(nameIn(index, def, id))
  return out
}

/** SK-6：结构差异里新增与变方向的模块依赖，交给「约定外」 */
export const addedDepsOf = (d: Pick<DiffResult, 'deps'>): AddedDep[] =>
  [...d.deps.added, ...d.deps.reversed].map(x => ({ key: x.key, from: x.from.id, to: x.to.id, files: x.files }))

/** SK-1–SK-6：外部草图对 head 加载结果的核验；added（base→head 新增的模块依赖）给了才出「约定外」 */
export function checkExternalSketch(
  head: Side,
  ext: ExternalSketch,
  accepted: readonly AcceptedDeviation[],
  added?: readonly AddedDep[] | null,
  plannedNew?: readonly PlannedNewModule[] | null,
): SketchCheckResult {
  const l = head.loaded
  // 核验与 SK-3 降级、SK-5、SK-6、R3 在模型层（checkSketchAgainstHead），任务视角同一份（D8）
  const planned = plannedNew ? { modules: plannedNew, deps: l.deps, owners: l.own.owners } : null
  const r = checkSketchAgainstHead(l.index, ext.entities[0], { accepted, head: l.report, added: added ?? null, planned })
  const deviations: SketchDeviationDoc[] = r.deviations.map(({ deviation: d, code, satisfiedBy, coveredBy, plannedNew: pn }) => {
    const target: SketchDeviationDoc['target'] = {
      ...(d.target.modules ? { modules: d.target.modules.map(id => ({ id, name: nameIn(l.index, ext.def, id) })) } : {}),
      ...(d.target.relation ? { relation: d.target.relation } : {}),
      ...(d.target.interface ? { interface: d.target.interface } : {}),
    }
    // 缺的模块在落点图里画成目标态（m:<它>），锚点指它；其余按关系、第一个模块
    // SK-6：约定外的新连线指差异图里那条依赖（d:<从>-><到>，两端即依赖两端的模块）
    const anchor =
      d.code === 'sketch.unplanned'
        ? `d:${d.target.modules![0]}->${d.target.modules![1]}`
        : d.target.relation
          ? `r:${d.target.relation}`
          : d.code === 'sketch.missing-module'
            ? `m:${entityOf(d)}`
            : d.target.modules?.[0]
              ? `m:${d.target.modules[0]}`
              : undefined
    return {
      key: d.key,
      code: d.code,
      severity: d.severity,
      // A-5（联调 54）：描述里已有更粗的关系覆盖时直说是哪条，不说「描述还没跟上」
      title: pn
        ? `约定新建的「${nameIn(l.index, ext.def, entityOf(d))}」已落在「${nameIn(l.index, ext.def, pn.parent)}」下，合入后说明书补上`
        : coveredBy
          ? `${deviationTitle(l.index, ext.def, d)}（${code ? '代码里已有依赖，' : ''}描述里已有更粗的「${nameIn(l.index, ext.def, coveredBy.from)} → ${nameIn(l.index, ext.def, coveredBy.to)}」（${coveredBy.relation}）覆盖）`
          : code
            ? `${deviationTitle(l.index, ext.def, d)}（代码里已有依赖，描述还没跟上）`
            : deviationTitle(l.index, ext.def, d),
      message: d.message,
      target,
      ...(anchor ? { anchor } : {}),
      rules: d.rules,
      ...(d.accepted ? { accepted: { reason: d.accepted.reason } } : {}),
      ...(satisfiedBy ? { satisfiedBy } : {}),
      ...(pn ? { plannedNew: { parent: { id: pn.parent, name: nameIn(l.index, ext.def, pn.parent) }, files: pn.files } } : {}),
      ...(coveredBy
        ? {
            coveredBy: {
              relation: coveredBy.relation,
              from: { id: coveredBy.from, name: nameIn(l.index, ext.def, coveredBy.from) },
              to: { id: coveredBy.to, name: nameIn(l.index, ext.def, coveredBy.to) },
            },
          }
        : {}),
    }
  })
  const counts = r.counts
  // SK-5（联调 48 A-1）：没核的关系（端点在描述和草图里都没有）列进 parseIssues，不静默跳过
  const skipped = (r.check.skipped ?? []).map(x => ({
    message: `关系「${x.relation}」没核：端点 ${x.ends.join('、')} 在描述和草图里都没有（检查挂载点与模块 ID，04 §3.10）`,
    at: `${ext.file}#${x.at?.path ?? 'sketch.relations'}`,
  }))
  return {
    sketch: { id: ext.def.id, ...(ext.def.mount ? { mount: ext.def.mount } : {}), file: ext.file, sha1: ext.sha1 },
    against: { ref: head.ref, commit: head.commit },
    parseIssues: [...ext.parseIssues, ...skipped],
    deviations,
    counts,
    consistent: counts.error === 0 && counts.warning === 0,
    plannedNewModules: r.plannedNewModules,
  }
}

export interface SketchOptions extends GateOptions {
  /** 草图文件（已按调用方的工作目录解析成绝对路径） */
  sketch: string
  /** 草图文件按调用方写的样子（进 JSON 的 file） */
  sketchShown?: string
  accepted?: string
  /** head（缺省）或 ref */
  against?: string
}

/** `arch sketch-check --sketch`（契约 §4.2）；不判红绿。给了 base（`--base`）时另取 base..head 的结构差异，出「约定外」（SK-6） */
export function runSketchCheck(opts: SketchOptions) {
  const ext = readExternalSketch(opts.sketch, opts.sketchShown)
  const accepted = readAccepted(opts.accepted)
  const headRef = opts.against && opts.against !== 'head' ? opts.against : undefined
  if (!opts.base) {
    const { ready, side } = loadOne(opts, headRef)
    return { ...docHead('arch.sketch-check', opts, ready.project), ...checkExternalSketch(side, ext, accepted) }
  }
  const s = loadSides({ ...opts, head: headRef })
  const { diff: d } = diffSides({
    index: s.head.index,
    base: { report: s.base.report, own: s.base.own, files: s.base.files },
    head: { report: s.head.report, own: s.head.own, files: s.head.files },
    changes: changedFiles(s.ready.liveRoot, s.ready.baseCommit, s.worktree ? null : s.headCommit),
    entryOf: s.head.entryOf,
    modelDir: s.modelDir,
  })
  const r = checkExternalSketch({ loaded: s.head, ref: s.headRef, commit: s.headCommit }, ext, accepted, addedDepsOf(d), plannedNewOf(s, ext.def))
  return { ...docHead('arch.sketch-check', opts, s.ready.project), base: { ref: opts.base, commit: s.ready.baseCommit }, ...r }
}

// ── arch diff（契约 §4.1） ──

export interface DiffOptions extends GateOptions {
  sketch?: string
  sketchShown?: string
  accepted?: string
}

export type DiffDoc = ReturnType<typeof docHead<'arch.diff'>> &
  DiffResult & {
    base: { ref: string; commit: string }
    head: { ref: string; commit: string | null }
    description: { source: 'arch-desk'; commit: string | null }
    sketch: SketchCheckResult | null
  }

/** 差异与（可选）草图核验，另返回 head 的索引与外部草图（slice --diff 叠落点用） */
export function computeDiff(opts: DiffOptions): { doc: DiffDoc; index: ModelIndex; ext?: ExternalSketch; gate: GateResult } {
  const ext = opts.sketch ? readExternalSketch(opts.sketch, opts.sketchShown) : undefined
  const accepted = readAccepted(opts.accepted)
  const s = loadSides(opts)
  const plannedNew = ext?.entities[0] ? plannedNewOf(s, ext.def) : null
  // GD-1–GD-5：与任务视角同一个入口（diffSides，D8）
  const { diff: result, gate } = diffSides({
    index: s.head.index,
    base: { report: s.base.report, own: s.base.own, files: s.base.files },
    head: { report: s.head.report, own: s.head.own, files: s.head.files },
    changes: changedFiles(s.ready.liveRoot, s.ready.baseCommit, s.worktree ? null : s.headCommit),
    entryOf: s.head.entryOf,
    headIssues: s.head.issues,
    modelDir: s.modelDir,
    // 联调 64 A-1：带 --sketch 时约定覆盖的新连线不算「没描述」（同 arch gate --sketch），slice --diff 不再把它画成违规
    ...(ext?.entities[0] ? { planned: plannedCover(s.head.index, ext.entities[0].def), plannedNew: plannedNew ?? [] } : {}),
  })
  const sketch = ext ? checkExternalSketch({ loaded: s.head, ref: s.headRef, commit: s.headCommit }, ext, accepted, addedDepsOf(result), plannedNew) : null
  const doc: DiffDoc = {
    ...docHead('arch.diff', opts, s.ready.project),
    base: { ref: opts.base, commit: s.ready.baseCommit },
    head: { ref: s.headRef, commit: s.headCommit },
    description: { source: 'arch-desk', commit: s.ready.description },
    ...result,
    sketch,
  }
  return { doc, index: s.head.index, ...(ext ? { ext } : {}), gate }
}

export const runDiff = (opts: DiffOptions): DiffDoc => computeDiff(opts).doc

// ── arch slice（契约 X2） ──

export type SliceInput =
  | { mode: 'modules'; modules: string[] }
  | { mode: 'sketch'; sketch: string; sketchShown?: string }
  | { mode: 'diff'; base: string; head?: string; sketch?: string; sketchShown?: string }

export interface SliceOptions extends Omit<GateOptions, 'base'> {
  input: SliceInput
  title?: string
  accepted?: string
  /** 只给 1（契约 --hops 1） */
  hops?: number
}

/** 导出脚本（present.canvas.export）：接入层只经子进程调它，不 import */
export const SLICE_CLI = 'scripts/export/slice-cli.ts'

/**
 * 把定位图的内容交给导出脚本排布、画成 SVG（ADR-0094「导出走子进程」）：内容经 stdin 给，SVG 写进临时文件再读回
 * （vite-node 跑完就退出，经管道交回的大输出会被截在 8 KB）
 */
export function renderSliceProcess(root: string, spec: SliceSpec, env: NodeJS.ProcessEnv = process.env): string {
  const cli = path.join(root, SLICE_CLI)
  if (!fs.existsSync(cli)) throw new GateError('usage', `导出脚本不在：${SLICE_CLI}`)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-slice-'))
  const file = path.join(dir, 'slice.svg')
  try {
    execFileSync(path.join(root, 'node_modules', '.bin', 'vite-node'), [cli, '--', file], {
      cwd: root,
      env,
      input: JSON.stringify(spec),
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    if (!fs.existsSync(file)) throw new GateError('render', '导出脚本没有给出 SVG')
    return fs.readFileSync(file, 'utf8')
  } catch (e) {
    if (e instanceof GateError) throw e
    const err = e as { stderr?: Buffer; message: string }
    throw new GateError('render', `定位图没画成：${(err.stderr?.toString('utf8') || err.message).trim().split('\n').slice(-3).join(' ')}`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** `arch slice`（契约 §2.1）：0 出图、2 没出成；不判红绿 */
export function runSlice(opts: SliceOptions) {
  if (opts.hops !== undefined && opts.hops !== 1) throw new GateError('usage', `--hops 只支持 1（给的是 ${opts.hops}）`)
  const inp = opts.input
  let spec: SliceSpec
  let project: string
  let input: Record<string, unknown>
  try {
    if (inp.mode === 'diff') {
      const { doc, index, ext } = computeDiff({ ...opts, base: inp.base, head: inp.head, sketch: inp.sketch, sketchShown: inp.sketchShown })
      project = doc.project
      const devs = ext && doc.sketch ? toDeviations(doc.sketch) : []
      spec = sliceOfDiff(index, doc, ext ? { def: ext.def, deviations: devs } : undefined, opts.title)
      input = { mode: 'diff', base: doc.base.commit, head: doc.head.commit, ...(inp.sketchShown ? { sketch: inp.sketchShown } : {}) }
    } else {
      const ext = inp.mode === 'sketch' ? readExternalSketch(inp.sketch, inp.sketchShown) : undefined
      const { ready, side } = loadOne({ ...opts, base: '' })
      project = ready.project
      if (inp.mode === 'modules') {
        spec = sliceOfModules(side.loaded.index, inp.modules, opts.title)
        input = { mode: 'modules', modules: inp.modules }
      } else {
        const r = checkExternalSketch(side, ext!, readAccepted(opts.accepted))
        spec = sliceOfSketch(side.loaded.index, ext!.def, toDeviations(r), opts.title)
        input = { mode: 'sketch', sketch: ext!.file, head: side.commit }
      }
    }
  } catch (e) {
    if (e instanceof SliceError) throw new GateError('slice', e.message)
    throw e
  }
  // 导出脚本只排布、画图，不读项目：给本进程的环境（PATH 等），不给项目的
  const svg = renderSliceProcess(opts.root, spec)
  return { ...docHead('arch.slice', { ...opts, base: '' }, project), input, title: spec.title, svg, anchors: sliceAnchors(spec), legend: SLICE_LEGEND }
}

/** 核验结果里的偏差换回模型层的形状（只用到 severity 与 target） */
export const toDeviations = (r: SketchCheckResult): SketchDeviation[] =>
  r.deviations.map(d => ({
    key: d.key,
    code: d.code as SketchDeviation['code'],
    severity: d.severity,
    rules: d.rules,
    message: d.message,
    target: {
      ...(d.target.modules ? { modules: d.target.modules.map(m => m.id) } : {}),
      ...(d.target.relation ? { relation: d.target.relation } : {}),
      ...(d.target.interface ? { interface: d.target.interface } : {}),
    },
  }))
