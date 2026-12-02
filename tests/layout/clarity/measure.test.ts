/**
 * 第十四轮共同纪律：静息态常显的线数与交叉数（每波报告前后对比）。只在 CLARITY_MEASURE 设了时跑：
 *   CLARITY_MEASURE=1 输出三个项目 × 两个视角的合计；CLARITY_MEASURE=levels 另列每个层次。
 * 线 = 几何检查器场景的第一组（静息态：交互视角为内部边 + 框外边或分层总览的常显边；结构视角为缺省显示偏好下画出来的束）；
 * 交叉 = 两条不同的线的线段在端点以外相交（正交走线：一横一竖相交）。
 */
import { it } from 'vitest'
import { levelIds, restLines } from './scenes'
import { check, type CheckLine } from './checker'
import { PROJECTS, frozenProject as loadProject } from './frozen'

/** 静息态一幅的交叉处数：与几何检查器的 cross 同一个判定（第二十九轮 F1：曲线同样采样） */
export function crossings(lines: readonly CheckLine[]): number {
  return check({ lines, obstacles: [], frames: [] }).filter(f => f.kind === 'crossings').length
}

it.skipIf(!process.env.CLARITY_MEASURE)(
  '静息态常显线数与交叉数',
  async () => {
    const rows: string[] = []
    for (const p of PROJECTS) {
      const project = loadProject(p)
      for (const perspective of ['interaction', 'structure'] as const) {
        let lines = 0
        let x = 0
        // 第十四轮 F13：残余大扇入——静息态进同一个节点的线数（≥ 5、≥ 8 的节点数与最大值）
        const fanins: number[] = []
        const detail: string[] = []
        for (const level of levelIds(project.index)) {
          const ls = await restLines(project, level, perspective)
          if (!ls) continue
          const c = crossings(ls)
          const into = new Map<string, number>()
          for (const l of ls) if (l.ends) into.set(l.ends[1], (into.get(l.ends[1]) ?? 0) + 1)
          fanins.push(...into.values())
          lines += ls.length
          x += c
          if (process.env.CLARITY_MEASURE === 'levels' && ls.length) detail.push(`  ${level}\tlines=${ls.length}\tcross=${c}`)
        }
        const big = (k: number) => fanins.filter(n => n >= k).length
        rows.push(`${p}\t${perspective}\tlines=${lines}\tcross=${x}\tfanin>=5:${big(5)}\tfanin>=8:${big(8)}\tmax:${Math.max(0, ...fanins)}`, ...detail)
      }
    }
    console.log(rows.join('\n'))
  },
  600000,
)
