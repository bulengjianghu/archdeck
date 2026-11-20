import { it } from 'vitest'
import { frozenProject } from './clarity/frozen'
import { focusScene } from './clarity/scenes'
import { check } from './clarity/checker'
import { bandColumnsFor } from '../../src/layout/layout'

it('probe', async () => {
  const p = frozenProject('h5p-arch-desk')
  const root = p.index.rootId
  const st = p.index.strata.get(root)!
  const order = st.find(s => s.members.includes('state'))!.order
  p.index.strata.set(root, st.map(s => (s.members.includes('access') ? { ...s, order } : s)))
  for (const cols of [undefined, bandColumnsFor(758)]) {
    const sc = await focusScene(p, root, 'state.desk', cols)
    const f = check(sc)
    console.log(cols, f.map(x => `${x.kind} ${x.ids.join(' ')} ${Math.round(x.at.x)},${Math.round(x.at.y)}`).join('\n'))
  }
})
