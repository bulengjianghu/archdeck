import { it } from 'vitest'
import { KINDS } from './checker'
import { PROJECTS, frozenProject } from './frozen'
import { checkProject, loadProject } from './scenes'

it.skipIf(!process.env.CLARITY_REPORT)(
  'W 计数报告',
  async () => {
    const rows: string[] = []
    // 第二十九轮 F2：CLARITY_LIVE=1 量当前描述（model/，L53 的口径）而不是冻结的夹具
    const live = !!process.env.CLARITY_LIVE
    for (const p of PROJECTS) {
      const project = live ? loadProject(p) : frozenProject(p)
      const runs = [
        ['', await checkProject(project)],
        ['（无代码事实）', await checkProject(project, { facts: false })],
        ['（结构视角）', await checkProject(project, { perspective: 'structure' })],
      ] as const
      for (const [tag, r] of runs) {
        rows.push(`${p}${tag}\t${KINDS.map(k => `${k}=${r.total[k]}`).join('\t')}`)
        if (process.env.CLARITY_REPORT === 'levels')
          for (const l of r.levels) if (KINDS.some(k => l.counts[k])) rows.push(`  ${l.level}\t${KINDS.map(k => `${k}=${l.counts[k]}`).join('\t')}`)
      }
    }
    console.log(rows.join('\n'))
  },
  600000,
)

it.skipIf(!process.env.CLARITY_LEVEL)(
  'W 某层明细',
  async () => {
    const [p, level, perspective] = process.env.CLARITY_LEVEL!.split(':')
    const { checkLevel } = await import('./scenes')
    const project = process.env.CLARITY_LIVE ? loadProject(p) : frozenProject(p)
    const r = await checkLevel(
      perspective === 'bare' ? { ...project, report: null } : project,
      level,
      perspective === 'structure' ? 'structure' : 'interaction',
    )
    for (const f of r!.findings) console.log(f.kind, f.ids.join('  '), Math.round(f.at.x), Math.round(f.at.y))
  },
  600000,
)
