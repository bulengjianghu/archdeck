/** SV-6（第三轮 S5）：草图里新模块的 kind 与同级兄弟不一致时提醒 */
import { describe, expect, it } from 'vitest'
import { kindSiblingNotes, loadModel, type SketchDef } from '@/model'

const { index } = loadModel([
  { path: 'system.yaml', text: 'system: { id: sys, name: Sys }' },
  {
    path: 'modules/m.yaml',
    text: `modules:
  - id: task
    name: 任务
    kind: subsystem
    children:
      - { id: task.view, name: 视图, kind: component }
      - { id: task.release, name: 放行, kind: component }
  - id: mixed
    name: 杂
    kind: subsystem
    children:
      - { id: mixed.a, name: A, kind: component }
      - { id: mixed.b, name: B, kind: subsystem }
  - { id: other, name: 其他, kind: subsystem }
`,
  },
])
const sketch = (mount: string, modules: SketchDef['modules']): SketchDef => ({ id: 't', mount, modules })

describe('kindSiblingNotes', () => {
  it('SV-6：新模块的 kind 与写了 kind 的兄弟（全部一致）不同时提醒，带位置与说法', () => {
    const [n, ...rest] = kindSiblingNotes(index, sketch('task', [{ id: 'task.blockers', name: '挡门项', kind: 'subsystem' }]))
    expect(rest).toEqual([])
    expect(n).toMatchObject({ id: 'task.blockers', kind: 'subsystem', siblings: 'component', count: 2, parent: 'task', path: 'sketch.modules.0.kind' })
    expect(n.message).toBe('新模块「挡门项」的 kind 是「subsystem」，「任务」下同级的 2 个模块都是「component」：确认是不是写错了')
  })

  it('SV-6：没写 kind 也提醒；与兄弟一致、兄弟本身不一致、已有模块都不提醒', () => {
    expect(kindSiblingNotes(index, sketch('task', [{ id: 'task.x', name: 'X' }]))[0]).toMatchObject({ kind: null, siblings: 'component' })
    expect(kindSiblingNotes(index, sketch('task', [{ id: 'task.x', name: 'X', kind: 'component' }]))).toEqual([])
    expect(kindSiblingNotes(index, sketch('mixed', [{ id: 'mixed.c', name: 'C', kind: 'port' }]))).toEqual([])
    expect(kindSiblingNotes(index, sketch('task', [{ id: 'task.view', name: '视图', kind: 'subsystem' }]))).toEqual([])
  })

  it('SV-6：兄弟包括草图里一起新建的、草图改写过 kind 的以草图为准；嵌套的新模块按草图父链', () => {
    const notes = kindSiblingNotes(
      index,
      sketch('root', [
        { id: 'fresh', name: '新区', kind: 'component', children: [{ id: 'fresh.a', name: 'A', kind: 'component' }, { id: 'fresh.b', name: 'B', kind: 'adapter' }] },
      ]),
    )
    // 根下兄弟 task / mixed / other 都是 subsystem → 新区提醒；fresh 下 A、B 互为兄弟，各自只有一个写了 kind 的兄弟且不同 → 两条
    expect(notes.map(n => n.id)).toEqual(['fresh', 'fresh.a', 'fresh.b'])
    expect(notes[0]).toMatchObject({ siblings: 'subsystem', count: 3, parent: 'sys' })
  })
})
