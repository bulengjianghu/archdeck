import { it } from 'vitest'
import { check } from './checker'
import { frozenProject } from './frozen'
import { levelIds, loadProject, levelScenesFor } from './scenes'
it('diag5', async () => {
  const [p, kind] = process.env.D5!.split(':')
  const project = process.env.CLARITY_LIVE ? loadProject(p) : frozenProject(p)
  const seen = new Set<string>()
  for (const level of levelIds(project.index)) {
    const sc = await levelScenesFor(project as any, level, (process.env.D5P as any) ?? 'interaction')
    sc?.forEach((s, i) => {
      for (const f of check({ ...s, crossings: false }).filter(x => x.kind === kind)) {
        const k = level + f.ids.join('|'); if (seen.has(k)) continue; seen.add(k)
        const l = s.lines.find(x => x.id === f.ids[0])!
        console.log('D5', level, 'scene' + i, f.ids.join('  '), Math.round(f.at.x), Math.round(f.at.y), '|', l?.points.map(q => `${Math.round(q.x)},${Math.round(q.y)}`).join(' '), l?.curve ? 'CURVE' : '')
      }
    })
  }
}, 600000)
