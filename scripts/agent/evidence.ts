/**
 * C4 依据（agent-interface §6，EV-1–EV-7）：`arch evidence <锚点>` 与 MCP evidence 的出口；页面「依据 ›」读同一个模型层函数 evidenceOf。
 * 这里只取数：描述（含设计草图）、代码事实与 lint 问题——与读命令同一份（service.load）。
 */
import path from 'node:path'
import { carriersOf, evidenceOf, loadModel, parseEvidenceAnchor, type EvidenceCore, type RawFile } from '../../src/model'
import { designSketches, readModelDir } from '../../vite/readModelDir'
import { readModelAt } from '../../vite/readGit'
import { sourceCommit } from '../../vite/write'
import { ServiceError, type ArchService } from './service'
import { docHead, errorOut, type CommandOut, type Input } from './write'

export function evidenceOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.evidence'
  const raw = typeof i.anchor === 'string' ? i.anchor : ''
  const a = parseEvidenceAnchor(raw)
  if ('error' in a) return errorOut(kind, raw ? 'anchor' : 'usage', raw ? a.error : '用法：npm run arch -- evidence <锚点> [--project P] [--json]')
  try {
    const design = a.context.kind === 'design' ? a.context.design : undefined
    const w = svc.writeContext(typeof i.project === 'string' ? i.project : undefined, design)
    const dir = path.join(w.modelRoot, w.project)
    const modelPrefix = path.relative(w.root, dir).split(path.sep).join('/')
    let files: RawFile[]
    let core: EvidenceCore
    if (a.context.kind === 'commit') {
      const at = readModelAt(dir, a.context.commit)
      if (!at) return errorOut(kind, 'anchor', `读不到提交 ${a.context.commit} 上的描述`)
      files = at
      core = {
        project: w.project,
        modelPrefix,
        index: loadModel(files).index,
        files,
        report: null,
        factsNote: '历史提交上只看描述，不取代码事实',
        issues: [],
        commit: a.context.commit,
      }
    } else {
      files = [...readModelDir(dir, w.root).files, ...(design ? designSketches(dir, design).map(x => x.file) : [])]
      try {
        const l = w.facts()
        const deviations = design
          ? svc
              .sketchCheck(w.project, design)
              .checks.flatMap(c => c.deviations ?? [])
              .map(d => ({ key: d.key, code: d.code, message: d.message }))
          : undefined
        core = {
          project: w.project,
          modelPrefix,
          index: l.index,
          files,
          report: l.report,
          issues: [...l.issues, ...l.report.issues],
          commit: sourceCommit(l.tree.root) ?? null,
          // EV-14：交互按承载分类，与对照态（页面线、页头、关系总览、核对）同一份
          carriers: carriersOf(l.index, l.report, l.surface),
          ...(deviations ? { deviations } : {}),
        }
      } catch (e) {
        core = {
          project: w.project,
          modelPrefix,
          index: loadModel(files).index,
          files,
          report: null,
          factsNote: `代码事实不可得：${e instanceof Error ? e.message : String(e)}`,
          issues: [],
        }
      }
    }
    const doc = evidenceOf(core, a)
    const text = [
      `${doc.anchor}：${doc.conclusion}`,
      ...doc.items.map(x =>
        x.kind === 'model'
          ? `  描述 ${x.path}:${x.line}`
          : x.kind === 'fact'
            ? x.missing
              ? `  缺代码依据：${x.expected ?? ''}`
              : `  代码 ${x.file}:${x.line}（${x.form}）`
            : x.kind === 'rule'
              ? `  规则 ${x.id}`
              : `  检查 ${x.tool} ${x.code}`,
      ),
      `复制给智能体：${doc.copyRef}`,
    ].join('\n')
    return { doc: { ...docHead(kind, w.project), ...doc }, text, exit: 0 }
  } catch (e) {
    if (e instanceof ServiceError) return errorOut(kind, /设计/.test(e.message) ? 'design' : 'project', e.message)
    throw e
  }
}
