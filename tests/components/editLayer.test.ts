// @vitest-environment jsdom
/**
 * 编辑层（C8，X57，ADR-0089；1-3；原型 10、16 号）：拖动换带的手势——拖起、色块、原位描边、牵引线、目标带高亮与提示、
 * 待定行（draft）、松手（drop）、Esc 取消、拖起被拒（根层、依赖深度、AI 回合）。不挂到画布，用真实布局的节点位置。
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import EditLayer from '../../src/components/edit/EditLayer.vue'
import { bandAt, dropBands, localStratum, moduleAt, rowOfModule, toFlow, toScreen } from '../../src/components/edit/editDrag'
import { layoutView } from '../../src/layout/layout'
import { rowsFor, type LayoutRow } from '../../src/layout/rows'
import type { PositionedView } from '../../src/layout/geometry'
import { loadModel, projectLevel, type RawFile } from '../../src/model'

const SKELETON = `
sketch:
  id: skeleton
  mount: root
  lifetime: persistent
  closed: [fe]
  modules:
    - id: fe
      name: Front
      kind: layer
      children:
        - { id: fe.ui, name: UI, kind: subsystem }
`
const MODULES = `
modules:
  - { id: fe.ui.view, name: View, parent: fe.ui, kind: component }
  - { id: fe.ui.list, name: List, parent: fe.ui, kind: component }
  - { id: fe.ui.form, name: Form, parent: fe.ui, kind: component }
  - { id: fe.ui.extra, name: Extra, parent: fe.ui, kind: component }
  - { id: fe.ui.view2, name: View2, parent: fe.ui, kind: component }
  - { id: fe.ui.extra2, name: Extra2, parent: fe.ui, kind: component }
relations:
  - { id: rel.view-list, from: fe.ui.view, to: fe.ui.list, type: queries }
  - { id: rel.list-form, from: fe.ui.list, to: fe.ui.form, type: queries }
`
const STRATA = `
strata:
  fe.ui:
    - { id: top, name: 顶, order: 1, asks: 问, admits: 判, mayDependOn: [mid, low], members: [fe.ui.view, fe.ui.view2] }
    - { id: mid, name: 中, order: 2, asks: 问, admits: 判, mayDependOn: [low], members: [fe.ui.list, fe.ui.form] }
    - { id: low, name: 底, order: 3, asks: 问, admits: 判, members: [fe.ui.extra, fe.ui.extra2] }
`
const files: RawFile[] = Object.entries({
  'system.yaml': 'system: { id: sys, name: S }',
  'intent/skeleton.yaml': SKELETON,
  'modules/all.yaml': MODULES,
  'intent/strata.yaml': STRATA,
}).map(([path, text]) => ({ path, text }))
const index = loadModel(files).index
const NAMES: Record<string, string> = { top: '顶', mid: '中', low: '底' }
const VP = { x: 30, y: 20, zoom: 0.8 }

let positioned: PositionedView
let rows: LayoutRow[]
beforeAll(async () => {
  const view = projectLevel(index, 'fe.ui')
  positioned = await layoutView(view, {}, null)
  rows = rowsFor(view, null)
})

const center = (id: string) => {
  const b = positioned.nodes.get(id)!
  return toScreen({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, VP)
}

let wrapper: VueWrapper | null = null
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

function render(over: { refusal?: (id: string, s?: string) => string | null; preview?: (id: string, s: string) => number; rows?: LayoutRow[] } = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const inner = document.createElement('div')
  host.appendChild(inner)
  wrapper = mount(EditLayer, {
    attachTo: inner,
    props: {
      positioned,
      rows: over.rows ?? rows,
      viewport: VP,
      nameOf: (id: string) => index.modules.get(id)?.name ?? id,
      stratumName: (s: string) => NAMES[s] ?? s,
      refusal: over.refusal ?? (() => null),
      preview: over.preview ?? (() => 0),
    },
  })
  return { w: wrapper, host: wrapper.element.parentElement as HTMLElement }
}
const fire = async (el: EventTarget, type: string, p: { x: number; y: number }) => {
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 0 }))
  await nextTick()
}
const key = async (k: string) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
  await nextTick()
}

describe('editDrag：几何', () => {
  // 第二十七轮 Q16（ADR-0091 L67）：只有多成员的带（草图与设计版本里的旧写法）能拖、能落；夹具三条带都是多成员
  it('可落的带只有声明的非根带；层取局部 ID', () => {
    expect(dropBands(positioned, rows).map(b => b.stratum)).toEqual(['top', 'mid', 'low'])
    expect(localStratum('fe.ui/mid')).toBe('mid')
    expect(rows.every(r => r.draggable)).toBe(true)
  })
  it('模块所在的行：带成员，或单成员层的带节点本身', () => {
    expect(rowOfModule(rows, 'fe.ui.list')?.id).toBe('s:fe.ui/mid')
    expect(rowOfModule(rows, 'fe.ui.view')?.id).toBe('s:fe.ui/top')
    expect(
      rowOfModule([{ id: 'fe.ui.solo', kind: 'declared', members: [], label: '', draggable: false, line: 0, bands: ['fe.ui.solo'] }], 'fe.ui.solo')?.id,
    ).toBe('fe.ui.solo')
    expect(rowOfModule(rows, 'more:x')).toBeUndefined()
  })
  it('指针下的模块与带（屏幕 → 内容坐标）', () => {
    expect(moduleAt(positioned, toFlow(center('fe.ui.list'), VP))).toBe('fe.ui.list')
    expect(moduleAt(positioned, toFlow(center('fe.ui.view'), VP))).toBe('fe.ui.view')
    expect(bandAt(dropBands(positioned, rows), toFlow(center('fe.ui.extra'), VP))?.stratum).toBe('low')
  })
})

describe('EditLayer：拖动换带', () => {
  it('拖到另一条带：原位描边、色块、牵引线、目标带高亮、提示与向上条数；发待定行；松手发 drop', async () => {
    const { w, host } = render({ preview: () => -1 })
    const a = center('fe.ui.list')
    await fire(host, 'pointerdown', a)
    await fire(host, 'pointermove', { x: a.x + 2, y: a.y })
    expect(w.attributes('data-state')).toBe('pressed')
    const t = center('fe.ui.extra')
    await fire(host, 'pointermove', t)
    expect(w.attributes('data-state')).toBe('dragging')
    for (const c of ['.edit-origin', '.edit-ghost', '.edit-tether', '.edit-target']) expect(w.find(c).exists(), c).toBe(true)
    expect(w.find('.edit-tether').attributes('stroke-dasharray')).toBeUndefined()
    expect(w.find('.edit-origin').attributes('stroke-dasharray')).toBeUndefined()
    expect(w.find('.edit-ghost').text()).toBe('List')
    expect(w.find('.edit-hint-main').text()).toBe('松手：换到「底」带')
    expect(w.find('.edit-hint-sub').text()).toBe('松手后向上的关系少 1 条')
    expect(w.emitted('draft')).toEqual([[{ module: 'fe.ui.list', name: 'List', from: '中', to: '底' }]])
    await fire(host, 'pointerup', t)
    expect(w.emitted('drop')).toEqual([['fe.ui.list', 'low']])
    expect(w.emitted('draft')!.at(-1)).toEqual([null])
    expect(w.attributes('data-state')).toBe('idle')
    expect(w.find('.edit-ghost').exists()).toBe(false)
  })

  it('同带上没有目标、不提示；向上不变时没有第二行', async () => {
    const { w, host } = render()
    const a = center('fe.ui.list')
    await fire(host, 'pointerdown', a)
    await fire(host, 'pointermove', center('fe.ui.form'))
    expect(w.find('.edit-target').exists()).toBe(false)
    expect(w.find('.edit-hint').exists()).toBe(false)
    await fire(host, 'pointermove', center('fe.ui.extra'))
    expect(w.find('.edit-hint-sub').exists()).toBe(false)
    await fire(host, 'pointerup', center('fe.ui.form'))
    expect(w.emitted('drop')).toBeUndefined()
  })

  it('Esc 取消：什么都不留（待定行收回、不发 drop）', async () => {
    const { w, host } = render()
    const a = center('fe.ui.view')
    await fire(host, 'pointerdown', a)
    await fire(host, 'pointermove', center('fe.ui.list'))
    expect(w.emitted('draft')![0][0]).toMatchObject({ module: 'fe.ui.view', from: '顶', to: '中' })
    await key('Escape')
    expect(w.attributes('data-state')).toBe('idle')
    expect(w.emitted('draft')!.at(-1)).toEqual([null])
    await fire(host, 'pointerup', center('fe.ui.list'))
    expect(w.emitted('drop')).toBeUndefined()
  })

  it('短按不算拖（照常点击选中）', async () => {
    const { w, host } = render()
    const a = center('fe.ui.list')
    await fire(host, 'pointerdown', a)
    await fire(host, 'pointerup', a)
    expect(w.emitted('draft')).toBeUndefined()
    expect(w.emitted('drop')).toBeUndefined()
  })

  it('拖起被拒（AI 回合中 / 根层 / 依赖深度）：禁止记号加原因，不进拖动，松手消失', async () => {
    const { w, host } = render({ refusal: () => 'AI 回合中不能拖动' })
    const a = center('fe.ui.list')
    await fire(host, 'pointerdown', a)
    expect(w.attributes('data-state')).toBe('refused')
    expect(w.find('.edit-refused-why').text()).toBe('AI 回合中不能拖动')
    await fire(host, 'pointermove', center('fe.ui.extra'))
    expect(w.find('.edit-ghost').exists()).toBe(false)
    await fire(host, 'pointerup', center('fe.ui.extra'))
    expect(w.attributes('data-state')).toBe('idle')
    expect(w.emitted('draft')).toBeUndefined()
    expect(w.emitted('drop')).toBeUndefined()
  })

  it('G8：命令层放行、但所在的带不可拖（根层的带里的核心模块）——拖起即说明，不进拖动', async () => {
    const { w, host } = render({ rows: rows.map(r => ({ ...r, draggable: false })) })
    await fire(host, 'pointerdown', center('fe.ui.list'))
    expect(w.attributes('data-state')).toBe('refused')
    expect(w.find('.edit-refused-why').text()).toBe('根层的带就是层模块，换带等于移入，本轮不做')
    await fire(host, 'pointermove', center('fe.ui.extra'))
    expect(w.find('.edit-ghost').exists()).toBe(false)
    await fire(host, 'pointerup', center('fe.ui.extra'))
    expect(w.emitted('drop')).toBeUndefined()
  })

  it('落点被拒：提示写原因、不高亮、不发待定行，松手不换', async () => {
    const { w, host } = render({ refusal: (_id, s) => (s === 'low' ? '设计已锁定' : null) })
    await fire(host, 'pointerdown', center('fe.ui.list'))
    await fire(host, 'pointermove', center('fe.ui.extra'))
    expect(w.find('.edit-target').exists()).toBe(false)
    expect(w.find('.edit-hint-main').text()).toBe('设计已锁定')
    expect(w.emitted('draft')).toBeUndefined()
    await fire(host, 'pointerup', center('fe.ui.extra'))
    expect(w.emitted('drop')).toBeUndefined()
  })
})
