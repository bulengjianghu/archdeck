import { it } from 'vitest'
import { check } from './checker'
import { frozenProject } from './frozen'
import { loadProject, levelScenesFor } from './scenes'
it('diag3', async () => {
  const [p, level, want] = process.env.D3!.split(':::')
  const project = process.env.CLARITY_LIVE ? loadProject(p) : frozenProject(p)
  const sc = await levelScenesFor(project as any, level, 'interaction')
  sc!.forEach((s, i) => {
    if (!s.lines.some(l => l.id.includes(want))) return
    const f = check({ ...s, crossings: false }).filter(x => x.kind !== 'cross')
    if (!f.length) return
    console.log('SCENE', i, f.map(x => `${x.kind}:${x.ids.join('|')}@${Math.round(x.at.x)},${Math.round(x.at.y)}`).join('\n  '))
    for (const l of s.lines) if (f.some(x => x.ids.includes(l.id))) console.log('  L', l.id, l.points.map(p => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '))
  })
}, 600000)
