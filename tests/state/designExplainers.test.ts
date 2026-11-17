/**
 * R1（ADR-0069）视图状态层：desk.designExplainers——标签的目标（EX-12）与回落（EX-13）、写入意图（DL-81：判别、按设计的索引盖依据、写后重新加载；
 * EX-18 存为图解）、给检查单的模块集合（EX-17）；对话一轮说完把图解块交给它（任何模式）。
 */
import { shallowRef, nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import { DESIGN_EXPLAINER, designExplainerStatus, loadModel, readBasisMeta, type AgentBlock, type ModelIndex } from '../../src/model'
import { createDesignExplainers } from '../../src/state/desk/browse/explainers'
import { createDialogue, type AgentPush, type AgentTransport, type DialogueSketchPort } from '../../src/state/desk/dialogue'
import { NO_WRITER } from '../../src/state/sync/writer'
import type { ModelWriter } from '../../src/state/desk/ports'
import type { Selection } from '../../src/state/transition'

const page = (body: string) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`
const load = (yaml: string, ex: Record<string, string> = {}): ModelIndex =>
  loadModel([{ path: 'modules/m.yaml', text: yaml }, ...Object.entries(ex).map(([path, text]) => ({ path, text }))]).index

const CURRENT = `
system: { id: s, name: 系统 }
modules:
  - id: p
    name: 父
    children:
      - { id: p.a, name: 甲, responsibility: 甲。 }
`
const DESIGN = `
system: { id: s, name: 系统 }
modules:
  - id: p
    name: 父
    children:
      - { id: p.a, name: 甲, responsibility: 甲。 }
      - { id: p.c, name: 丙, responsibility: 新的丙。 }
`

function setup(opts: { files?: Record<string, string>; active?: boolean; writer?: ModelWriter } = {}) {
  const files = shallowRef<Record<string, string>>(opts.files ?? {})
  const index = shallowRef<ModelIndex | null>(load(DESIGN))
  const selection = shallowRef<Selection | null>(null)
  const sheet = shallowRef<string | null>('root')
  const writes: { design: string; target: string; html: string }[] = []
  let reloads = 0
  const writer: ModelWriter = opts.writer ?? {
    ...NO_WRITER,
    saveExplainer: async input => {
      writes.push(input)
      files.value = { ...files.value, [input.target]: input.html }
      return { ok: true, file: `explainers/${input.target}.html` }
    },
  }
  const ex = createDesignExplainers({
    design: 'd',
    files,
    index,
    current: () => load(CURRENT, { 'explainers/p.a.html': page('当前版本的甲') }),
    active: () => opts.active ?? true,
    selection: () => selection.value,
    sheet: () => sheet.value,
    writer,
    reload: async () => void reloads++,
  })
  return { ex, files, index, selection, sheet, writes, reloads: () => reloads }
}

describe('EX-12、EX-13 草图里的图解标签', () => {
  it('没有选中为设计图解；选中模块为它；设计优先、回落当前版本、都没有为 none', () => {
    const { ex, selection, files } = setup()
    expect(ex.target.value).toBe(DESIGN_EXPLAINER)
    expect(ex.view.value).toMatchObject({ source: 'none', target: DESIGN_EXPLAINER })
    selection.value = { kind: 'module', id: 'p.a' }
    expect(ex.view.value).toMatchObject({ source: 'current', target: 'p.a' })
    files.value = { 'p.a': page('设计里的甲') }
    expect(ex.view.value).toMatchObject({ source: 'design', target: 'p.a' })
    selection.value = { kind: 'module', id: 'p.c' }
    expect(ex.view.value).toMatchObject({ source: 'none', target: 'p.c' })
  })
  it('不在设计的草图里时没有（当前版本的图解行为不变，走 desk.explainers）', () => {
    expect(setup({ active: false }).ex.view.value).toBeNull()
  })
  it('EX-17：有图解的模块集合（不含设计图解）', () => {
    const { ex } = setup({ files: { [DESIGN_EXPLAINER]: page(''), 'p.c': page('') } })
    expect([...ex.modules.value]).toEqual(['p.c'])
    expect(ex.has('p.c')).toBe(true)
  })
})

describe('EX-12 修订、EX-20 图解跟主语，「设计图解 ›」', () => {
  it('进入非根张不选中：挂载模块的图解（主语头与内容一致）；回到根张为设计图解', () => {
    const { ex, sheet } = setup({ files: { p: page('父的') } })
    sheet.value = 'p'
    expect(ex.view.value).toMatchObject({ source: 'design', target: 'p' })
    sheet.value = 'root'
    expect(ex.target.value).toBe(DESIGN_EXPLAINER)
  })
  it('模块图解上点「设计图解 ›」看整份设计；选中或换张后回到主语的图解', async () => {
    const { ex, sheet, selection } = setup()
    sheet.value = 'p'
    ex.showDesign()
    expect(ex.target.value).toBe(DESIGN_EXPLAINER)
    expect(ex.subject.value).toBe('p')
    selection.value = { kind: 'module', id: 'p.a' }
    await nextTick()
    expect(ex.target.value).toBe('p.a')
    ex.showDesign()
    ex.showDesign(false)
    expect(ex.target.value).toBe('p.a')
    // 主语本来就是设计图解时不起作用
    sheet.value = 'root'
    selection.value = null
    await nextTick()
    ex.showDesign()
    expect(ex.overview.value).toBe(false)
  })
})

describe('DL-81 收下一轮的图解块', () => {
  it('判别通过的盖上依据写盘、重新加载；结果按块记下；写后标签显示设计里的且不过期', async () => {
    const { ex, writes, selection, index, reloads } = setup()
    const blocks: AgentBlock[] = [
      { kind: 'answer', parts: [{ text: '好' }] },
      { kind: 'explainer', target: 'p.c', html: page('<span data-arch="p.c">丙</span>') },
    ]
    await ex.accept(blocks, 't1')
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ design: 'd', target: 'p.c' })
    expect(readBasisMeta(writes[0].html)?.startsWith('d1 ')).toBe(true)
    expect(reloads()).toBe(1)
    expect(ex.outcome('t1', 1)).toEqual({ ok: true, target: 'p.c', file: 'explainers/p.c.html' })
    selection.value = { kind: 'module', id: 'p.c' }
    const v = ex.view.value
    expect(v?.source === 'design' && v.status.stale).toBe(false)
    // EX-15：设计里改了丙的职责 → 可能过期
    index.value = load(DESIGN.replace('新的丙。', '丙改了。'))
    const after = ex.view.value
    expect(after?.source === 'design' && after.status.stale).toBe(true)
    expect(designExplainerStatus(index.value, 'p.c', writes[0].html).changes.length).toBeGreaterThan(0)
  })
  it('判别不过的不写，原因记在块上；写入失败也记', async () => {
    const { ex, writes } = setup()
    await ex.accept([{ kind: 'explainer', target: 'p.zz', html: page('') }], 't2')
    expect(writes).toHaveLength(0)
    expect(ex.outcome('t2', 0)).toMatchObject({ ok: false, target: 'p.zz' })
    const failing = setup({ writer: { ...NO_WRITER, saveExplainer: async () => ({ ok: false, error: '磁盘满' }) } })
    await failing.ex.accept([{ kind: 'explainer', target: 'p.c', html: page('') }], 't3')
    expect(failing.ex.outcome('t3', 0)).toEqual({ ok: false, target: 'p.c', reasons: ['磁盘满'] })
  })
  it('没有写入通道时说清', async () => {
    const { ex } = setup({ writer: NO_WRITER })
    await ex.accept([{ kind: 'explainer', target: 'p.c', html: page('') }], 't4')
    expect(ex.outcome('t4', 0)).toMatchObject({ ok: false, reasons: ['没有写入通道'] })
  })
})

describe('EX-18 机制图存为图解', () => {
  it('锚在框上存为它的图解；锚在挂载点上存为设计图解', async () => {
    const { ex, writes } = setup()
    const svg = '<svg viewBox="0 0 10 10"></svg>'
    expect(ex.diagramTarget({ kind: 'module', module: 'p.c', sheet: 'p' })).toBe('p.c')
    expect(ex.diagramTarget({ kind: 'module', module: 'p', sheet: 'p' })).toBe(DESIGN_EXPLAINER)
    expect(ex.diagramTarget({ kind: 'module', module: 'p.ghost', sheet: 'p' })).toBe(DESIGN_EXPLAINER)
    expect(await ex.saveDiagram(svg, '一张图', { kind: 'module', module: 'p.c', sheet: 'p' })).toMatchObject({ ok: true, target: 'p.c' })
    expect(writes[0].html).toContain(svg)
    expect(writes[0].html).toContain('<title>丙</title>')
  })
  it('DL-83：生成与重新生成的话', () => {
    const { ex } = setup()
    expect(ex.request('p.c')).toBe('给「丙」（p.c）生成图解。')
    expect(ex.request(DESIGN_EXPLAINER, true)).toContain('重新生成设计图解')
  })
})

describe('DL-81 对话一轮说完把图解块交给设计图解分组（任何模式）', () => {
  it('草图里「问」的一轮也交；不在草图里不交', async () => {
    const got: string[] = []
    let push: (e: AgentPush) => void = () => {}
    const transport: AgentTransport = { turn: async () => ({ ok: true }), stop: async () => {}, subscribe: (_p, cb) => ((push = cb), () => {}) }
    const port = (active: boolean): DialogueSketchPort => ({
      active: () => active,
      design: () => 'd',
      mount: () => 'p',
      context: () => null,
      apply: () => undefined,
      nameOf: () => undefined,
      explainers: (blocks, turn) => got.push(`${turn}:${blocks.map(b => b.kind).join(',')}`),
    })
    for (const active of [true, false]) {
      const d = createDialogue({
        project: 'x',
        index: shallowRef(load(DESIGN)),
        selection: shallowRef(null),
        step: shallowRef(null),
        perspective: shallowRef(active ? 'sketch' : 'structure'),
        transport,
        openTab: () => {},
        sketch: port(active),
      })
      d.send({ text: '讲讲这份设计', mode: 'ask', images: [] })
      const turn = (d.state.value.run as { turn: string }).turn
      push({ turn, type: 'done', blocks: [{ kind: 'explainer', target: DESIGN_EXPLAINER, html: page('') }] })
      await nextTick()
    }
    expect(got).toHaveLength(1)
    expect(got[0]).toMatch(/:explainer$/)
  })
})
