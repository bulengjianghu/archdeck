/**
 * 据此起草分层（ADR-0090 §6，01 1-5，ST-13）：父模块没分层、子模块多于 7 个（FOLD_LIMIT）时可起草——
 * 按依赖方向的行（levelPositions，L28 同口径）每行给一层草案，交给对话请 AI 起名、写 asks / admits / abstraction、按升维判据自查。
 * 草案的层可以多成员（草图里只提醒，ST-8、Q16）：收成一个模块或改写成次序规则是 AI 与人的事。
 */
import { isLayered } from '../indexer'
import { moduleName } from '../names'
import { FOLD_LIMIT } from '../project'
import type { LevelPositions } from '../governance/position'
import type { ModelIndex, StratumDef } from '../types'

export interface StrataDraft {
  /** 父模块 ID（根为系统 ID） */
  parent: string
  /** 位置依据：代码依赖或声明的交互（Q14） */
  source: LevelPositions['source']
  /** 每行一层：id tier-<n>、name「第 n 层（草案）」、order n、members；孤立的子模块收在最后一层「未定（草案）」 */
  strata: StratumDef[]
  /** 深度与提议对不上的模块：留空给 AI 填 */
  mismatches: string[]
}

/** ST-13：要不要出「这一级还没分层 · 据此起草」——没分层、直接子模块多于 7 个 */
export function needsDraft(index: ModelIndex, parentId: string): boolean {
  return !isLayered(index, parentId) && (index.childrenOf.get(parentId)?.length ?? 0) > FOLD_LIMIT
}

/**
 * 按行给草案。positions 应对全集（未折叠的视图，tierView）计算；视图节点只取父模块的直接子模块，其余（参与者、边界、「+N」）忽略。
 * 不在任何行、也不孤立的子模块（不参与分层的共用件、端口等）一并收进最后一层，保证「全有或全无」。
 */
export function draftStrata(index: ModelIndex, parentId: string, positions: LevelPositions): StrataDraft {
  const kids = index.childrenOf.get(parentId) ?? []
  const kidSet = new Set(kids)
  const rows: string[][] = Array.from({ length: positions.rows }, () => [])
  for (const id of kids) {
    const r = positions.row.get(id)
    if (r !== undefined) rows[r].push(id)
  }
  const placed = new Set(rows.flat())
  const rest = kids.filter(id => !placed.has(id) && kidSet.has(id))
  const strata: StratumDef[] = rows
    .filter(r => r.length)
    .map((members, i) => ({ id: `tier-${i + 1}`, name: `第 ${i + 1} 层（草案）`, order: i + 1, members }))
  if (rest.length) strata.push({ id: 'tier-undecided', name: '未定（草案）', order: strata.length + 1, members: rest })
  return { parent: parentId, source: positions.source, strata, mismatches: [] }
}

/** 交给对话的预填句（不发送）：请 AI 给每层写名字、asks、admits、abstraction，按升维判据自查，并列出深度与提议对不上的模块 */
export function draftPrompt(index: ModelIndex, parentId: string, draft?: Pick<StrataDraft, 'source' | 'strata'>): string {
  const name = moduleName(index, parentId)
  const where = draft?.source === 'claims' ? '位置由声明的交互推出（无代码事实）' : '位置按代码依赖排出'
  const rows = draft?.strata.length ? `草案共 ${draft.strata.length} 层（${where}）。` : ''
  return (
    `「${name}」这一级还没分层。${rows}请按依赖深度的草案给每一层起名字、写回答的问题 asks、归属判定问 admits 与原则 abstraction；` +
    `按升维判据（方向、稳定、变化看原因、通用、词汇）逐对自查；层要是一个模块，多个成员请收成一个模块或改写成次序规则；` +
    `最后列出深度与你的提议对不上的模块。`
  )
}
