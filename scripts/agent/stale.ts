/**
 * 合入后过期检查 `arch stale`（C6，契约 X10，ADR-0094 G11）：合入后在目标分支的新头上跑，
 * 判定这次合入（base..head 改到的源码）让哪些模块的描述或图解过期；count > 0 时过期的图解由智能体按 explainer write 重写（技能 arch-desk）。
 * - git 的事实在这里取：base..head 改到的路径（changedBetween，同 arch diff）、其中在描述的 source.commit 之后也改过的路径。
 * - 判法在模型层 staleModules（描述过期、图解过期，X10 §10.2）。
 * - 只读：不检出、不写 ledger / 基线 / 指纹；用的描述是架构台检出里的 model/<项目>/。
 * - 退出码：0 判完（count 可以为 0）、2 没判成（GateError）。
 */
import { execFileSync } from 'node:child_process'
import { assignFiles, explainerModules, explainerStatus, loadModel, staleModules, staleSummary, type StaleModule } from '../../src/model'
import { readProject, resolveModelRoot } from '../../vite/readModelDir'
import { CheckoutError, changedBetween, resolveCommit } from '../checkout'
import { GateError, docHead, gatePreflight, type GateOptions } from './gate'

export interface StaleOptions extends Omit<GateOptions, 'head'> {
  head: string
}

export interface StaleDoc extends ReturnType<typeof docHead<'arch.stale'>> {
  base: { ref: string; commit: string }
  head: { ref: string; commit: string }
  description: { source: 'arch-desk'; commit: string | null; sourceCommit: string | null; covered: boolean }
  /** base..head 改到的文件数 */
  changed: number
  count: number
  modules: StaleModule[]
  summary: string
}

/** ancestor 是否是 descendant 的祖先（含相等）；git 判不了时为 false */
function isAncestor(root: string, ancestor: string, descendant: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], { cwd: root, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

export function runStale(opts: StaleOptions): StaleDoc {
  if (!opts.head) throw new GateError('usage', '缺 --head <ref>（合入后的头）')
  const ready = gatePreflight(opts)
  const root = ready.liveRoot
  let head: string
  try {
    head = resolveCommit(root, opts.head)
  } catch (e) {
    throw new GateError('head', (e as Error).message)
  }
  const files = (a: string, b: string) => {
    try {
      return changedBetween(root, a, b).map(c => c.file)
    } catch (e) {
      throw new GateError(e instanceof CheckoutError ? 'base' : 'source', (e as Error).message)
    }
  }
  const changed = files(ready.baseCommit, head)

  const payload = readProject(resolveModelRoot(opts.root, opts.env ?? process.env), ready.project, opts.root)
  if (!payload) throw new GateError('project', `项目不存在：${ready.project}`)
  const { index } = loadModel(payload.files)
  const own = assignFiles(index, changed, index.model.sourceIgnore ?? [])

  // X10 §10.2 ②：描述的 source.commit 已包含 head → 描述原因一条都没有；不在历史里或没写 → 改到的全算
  const described = index.model.system.source?.commit?.trim() || null
  let sourceCommit: string | null = null
  try {
    sourceCommit = described ? resolveCommit(root, described) : null
  } catch {
    sourceCommit = null
  }
  const covered = !!sourceCommit && isAncestor(root, head, sourceCommit)
  const since = covered ? new Set<string>() : sourceCommit ? new Set(files(sourceCommit, head)) : new Set(changed)
  const describedStale = new Set(changed.filter(p => since.has(p)))

  const explainers = new Map([...explainerModules(index)].map(([id, file]) => [id, { path: file, stale: explainerStatus(index, id)?.stale ?? true }]))
  const r = staleModules({ index, own, changed, describedStale, explainers })
  return {
    ...docHead('arch.stale', opts as GateOptions, ready.project),
    base: { ref: opts.base, commit: ready.baseCommit },
    head: { ref: opts.head, commit: head },
    description: { source: 'arch-desk', commit: ready.description, sourceCommit: sourceCommit ?? described, covered },
    changed: changed.length,
    count: r.modules.length,
    modules: r.modules,
    summary: staleSummary(r),
  }
}

/** 给人看的几行 */
export function staleText(doc: StaleDoc): string {
  const lines = [
    `合入后过期检查（${doc.project}，${doc.base.commit.slice(0, 8)}..${doc.head.commit.slice(0, 8)}，改到 ${doc.changed} 个文件）：${doc.summary}。`,
  ]
  if (doc.description.covered) lines.push(`  描述的 source.commit ${doc.description.sourceCommit?.slice(0, 8)} 已包含合入后的头，描述不算过期。`)
  for (const m of doc.modules)
    lines.push(
      `  ${m.name}（${m.id}）：${m.reasons.map(r => (r === 'description' ? '描述' : '图解')).join('、')}过期；${m.paths.length} 个文件${m.explainers.length ? `；图解 ${m.explainers.join('、')}` : ''}`,
    )
  return lines.join('\n')
}
