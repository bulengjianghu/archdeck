/**
 * TD-6（ADR-0093，裁决 36）：改动热度的排名——核对卡的提示写「全项目第 k / n」，不给裸数。
 * 口径：同一项目里有直接归属文件（ModuleHistory.direct，审核 X5：纯容器不排）且有代码（lines > 0）的非根模块，按近窗口（stats.days，缺省 180 天）的改动次数 changes 降序排名；
 * 并列同名次（1, 2, 2, 4，竞赛排名）。纯函数，命令行与页面同一口径。
 */
import type { ModelIndex } from '../types'
import type { EvolutionStats } from './types'

export interface HeatRank {
  /** 名次（从 1 起，并列同名次） */
  rank: number
  /** 参与排名的模块数 */
  of: number
}

/** 没有演化数据、该模块是根、纯容器或没有代码时为 null */
export function heatRank(stats: Pick<EvolutionStats, 'modules'> | null, index: Pick<ModelIndex, 'rootId'>, moduleId: string): HeatRank | null {
  if (!stats || moduleId === index.rootId) return null
  const pool = [...stats.modules.values()].filter(m => m.id !== index.rootId && m.direct && m.lines > 0)
  const self = pool.find(m => m.id === moduleId)
  if (!self) return null
  return { rank: 1 + pool.filter(m => m.changes > self.changes).length, of: pool.length }
}
