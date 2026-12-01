/**
 * 「代码 ▾」的派生（ADR-0096，CV-1、CV-2、CV-9、CV-10；第二十八轮批 4）：一次浏览会话里「代码画法」要读的几样，都是纯函数——
 * - codeSourceOf：下拉旁标的事实来源（W4-3）：当前版本 = 源码树 HEAD（事实就是从它读的），任务视角 = 任务 head；读不到 git 写「当前源码」；
 * - quietDiffOf：代码 ▾ 关时右上的静息差异提示（W2，CV-9）——N 与对照画布条同源（levelContrast.counts.places，含已登记的处，W4-5）；
 * - emptyClaimOf：描述为空引导（W2，CV-10）——本层没有任何主张关系的线、却有投影到两个不同节点、只看依赖静息时画得出来的代码依赖
 *   （只引类型的缺省收起，不算，议 W4-11：否则点了引导看到的是空图）；与静息提示互斥（W4-4）。
 * 视图状态层：换一个前端（CLI）不需要它们（判别法，工程原则 3）。
 */
import type { LevelContrast, LevelView } from '@/model'
import type { Lens } from '@/state/transition/types'

export interface CodeSource {
  kind: 'current' | 'task-head'
  /** 完整提交号；读不到 git 时为 null（写「当前源码」） */
  commit: string | null
}

/** W4-3：事实来源——任务视角取 head，当前版本取源码树 HEAD（描述与源码一致时即描述的 source.commit）；没有代码事实的版本为 null */
export function codeSourceOf(i: { hasFacts: boolean; taskHead?: string | null; head?: string | null; described?: string | null }): CodeSource | null {
  if (!i.hasFacts) return null
  if (i.taskHead) return { kind: 'task-head', commit: i.taskHead }
  return { kind: 'current', commit: i.head ?? i.described ?? null }
}

/** CV-1：按钮上的来源写法（「94db1ac7」「任务 head 5e4ea74c」「当前源码」） */
export function codeSourceText(s: CodeSource | null): string {
  if (!s) return ''
  const short = s.commit ? s.commit.slice(0, 8) : null
  if (s.kind === 'task-head') return short ? `任务 head ${short}` : '任务 head'
  return short ?? '当前源码'
}

/** 静息补救的共同前提：代码 ▾ 关、对照可用（有代码事实、不在草图）、不在回放 */
interface Quiet {
  lens: Lens
  contrastAvailable: boolean
  playing: boolean
  contrast: LevelContrast | null
  view: LevelView | null
  /** 只看依赖静息时会画出来的依赖条数（只引类型的缺省收起，不算）；不给时按 contrast.deps 的条数 */
  drawableDeps?: number
}
const quiet = (i: Quiet) => i.lens === 'claim' && i.contrastAvailable && !i.playing && !!i.contrast && !!i.view

/** CV-10：本层没有任何主张关系的线（视图边、共用件边、核心跨层边都空），而有投影到两个不同节点的代码依赖 */
export function emptyClaimOf(i: Quiet): boolean {
  if (!quiet(i)) return false
  const v = i.view!
  const claims = v.edges.length + (v.shelfEdges?.length ?? 0) + (v.coreEdges?.length ?? 0)
  return claims === 0 && (i.drawableDeps ?? i.contrast!.deps.size) > 0
}

/** CV-9：静息差异提示——N 处与第 1 处的键（`<from>=><to>`，点了停在这里）；没有差异、或描述为空引导出现时为 null（W4-4） */
export function quietDiffOf(i: Quiet): { places: number; first: string } | null {
  if (!quiet(i) || emptyClaimOf(i)) return null
  const c = i.contrast!
  return c.places.length ? { places: c.counts.places, first: c.places[0].key } : null
}
