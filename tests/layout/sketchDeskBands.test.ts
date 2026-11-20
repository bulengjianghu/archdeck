/**
 * 第二十七轮 Q16（ADR-0091 L67，线 B）：E2E 的多成员层草图夹具（e2e/helpers.ts DESK_TWO_BANDS）在单测里先核一遍——
 * 当前版本里 DeskState 撤了分层；草图里给它声明两条多成员带后，画布是分层总览、两条带都能拖（换带、未归层、「+N 条未画」的用例要用）。
 * 载荷与 sketchParity 同口径：当前版本的 system.yaml + intent/**，会话里一张 seedFromBaseline 的草图（这里加上 strata 一段）。
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { canvasIndex, projectLevel, seedFromBaseline, type RawFile, type SketchDef } from '../../src/model'
import { layoutView, rowsFor } from '../../src/layout/layout'
import { designIndex } from '../../src/state/desk/edit/derive'
import { begin } from '../../src/state/transition/session'
import { readModelDir } from '../../vite/readModelDir'
import { FROZEN_MODEL_ROOT } from '../fixtures/frozen'
import { frozenProject } from './clarity/frozen'
import { DESK_TWO_BANDS } from '../../e2e/deskBands'

describe('Q16 夹具：草图里 DeskState 的两条多成员带', () => {
  it('分层总览、两条带 s:state.desk/sync 与 s:state.desk/session，都可拖；成员是声明的子模块；带内直连进「+N 条未画」', async () => {
    const current = frozenProject('h5p-arch-desk').index
    expect(current.strata.has('state.desk')).toBe(false)
    const { files } = readModelDir(path.join(FROZEN_MODEL_ROOT, 'h5p-arch-desk'), FROZEN_MODEL_ROOT)
    const payload: RawFile[] = files.filter(f => f.path === 'system.yaml' || f.path.startsWith('intent/'))
    const def = { ...seedFromBaseline('state.desk', current, { id: 'e2e' }), strata: DESK_TWO_BANDS } as SketchDef
    const s = begin({ kind: 'design', design: 'e2e' }, 'e2e', { 'state.desk': { file: 'sketches/state.desk.yaml', hash: '', def } })
    const design = designIndex(payload, s, current)
    const idx = canvasIndex(current, design, s.doc.sketches).index
    const view = projectLevel(idx, 'state.desk')
    expect(view.mode).toBe('layered')
    expect(view.bands!.map(b => b.layerId)).toEqual(['s:state.desk/sync', 's:state.desk/session'])
    const pv = await layoutView(view, { bandColumns: 7 }, null)
    const rows = rowsFor(view, null)
    expect(rows.map(r => [r.id, r.draggable, r.members])).toEqual([
      ['s:state.desk/sync', true, ['state.desk.sync', 'state.desk.dialogue']],
      ['s:state.desk/session', true, ['state.desk.browse', 'state.desk.edit']],
    ])
    for (const id of ['state.desk.sync', 'state.desk.dialogue', 'state.desk.browse', 'state.desk.edit']) expect(pv.nodes.has(id)).toBe(true)
    expect(view.undrawn?.length ?? 0).toBeGreaterThan(0)
  })
})
