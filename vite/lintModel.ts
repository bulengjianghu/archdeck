/**
 * 校验架构描述（lint:model）的出口函数（T6 N9，AP-42，议）：命令行 `npm run lint:model [-- <项目目录>] [--project <ID>] [--json]` 与 MCP `lint_model` 调同一个函数、
 * 同一份 JSON（generatedAt 之外逐字相同）；命令行不带 --json 时按 lintText 逐行打印（与原来的输出一致）。
 * 校验口径见 scripts/lint-model.ts 的文件头：设计版本逐轮、草图版本逐张、当前版本附源码归属、架构治理、指纹与写日志。
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  SCHEMA_VERSION,
  TOOL_NAME,
  assignFiles,
  checkSketches,
  clarityIssues,
  contractCoverage,
  contractNote,
  gateSeverity,
  governanceReport,
  evolutionStats,
  withStrataEvolution,
  loadModel,
  portIssues,
  principleIssues,
  rootVersionIssues,
  anchorIssues,
  checkAnchors,
  reviewCounts,
  unclassifiedRelations,
  parseDesignSketches,
  sketchLifetime,
  sourceDeltaNote,
  validateSketch,
  sourceIssues,
  intentAhead,
  type AcceptedDeviation,
  type GovernanceReport,
  type Issue,
  type RawFile,
  type SketchCheck,
  type ModelIndex,
} from '../src/model'
import { projectDirs } from './modelProjects'
import {
  DESIGNS_DIR,
  designSketches,
  SKETCHES_DIR,
  listDesigns,
  readModelDir,
  baselineIndex,
  readSketchVersion,
  resolveModelRoot,
  type ModelPayload,
} from './readModelDir'
import { historyOptions, readSourceHistory } from './readHistory'
import { readSourceTree } from './readSource'
import { readAnchoredDocs } from './readDocs'
import { readModelAt } from './readGit'
import { readCodeDeps } from './readDeps'
import { GOVERNANCE_DIR, governanceDir, measureClarityProcess, ownedIssues, readBaseline } from './governanceStore'
import { JOURNAL_FILE } from './write/atomic'
import { activeEarly } from './writeModel'

export interface LintOptions {
  /** 包目录（源码读取、量具） */
  root: string
  /** model/ 根；缺省按环境变量解析 */
  modelRoot?: string
  /** 只校验这个目录（相对 cwd） */
  dir?: string
  /** 只校验这个项目（model 根下） */
  project?: string
  cwd?: string
}

export interface LintEntry {
  dir: string
  errors: number
  warnings: number
  /** 列出的问题：错误、提醒，与清晰度变好（clarity.fell）的信息 */
  issues: Issue[]
  /** 摘要行（命令行打印的那一行） */
  summary: string
  /** 目录里没有 YAML 文件 */
  empty?: string
}

export interface LintDoc {
  schemaVersion: typeof SCHEMA_VERSION
  kind: 'arch.lint.model'
  tool: string
  project: string | null
  generatedAt: string
  /** 0 个错误 */
  ok: boolean
  errors: number
  warnings: number
  /** design.yaml 的问题（按 error 计） */
  design: { file: string; message: string }[]
  entries: LintEntry[]
  /** 没找到项目 */
  fatal?: string
}

/** 命令行的逐行输出（stdout 行与 stderr 行分开；与改写前的输出一致） */
export function lintText(doc: LintDoc): { out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  if (doc.fatal) return { out, err: [doc.fatal] }
  for (const d of doc.design) out.push(`  error   ${d.file}  ${d.message}  [design]`)
  for (const e of doc.entries) {
    if (e.empty) {
      err.push(e.empty)
      continue
    }
    for (const i of e.issues) {
      const where = i.file ? `${e.dir}/${i.file}${i.line ? `:${i.line}` : ''}` : '(全局)'
      out.push(`  ${i.severity === 'error' ? 'error  ' : i.severity === 'info' ? 'info   ' : 'warning'} ${where}  ${i.message}  [${i.code}]`)
    }
    out.push(e.summary)
  }
  return { out, err }
}

export function runLintModel(opts: LintOptions): LintDoc {
  const root = opts.root
  const modelRoot = opts.modelRoot ?? resolveModelRoot(root)
  const registry = projectDirs(modelRoot)
  /** 描述目录 → 项目 ID（只有它们附带源码归属等当前版本的核对） */
  const idOf = new Map([...registry].map(([id, dir]) => [dir, id]))
  const dirsToLint = opts.dir
    ? [path.resolve(opts.cwd ?? process.cwd(), opts.dir)]
    : opts.project
      ? [registry.get(opts.project) ?? path.join(modelRoot, opts.project)]
      : [...registry.values()]
  const doc: LintDoc = {
    schemaVersion: SCHEMA_VERSION,
    kind: 'arch.lint.model',
    tool: TOOL_NAME,
    project: opts.project ?? (opts.dir ? path.basename(path.resolve(opts.cwd ?? process.cwd(), opts.dir)) : null),
    generatedAt: new Date().toISOString(),
    ok: true,
    errors: 0,
    warnings: 0,
    design: [],
    entries: [],
  }
  /** 当前版本目录 → 项目 ID（只有它们附带源码归属警告） */
  const currentOf = new Map<string, string>()
  /** 要校验的目录；草图版本不是目录，由 readSketchVersion 给出载荷；设计各轮附本设计的草图与认可的偏差（X4） */
  interface Entry {
    dir: string
    payload?: Pick<ModelPayload, 'dir' | 'files'>
    sketches?: { design: string; file: RawFile }[]
    accepted?: Map<string, readonly AcceptedDeviation[]>
    /** 草图版本自己是尺子，不核验 */
    skipSketches?: boolean
    /** X14：草图版本逐张校验（格式错误为 error，语义提示为 warning） */
    validate?: { design: string; project: string; fallback?: { index: ModelIndex; label: string; report: boolean } }
    /** 项目描述目录（草图偏差的位置相对它） */
    project?: string
    /** DL-45：对当前版本核验已认可设计的草图——偏差按门禁口径降为提醒、标「任务单待做」 */
    gate?: boolean
    /** X50、DL-45：提前生效中的设计（已认可）写了的意图——相对代码的偏差降为提醒、标「意图已先行」 */
    early?: { design: string; keys: string[] }[]
  }
  const dirs: Entry[] = []
  let totalErrors = 0
  let totalWarnings = 0
  for (const dir of dirsToLint) {
    const projectId = idOf.get(dir)
    if (projectId) currentOf.set(dir, projectId)
    const designs = listDesigns(dir)
    const accepted = new Map(designs.map(d => [d.id, d.accepted ?? []]))
    // X3、X4：已定稿、未归档的设计的草图约束当前版本
    dirs.push({
      dir,
      sketches: designs.filter(d => d.sketch && d.status === 'accepted').flatMap(d => designSketches(dir, d.id)),
      accepted,
      project: dir,
      gate: true,
      early: projectId
        ? designs
            .filter(d => d.status === 'accepted')
            .flatMap(d => {
              const e = activeEarly(modelRoot, projectId, d.id)
              return e ? [{ design: d.id, keys: e.keys ?? [] }] : []
            })
        : [],
    })
    for (const d of designs) {
      for (const p of d.problems) {
        doc.design.push({ file: path.relative(root, path.join(dir, DESIGNS_DIR, d.id, 'design.yaml')), message: p })
        totalErrors++
      }
      // X46：草图版本的外部引用当前版本里没有的，按设计的基线（base.commit）补；X47：已实现 / 已放弃的不报，起草中 / 已认可的报提醒
      const sketch = d.sketch && projectId ? readSketchVersion(modelRoot, projectId, d.id, root, root, { baseline: readModelAt }) : null
      const baseFiles = sketch && d.base?.commit ? readModelAt(dir, d.base.commit) : null
      const fallback = baseFiles
        ? {
            index: baselineIndex({ dir: `${dir}@${d.base!.commit}`, files: baseFiles }),
            label: d.base!.commit!.slice(0, 8),
            report: d.status !== 'implemented' && d.status !== 'abandoned',
          }
        : undefined
      if (sketch)
        dirs.push({
          dir: path.join(dir, DESIGNS_DIR, d.id, SKETCHES_DIR),
          payload: sketch,
          skipSketches: true,
          validate: { design: d.id, project: dir, ...(fallback ? { fallback } : {}) },
        })
      // X4：设计的草图只对最新一轮把关（早先各轮是演进的历史，页面上照常看它们的偏差）
      const own = d.sketch ? designSketches(dir, d.id) : []
      const latest = d.revisions[d.revisions.length - 1]?.id
      for (const r of d.revisions) dirs.push({ dir: path.join(dir, DESIGNS_DIR, d.id, r.id), sketches: r.id === latest ? own : [], accepted, project: dir })
    }
  }

  if (dirsToLint.length === 0) {
    doc.fatal = `没有找到项目：主模型根 ${modelRoot} 与工作区扫描都没有含 system.yaml 的描述目录`
    doc.ok = false
    return doc
  }

  for (const entry of dirs) {
    const dir = entry.dir
    const payload = entry.payload ?? readModelDir(dir, root)
    if (payload.files.length === 0) {
      doc.entries.push({ dir, errors: 1, warnings: 0, issues: [], summary: '', empty: `模型目录中没有 YAML 文件：${dir}` })
      totalErrors++
      continue
    }
    const loaded = loadModel(payload.files)
    const { index } = loaded
    const issues = [...loaded.issues]
    // X4：活动草图的核验，偏差按严重度报出（已认可的为 info，不报）
    const checks: SketchCheck[] = entry.skipSketches ? [] : checkSketches(index, parseDesignSketches(entry.sketches ?? []), entry.accepted)
    for (const c of checks)
      for (const raw of c.deviations) {
        // DL-45：已认可、未归档设计对当前版本的偏差是任务单，门禁里降为提醒（归档关仍按原严重度）
        const d = entry.gate ? { ...raw, ...gateSeverity(c, raw) } : raw
        if (d.severity !== 'info')
          issues.push({
            severity: d.severity,
            code: d.code,
            message: `${c.design ? `设计「${c.design}」的草图` : `持久草图「${c.sketch}」`}：${d.message}`,
            ...(d.at ? { file: d.at.file, path: d.at.path } : {}),
          })
      }
    // X14：设计的各张草图的两级校验（上下文：当前版本的持久草图与模块、同设计的其他草图）
    if (entry.validate) {
      const cur = loadModel(readModelDir(entry.validate.project, root).files).index
      const persistent = cur.model.sketches.filter(s => sketchLifetime(s) === 'persistent')
      const mine = parseDesignSketches(designSketches(entry.validate.project, entry.validate.design))
      const set = Object.fromEntries(mine.map(s => [s.def.mount, s.def]))
      for (const s of mine)
        for (const v of validateSketch(s.def, {
          persistent,
          file: s.file,
          index: cur,
          design: set,
          ...(entry.validate.fallback ? { fallback: entry.validate.fallback } : {}),
        }).issues)
          if (v.severity !== 'hint')
            issues.push({
              severity: v.severity,
              code: v.code,
              message: `设计「${entry.validate.design}」的草图「${s.def.mount}」：${v.message}`,
              file: path.basename(s.file),
              ...(v.path ? { path: v.path } : {}),
            })
    }
    let sourceNote = ''
    let deltaNote = ''
    let governanceNote = ''
    const project = currentOf.get(dir)
    // X6：当前版本比对人拥有文件的指纹
    if (project) issues.push(...ownedIssues(modelRoot, project))
    // WR-5：残留的写日志 = 有一次写动作中断了；下一次写动作取锁后自动恢复（prepared 回滚、committed 前滚）
    if (project && fs.existsSync(path.join(governanceDir(modelRoot, project), JOURNAL_FILE)))
      issues.push({
        severity: 'error',
        code: 'write.journal',
        message: `有一次写动作中断了（${GOVERNANCE_DIR}/${JOURNAL_FILE} 还在）：再执行任一写命令会先自动恢复；或由人核对后删掉`,
      })
    const tree = project ? readSourceTree(modelRoot, project, root) : null
    if (tree?.status === 'local') {
      const own = assignFiles(index, tree.files, index.model.sourceIgnore)
      issues.push(...sourceIssues(index, own, tree))
      sourceNote = `；源码 ${tree.files.length} 个文件（未归属 ${own.unowned.length}、冲突 ${own.conflicts.length}、忽略 ${own.ignored.size}）`
      // G22：描述的 source.commit 与源码树 HEAD 不一致——只提醒不判错，测的可能不是描述那一份代码
      if (tree.commitDelta) deltaNote = `；源码版本：${sourceDeltaNote(tree.commitDelta)}`
      const report = governanceReport(index, own, tree, readCodeDeps(tree.root, tree.files, tree.packages), readBaseline(governanceDir(modelRoot, project!)))
      // 审核 S14（ADR-0090 ST-10）：有升维提示时才读源码历史，把提示换成带近期改动次数参考的（只进文字，不作判定）
      let govIssues = report.issues
      if (govIssues.some(i => i.code === 'stratum.not-uplift')) {
        const hist = historyOptions(index.model.system)
        const history = readSourceHistory(tree.root, tree.files, hist)
        if (history.status === 'ok')
          govIssues = withStrataEvolution(govIssues, index, report, evolutionStats(index, own, history, tree.lines ?? {}, report, hist.coupling))
      }
      issues.push(...govIssues)
      governanceNote = governanceSummary(report)
      // L53：基线记了线的清晰度时，量当前描述的计数与它比——变差提醒、变好给信息，人 arch baseline 推进（布局代码的回退由单测在冻结夹具上拦，L54）
      if (report.baseline?.clarity)
        try {
          issues.push(...clarityIssues(measureClarityProcess(root, modelRoot, project!), report.baseline.clarity))
        } catch (e) {
          issues.push({ severity: 'warning', code: 'clarity.unmeasured', message: `线的清晰度没有量（L53）：${(e as Error).message.split('\n')[0]}` })
        }
    } else if (tree) issues.push({ severity: 'error', code: 'source.missing', message: `读不到源码（源码在本地是前提，G1）：${tree.reason}` })
    // U14：设计版本没有代码事实（K8），端口孤立只按描述判定
    else issues.push(...portIssues(index, null))
    // M17：未分类只提示，摘要给出条数与其中核心之间的条数（裁决 12）
    const unclassified = unclassifiedRelations(index)
    const unclassifiedNote = `；未分类 ${unclassified.all.length}（核心之间 ${unclassified.core.length}）`
    // Z3、Z5：需复核是人的待办，不报错，只在摘要给计数（只对当前版本）
    const rc = project ? reviewCounts(index) : null
    const reviewNote = rc ? `；确认：已确认 ${rc.reviewed} / ${rc.scope} · 需复核 ${rc.stale}` : ''
    // TD-29、AP-78（ADR-0099）：原则类核对（只对当前版本；没有 principles/ 时不跑）
    let principleNote = ''
    if (project && index.principles) {
      const pi = [...rootVersionIssues(index), ...principleIssues(index)]
      // AN-7：锚点核对要读来源文档，只在源码在本地时做（读不到源码已报 source.missing）
      if (tree?.status === 'local') pi.push(...anchorIssues(index, checkAnchors(index, readAnchoredDocs(tree.root, index))))
      issues.push(...pi)
      principleNote = `；原则：目标 ${index.principles.goals.size}、原则 ${index.principles.principles.size}、结论 ${index.principles.conclusions.size}（原则类 ${pi.filter(i => i.severity === 'warning').length}）`
    }
    // X50：提前生效的意图相对代码的偏差是「待实现」，降为提醒
    const judged = entry.early?.length ? intentAhead(issues, entry.early) : issues
    const errors = judged.filter(i => i.severity === 'error')
    const warnings = judged.filter(i => i.severity === 'warning')
    // L53：清晰度变好（clarity.fell）是给人的信息，随提醒一起列出；其余 info 只在摘要里计数
    const shown = [...errors, ...warnings, ...judged.filter(i => i.code === 'clarity.fell' || i.code === 'clarity.unrecorded')]
    const top = (index.childrenOf.get(index.rootId) ?? []).length
    const summary =
      `${payload.dir}：${payload.files.length} 个文件，${index.modules.size} 个模块（根下 ${top} 个），` +
      `${index.relations.size} 条关系，${index.interfaces.size} 个接口，${index.dataStructures.size} 个数据结构` +
      (index.actors.size || index.scenarios.size ? `，${index.actors.size} 个参与者，${index.scenarios.size} 个场景` : '') +
      unclassifiedNote +
      `；${contractNote(contractCoverage(index))}` +
      sourceNote +
      deltaNote +
      governanceNote +
      reviewNote +
      principleNote +
      (checks.length ? `；草图 ${checks.map(c => `${c.sketch}${c.consistent ? ' 一致' : ` 偏差 ${c.counts.error + c.counts.warning}`}`).join('、')}` : '') +
      '；' +
      `${errors.length} 个错误，${warnings.length} 个提醒`
    doc.entries.push({ dir: payload.dir, errors: errors.length, warnings: warnings.length, issues: shown, summary })
    totalErrors += errors.length
    totalWarnings += warnings.length
  }
  doc.errors = totalErrors
  doc.warnings = totalWarnings
  doc.ok = totalErrors === 0
  return doc
}

/** 治理摘要（K7、U8、Y2） */
function governanceSummary(r: GovernanceReport): string {
  const conf = [...r.relations.values()]
  const n = (s: string) => conf.filter(c => c.status === s).length
  const allowed = r.violations.filter(v => v.status === 'allowed').length
  const impl = [...r.implementers.values()].flatMap(p => p.implementers)
  const open = r.violations.filter(v => v.status === 'open').length
  const b = r.baseline
  return (
    `；代码事实：文件依赖 ${r.fileDeps}、模块依赖 ${r.moduleDeps.size}，关系已证实 ${n('confirmed')} / 未证实 ${n('unconfirmed')}，未解释的交互 ${r.undescribed.length}` +
    `；有实现者的端口 ${r.implementers.size}（实现者 ${impl.length}，仅代码事实 ${impl.filter(i => !i.described).length}）、子类 ${r.subclasses.length}、组装 ${r.assembly.length}（组装根 ${r.assemblyRoots.length}）` +
    `；违规 ${b ? `新增 ${r.gate.newViolations} / 已知 ${r.gate.knownViolations}` : `${open}（无基线）`}${allowed ? ` / 已豁免 ${allowed}` : ''}` +
    `；环度 模块 ${r.cyclicity.modules} / 文件 ${r.cyclicity.files}${b ? `（基线 ${b.cyclicity.modules} / ${b.cyclicity.files}）` : ''}` +
    // K21、K22：拆分信号与向上却不是控制反转的边只给计数（info，详见 arch issues --category split）
    `；拆分信号 ${r.issues.filter(i => i.code.startsWith('split.')).length}、向上非控制反转 ${r.issues.filter(i => i.code === 'tier.upward').length}` +
    (r.gate.resolved ? `；基线中 ${r.gate.resolved} 条违规已消除，可运行 npm run arch -- baseline 收紧基线` : '')
  )
}
