/**
 * 据此起草分层（ST-13，I8 draftStrata，第二十七轮线 A）：desk.draftStrata(parent) 新建一个设计、草图里写入按依赖深度排的草案，
 * 对话条展开并预填（不发送）。根的子模块挂在根草图（X9），更深的挂在父模块自己。
 */
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { SketchDef } from '../../src/model'
import { createDeskState, type ModelPayload, type ModelWriter } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'

const SYSTEM = { path: 'system.yaml', text: 'system: { id: sys, name: S }' }
const kids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `          - { id: ${p}.m${i}, name: M${i}, responsibility: m${i} }`).join('\n')
const MODULES = {
  path: 'modules/all.yaml',
  text: `modules:
  - id: app
    name: App
    responsibility: 应用
    children:
      - id: app.big
        name: Big
        responsibility: 大
        children:
${kids('app.big', 8)}
      - { id: app.solo, name: Solo, responsibility: 独 }
relations:
  - { id: r1, from: app.big.m0, to: app.big.m1, type: queries, description: x }
  - { id: r2, from: app.big.m1, to: app.big.m2, type: queries, description: x }
`,
}

async function setup(writer: ModelWriter) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push('/')
  const payload: ModelPayload = { dir: 'x', files: [SYSTEM, MODULES], compare: { current: { label: '当前版本', dir: 'x', files: [SYSTEM, MODULES] } } }
  const desk = createDeskState(async () => payload, { writer })
  desk.attachRouter(router)
  await desk.init()
  return desk
}

describe('ST-13 desk.draftStrata', () => {
  it('新建设计：挂在父模块，草图的 strata[父模块] 是按依赖深度排的草案；对话条展开、预填起草的话', async () => {
    const created: { id: string; mount?: string; sketch?: SketchDef }[] = []
    const desk = await setup({ ...NO_WRITER, createDesign: async b => (created.push(b), { ok: true, file: 'y' }) })
    const r = await desk.draftStrata('app.big')
    expect(r.ok).toBe(true)
    expect(created).toHaveLength(1)
    const c = created[0]
    expect(c.mount).toBe('app.big')
    expect(c.sketch!.mount).toBe('app.big')
    expect(c.sketch!.strata!['app.big'].map(s => [s.id, s.members])).toEqual([
      ['tier-1', ['app.big.m0']],
      ['tier-2', ['app.big.m1']],
      ['tier-3', ['app.big.m2']],
      ['tier-undecided', ['app.big.m3', 'app.big.m4', 'app.big.m5', 'app.big.m6', 'app.big.m7']],
    ])
    expect(r.ok && r.design).toBe(c.id)
    expect(desk.dialogue.state.value.draft).toContain('「Big」这一级还没分层')
  })

  it('根的子模块挂在根草图（X9）；写入失败、不存在的模块给原因、不预填', async () => {
    const created: { mount?: string; sketch?: SketchDef }[] = []
    const desk = await setup({ ...NO_WRITER, createDesign: async b => (created.push(b), { ok: true, file: 'y' }) })
    await desk.draftStrata('app')
    expect(created[0].mount).toBe('root')
    expect(Object.keys(created[0].sketch!.strata!)).toContain('app')
    const bad = await setup({ ...NO_WRITER, createDesign: async () => ({ ok: false, error: '写不进' }) })
    expect(await bad.draftStrata('app.big')).toEqual({ ok: false, error: '写不进' })
    expect(bad.dialogue.state.value.draft ?? '').toBe('')
    expect(await bad.draftStrata('nope')).toMatchObject({ ok: false })
  })
})
