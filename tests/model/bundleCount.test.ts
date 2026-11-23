/**
 * 4-4（第二十七轮，裁决 37）：根层选中 DeskState 时模型层那一束「×25 对 26」。
 * 查因：投影没有漏数也没有重复数——根层 DeskState 到模型层的各条核心跨层边（折叠的「+N」并入带本身 ×25，
 * 类型与 Schema ×1 不写数，场景投影 ×5、架构治理 ×4、Projector ×2、加载流水线 ×2）合计 39，与描述里 DeskState 子树 → 模型层子树的关系条数相同；
 * 高保真第六节把「类型与 Schema」读成 ×2、把折叠那一束数成 26 是手数的误差（5720 第二十六轮画布实读同为 39）。
 * 本测试在冻结快照上守住「每条关系恰好落在一条边上、条数等于描述里直接数的条数」。
 */
import { describe, expect, it } from 'vitest'
import { readModelDir } from '../../vite/readModelDir'
import { DEFAULT_PROJECT_OPTIONS, loadModel, projectLevel } from '../../src/model'
import { FROZEN_MODEL_ROOT, SELF } from '../fixtures/frozen'
import path from 'node:path'

describe('4-4 根层 DeskState → 模型层的条数', () => {
  const { index } = loadModel(readModelDir(path.join(FROZEN_MODEL_ROOT, SELF), path.resolve(import.meta.dirname, '../..')).files)
  const under = (id: string, p: string) => (index.pathOf.get(id) ?? []).includes(p)
  const described = [...index.relations.values()].filter(r => under(r.from, 'state.desk') && under(r.to, 'model'))
  const view = projectLevel(index, index.rootId, DEFAULT_PROJECT_OPTIONS)
  const toModel = (view.coreEdges ?? []).filter(e => e.from === 'state.desk' && (e.to === 'model' || under(e.to, 'model')))

  it('每条关系恰好落在一条核心跨层边上，合计等于描述里直接数的条数', () => {
    const ids = toModel.flatMap(e => e.relationIds)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.sort()).toEqual(described.map(r => r.id).sort())
    expect(described.length).toBe(39)
  })

  it('分到各节点的条数（折叠的「+N」并入带本身 model）', () => {
    expect(Object.fromEntries(toModel.map(e => [e.to, e.relationIds.length]))).toEqual({
      model: 25,
      'model.types': 1,
      'model.projector': 2,
      'model.pipeline': 2,
      'model.governance': 4,
      'model.scenario': 5,
    })
    const folded = described.filter(r => !['model.types', 'model.projector', 'model.pipeline', 'model.governance', 'model.scenario'].some(m => under(r.to, m)))
    expect(folded).toHaveLength(25)
  })
})
