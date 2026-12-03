/**
 * 线的预算（L43，第十四轮 F11；第二十六轮 L43③、L63，ADR-0086；第二十八轮 IA-8，ADR-0095）：与节点的七个左右（SP4）对等，静息态常显的关系束也有上限；三态都管。
 * 只说事实、不拦操作、不挑线、不改折叠的触发（ADR-0047 裁决 3、O8）。
 * IA-8（W1）：超出预算时画布左下一枚胶囊「这一层关系较多 · 关系总览 ›」（人话，不写分数）；有折叠中的线时另起一行「另有 N 条折叠中 ›」；
 * 没超出时不出。不暗示做了收线。
 * IA-7①（W1）：「折叠中」只计两端都在当前视图里（落到画着的节点上）、因折叠没画出的线——至少一端折进「+N」；
 * 带内两端都画着的直连不算折叠（读带头「层内 N」与关系总览）。点开展开相关的层（foldedLines 给出要展开的层）。
 */
import type { LevelView, UndrawnPair } from '@/model'

/** L43：一个层次静息态常显的关系束的预算（议：实测三项目结构视角每层 p90 = 9、最多 30，交互视角 p90 = 13、最多 39；按七个节点每个两条线取 15） */
export const LINE_BUDGET = 15

export interface BudgetLine {
  /** 超出预算：画布左下出「这一层关系较多 · 关系总览 ›」 */
  over: boolean
  /** 常显关系束、其中参与者的、预算 */
  shown: number
  actors: number
  budget: number
  /** 折叠中的线（IA-7① 口径），> 0 时预算胶囊下另起一行 */
  folded: number
}

/** IA-8：预算提示的数据（文字在画布组件里写，见 ADR-0095） */
export function budgetLine(x: { shown: number; actors: number; folded?: number }, budget = LINE_BUDGET): BudgetLine {
  return { over: x.shown > budget, shown: x.shown, actors: x.actors, budget, folded: x.folded ?? 0 }
}

/**
 * L63（审核 86 G3、Codex 第 8 条修订）：常显关系束 = 画布静息场景实际画出来的线（同一份 canvasScene：带到带、兄弟模块对合成一束、对照态的依赖差异线、
 * 草图总是画出的改动关系都按画面算；记号类的边（`type: 'mark'`）不算）；其中一端是参与者的另计。
 */
export function restLines(
  edges: readonly { source: string; target: string; type: string; data: { mark?: unknown } }[],
  actorIds: ReadonlySet<string>,
): { shown: number; actors: number } {
  const lines = edges.filter(e => e.type !== 'mark' && !e.data.mark)
  return { shown: lines.length, actors: lines.filter(e => actorIds.has(e.source) || actorIds.has(e.target)).length }
}

export interface FoldedLines {
  /** 折叠中的条数（关系或依赖） */
  total: number
  /** 折叠中的子模块对 */
  pairs: UndrawnPair[]
  /** 点开要展开的层（desk.toggleBand 的键：普通层次为父模块 ID，分层总览为带的视图 ID） */
  bands: string[]
}

/**
 * IA-7①：从「静息没有线代表」的子模块对（LevelView.undrawn / 事实态 undrawnDeps）里挑出因折叠没画的——至少一端不是画着的节点（折进了「+N」）。
 * bandOf：分层总览里子模块所在的带（视图 ID）；普通层次不用。
 */
export function foldedLines(
  view: Pick<LevelView, 'mode' | 'parentId' | 'nodes' | 'alias'>,
  pairs: readonly UndrawnPair[],
  bandOf: (id: string) => string | undefined,
): FoldedLines {
  const drawn = new Set(view.nodes.map(n => n.id))
  const bands = new Set<string>()
  const hit: UndrawnPair[] = []
  for (const p of pairs) {
    const hidden = [p.from, p.to].filter(id => !drawn.has(id))
    if (!hidden.length) continue
    hit.push(p)
    for (const id of hidden) {
      const b = view.mode === 'graph' ? (view.alias?.[id] ? view.parentId : undefined) : bandOf(id)
      if (b) bands.add(b)
    }
  }
  return { total: hit.reduce((n, p) => n + p.count, 0), pairs: hit, bands: [...bands] }
}
