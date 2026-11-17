/** R1（ADR-0069）：设计里的图解——EX-11–EX-18、DL-80–DL-83 */
import { describe, expect, it } from 'vitest'
import {
  DESIGN_BASIS_VERSION,
  DESIGN_EXPLAINER,
  EXPLAIN_GUIDE,
  buildContextPack,
  createProtocolReader,
  designBasis,
  designExplainerFile,
  designExplainerModules,
  designExplainerStatus,
  designExplainerTarget,
  designExplainerTargetOf,
  diagramExplainerHtml,
  explainTargetOf,
  explainerCopyLine,
  explainerCopyPlan,
  explainerRequest,
  explainerStatus,
  isDesignExplainerTarget,
  judgeExplainerBlock,
  loadModel,
  noteRefs,
  parseBasis,
  parseBlock,
  readBasisMeta,
  resolveDesignExplainer,
  stampDesignBasis,
  stripBasisMeta,
  type AgentEvent,
  type ModelIndex,
} from '../../src/model'

const page = (body: string, meta = '') => `<!doctype html><html><head><meta charset="utf-8">${meta}<title>t</title></head><body>${body}</body></html>`

/** 当前版本：p 下甲、乙；甲有图解 */
const CURRENT = `
system: { id: s, name: 系统 }
modules:
  - id: p
    name: 父模块
    responsibility: 父模块的职责。
    children:
      - { id: p.a, name: 甲, responsibility: 甲的职责。 }
      - { id: p.b, name: 乙, responsibility: 乙的职责。 }
relations:
  - { id: r1, from: p.a, to: p.b, type: commands, purpose: 交给乙 }
`
/** 设计：甲改名为会话并新加丙（新模块） */
const DESIGN = `
system: { id: s, name: 系统 }
modules:
  - id: p
    name: 父模块
    responsibility: 父模块的职责。
    children:
      - { id: p.a, name: 甲, responsibility: 甲的职责。 }
      - { id: p.b, name: 乙, responsibility: 乙的职责。 }
      - { id: p.c, name: 丙, responsibility: 新的丙。 }
relations:
  - { id: r1, from: p.a, to: p.b, type: commands, purpose: 交给乙 }
  - { id: r2, from: p.c, to: p.a, type: queries }
`

const load = (yaml: string, explainers: Record<string, string> = {}): ModelIndex =>
  loadModel([{ path: 'modules/m.yaml', text: yaml }, ...Object.entries(explainers).map(([path, text]) => ({ path, text }))]).index

const current = load(CURRENT, { 'explainers/p.a.html': page('<p>当前版本的甲</p>') })
const design = load(DESIGN)

describe('EX-11 存放与目标名', () => {
  it('设计图解的保留名、模块 ID 合法，路径分隔与点开头不合法', () => {
    expect(isDesignExplainerTarget(DESIGN_EXPLAINER)).toBe(true)
    expect(isDesignExplainerTarget('state.transition.session')).toBe(true)
    expect(isDesignExplainerTarget('../x')).toBe(false)
    expect(isDesignExplainerTarget('.hidden')).toBe(false)
    expect(isDesignExplainerTarget('a/b')).toBe(false)
    expect(isDesignExplainerTarget(3)).toBe(false)
  })
  it('文件 explainers/<目标>.html；只认 .html，讲法要求等不算', () => {
    expect(designExplainerFile('p.c')).toBe('explainers/p.c.html')
    expect(designExplainerFile(DESIGN_EXPLAINER)).toBe('explainers/_design.html')
    expect(designExplainerTargetOf('p.c.html')).toBe('p.c')
    expect(designExplainerTargetOf('_design.html')).toBe('_design')
    expect(designExplainerTargetOf('p.c.notes.md')).toBeNull()
  })
})

describe('EX-12 标签的目标（第二十五轮修订：跟着主语）', () => {
  it('非根张无选中 → 挂载模块的图解；选中关系等别的对象同无选中', () => {
    expect(designExplainerTarget(null, 's', 'p.c')).toBe('p.c')
    expect(designExplainerTarget({ kind: 'relation', id: 'r1' }, 's', 'p.c')).toBe('p.c')
  })
  it('根张无选中、或在任何张上选中设计根 → 设计图解；选中非根模块 → 它', () => {
    expect(designExplainerTarget(null, 's', 'root')).toBe(DESIGN_EXPLAINER)
    expect(designExplainerTarget({ kind: 'module', id: 's' }, 's', 'p.c')).toBe(DESIGN_EXPLAINER)
    expect(designExplainerTarget({ kind: 'module', id: 'p.c.d' }, 's', 'p.c')).toBe('p.c.d')
  })
  it('不知道所在张（缺省）按根张', () => {
    expect(designExplainerTarget({ kind: 'module', id: 'p.c' }, 's')).toBe('p.c')
    expect(designExplainerTarget(null, 's')).toBe(DESIGN_EXPLAINER)
    expect(designExplainerTarget({ kind: 'module', id: 's' }, 's')).toBe(DESIGN_EXPLAINER)
    expect(designExplainerTarget({ kind: 'relation', id: 'r1' }, 's')).toBe(DESIGN_EXPLAINER)
  })
})

describe('EX-13 回落', () => {
  const input = (files: Record<string, string>) => ({ design, files, current })
  it('设计里有的优先', () => {
    const v = resolveDesignExplainer(input({ 'p.a': page('<p>设计里的甲</p>') }), 'p.a')
    expect(v.source).toBe('design')
    expect(v.source !== 'none' && v.html).toContain('设计里的甲')
  })
  it('设计里没有、当前版本有：回落到当前版本', () => {
    const v = resolveDesignExplainer(input({}), 'p.a')
    expect(v.source).toBe('current')
    expect(v.source !== 'none' && v.html).toContain('当前版本的甲')
  })
  it('两份都没有为 none；设计图解不回落（当前版本的根图解不算）', () => {
    expect(resolveDesignExplainer(input({}), 'p.c').source).toBe('none')
    const withRoot = { design, files: {}, current: load(CURRENT, { 'explainers/s.html': page('总览') }) }
    expect(resolveDesignExplainer(withRoot, DESIGN_EXPLAINER).source).toBe('none')
  })
  it('没有当前版本时不回落', () => {
    expect(resolveDesignExplainer({ design, files: {}, current: null }, 'p.a').source).toBe('none')
  })
})

describe('EX-14 引用按设计的索引', () => {
  it('新模块可点、不在设计里的不列；「图解 ›」看设计或当前版本', () => {
    const html = page('<span data-arch="p.c">丙</span><span data-arch="p.a">甲</span><span data-arch="p.gone">没了</span>')
    const v = resolveDesignExplainer({ design, files: { [DESIGN_EXPLAINER]: html }, current }, DESIGN_EXPLAINER)
    if (v.source === 'none') throw new Error('应有')
    expect(Object.keys(v.refs).sort()).toEqual(['p.a', 'p.c'])
    expect(v.refs['p.c'].name).toBe('丙')
    expect(v.refs['p.a'].explainer).toBe(true)
    expect(v.refs['p.c'].explainer).toBe(false)
  })
})

describe('EX-15 依据与可能过期', () => {
  it('盖上 d1 依据后一致；改了职责即可能过期，改动列出', () => {
    const html = stampDesignBasis(design, 'p.c', page('<p>丙</p>'))
    expect(readBasisMeta(html)?.startsWith(`${DESIGN_BASIS_VERSION} `)).toBe(true)
    expect(designExplainerStatus(design, 'p.c', html).stale).toBe(false)
    const changed = load(DESIGN.replace('新的丙。', '丙改了职责。'))
    const st = designExplainerStatus(changed, 'p.c', html)
    expect(st.stale).toBe(true)
    expect(st.changes.length).toBeGreaterThan(0)
  })
  it('改了自己的关系也算（有一端是它）', () => {
    const html = stampDesignBasis(design, 'p.c', page('<p>丙</p>'))
    const rel = load(DESIGN.replace('{ id: r2, from: p.c, to: p.a, type: queries }', '{ id: r2, from: p.c, to: p.b, type: queries }'))
    const st = designExplainerStatus(rel, 'p.c', html)
    expect(st.stale).toBe(true)
    expect(st.changes.map(c => c.key)).toContain('rel:r2')
  })
  it('别的模块的职责变了不影响模块图解，但影响设计图解', () => {
    const mod = stampDesignBasis(design, 'p.c', page(''))
    const whole = stampDesignBasis(design, DESIGN_EXPLAINER, page(''))
    const other = load(DESIGN.replace('乙的职责。', '乙换了职责。'))
    expect(designExplainerStatus(other, 'p.c', mod).stale).toBe(false)
    expect(designExplainerStatus(other, DESIGN_EXPLAINER, whole).stale).toBe(true)
  })
  it('没有依据、模块已不在设计里都按可能过期', () => {
    expect(designExplainerStatus(design, 'p.c', page('')).stale).toBe(true)
    const html = stampDesignBasis(design, 'p.c', page(''))
    const gone = designExplainerStatus(load(CURRENT), 'p.c', html)
    expect(gone).toMatchObject({ stale: true, gone: true })
    expect(designBasis(load(CURRENT), 'p.c')).toBeNull()
  })
  it('当前版本读 d1 当作没有记录依据（v1 与 d1 不混）', () => {
    const html = stampDesignBasis(design, 'p.a', page(''))
    expect(parseBasis(readBasisMeta(html))).toBeNull()
    const cur = load(CURRENT, { 'explainers/p.a.html': html })
    expect(explainerStatus(cur, 'p.a')?.recorded).toBeNull()
  })
})

describe('EX-16 归档复制', () => {
  const files = {
    [DESIGN_EXPLAINER]: page('设计'),
    'p.a': stampDesignBasis(design, 'p.a', page('设计里的甲')),
    'p.b': stampDesignBasis(design, 'p.b', page('设计里的乙')),
    'p.c': page('丙'),
  }
  it('复制没有图解的、同名已有不覆盖、模块不在当前版本不复制、设计图解不复制', () => {
    const plan = explainerCopyPlan(files, current)
    expect(plan.copy.map(c => c.module)).toEqual(['p.b'])
    expect(plan.copy[0].file).toBe('explainers/p.b.html')
    expect(plan.kept).toEqual(['p.a'])
    expect(plan.skipped).toEqual(['p.c'])
  })
  it('复制的去掉设计的依据（当前版本按「未记录依据」核对）', () => {
    const plan = explainerCopyPlan(files, current)
    expect(readBasisMeta(plan.copy[0].html)).toBeNull()
    expect(plan.copy[0].html).toContain('设计里的乙')
    expect(stripBasisMeta(page('x'))).toBe(page('x'))
  })
  it('归档报告的一行', () => {
    expect(explainerCopyLine({ copied: ['p.b'], kept: ['p.a'], skipped: ['p.c'] })).toBe(
      '图解：复制 1 份到当前版本作初稿；当前版本已有、未覆盖 1 份（p.a）；模块不在当前版本、未复制 1 份（p.c）',
    )
    expect(explainerCopyLine({ copied: [], kept: [], skipped: [] })).toBe('')
  })
})

describe('EX-17 有图解的模块集合', () => {
  it('不含设计图解；没有为空集', () => {
    expect([...designExplainerModules({ [DESIGN_EXPLAINER]: 'x', 'p.c': 'y' })]).toEqual(['p.c'])
    expect(designExplainerModules(undefined).size).toBe(0)
  })
})

describe('EX-19 设计记录的引用', () => {
  it('条目 id → 一行原文（决定、血缘、待定）；没有记录为空', () => {
    const refs = noteRefs({
      decisions: [{ id: 'd1', question: '会话放哪层', choice: '规则层', why: '纯函数', at: 'x', by: 'ai' }],
      lineage: [{ id: 'l1', from: ['state.desk.edit.session'], to: ['state.transition.session'], kind: 'move', at: 'x', by: 'ai' }],
      open: [{ id: 'q1', question: '要不要拆', recommend: '先不拆', at: 'x', by: 'ai' }],
      handoffs: [],
      seq: { d: 2, l: 2, q: 2, h: 1 },
    })
    expect(Object.keys(refs)).toEqual(['d1', 'l1', 'q1'])
    expect(refs.d1).toContain('会话放哪层 → 规则层')
    expect(refs.l1).toContain('state.transition.session ← state.desk.edit.session')
    expect(refs.q1).toContain('推荐 先不拆')
    expect(noteRefs(null)).toEqual({})
  })
})

describe('EX-18 机制图存为图解', () => {
  it('包成自包含 HTML：标题、图、说明，深浅色，转义', () => {
    const html = diagramExplainerHtml('<svg viewBox="0 0 10 10"></svg>', '说明 <a>', '丙')
    expect(html).toMatch(/^<!doctype html>/)
    expect(html).toContain('<svg viewBox="0 0 10 10"></svg>')
    expect(html).toContain('说明 &lt;a&gt;')
    expect(html).toContain('prefers-color-scheme: dark')
    expect(judgeExplainerBlock(design, { kind: 'explainer', target: 'p.c', html }).ok).toBe(true)
  })
})

describe('DL-80 图解块的形状', () => {
  it('target 与 html 都要有；多出的键不收', () => {
    expect(parseBlock({ kind: 'explainer', target: 'p.c', html: page('') })).toMatchObject({ ok: true, value: { kind: 'explainer', target: 'p.c' } })
    expect(parseBlock({ kind: 'explainer', html: page('') }).ok).toBe(false)
    expect(parseBlock({ kind: 'explainer', target: 'p.c', html: '纯文字' }).ok).toBe(false)
    expect(parseBlock({ kind: 'explainer', target: 'p.c', html: page(''), summary: 'x' }).ok).toBe(false)
  })
  it('不写 html 时后跟原样 HTML 段（可多行），读成一块', () => {
    const r = createProtocolReader()
    const out: AgentEvent[] = []
    for (const line of [
      '{"type":"block","block":{"kind":"explainer","target":"_design"}}',
      '<!doctype html>',
      '<html><head><title>t</title></head>',
      '<body><p data-arch="p.c">丙</p></body>',
      '</html>',
      '{"type":"done"}',
    ])
      out.push(...r.feed(line))
    out.push(...r.end())
    const b = out.find(e => e.type === 'block')
    expect(b?.type === 'block' && b.block.kind === 'explainer' && b.block.html).toMatch(/^<!doctype html>[\s\S]*<\/html>$/)
    expect(out.at(-1)).toEqual({ type: 'done' })
  })
  it('HTML 段没写完：记成一块 invalid（of explainer），不吞后面的行', () => {
    const r = createProtocolReader()
    const out = [...r.feed('{"type":"block","block":{"kind":"explainer","target":"p.c"}}'), ...r.feed('<html><body>半截'), ...r.end()]
    expect(out).toHaveLength(1)
    expect(out[0].type === 'block' && out[0].block).toMatchObject({ kind: 'invalid', of: 'explainer' })
  })
  it('块后面没跟 HTML 段：这块 invalid，下一行照常读', () => {
    const r = createProtocolReader()
    const out = [...r.feed('{"type":"block","block":{"kind":"explainer","target":"p.c"}}'), ...r.feed('{"type":"text","text":"你好"}')]
    expect(out[0].type === 'block' && out[0].block.kind).toBe('invalid')
    expect(out[1]).toEqual({ type: 'text', text: '你好' })
  })
})

describe('DL-81 图解块的判别', () => {
  it('目标要在设计里（新模块也算）或 _design；HTML 要完整', () => {
    expect(judgeExplainerBlock(design, { kind: 'explainer', target: 'p.c', html: page('') }).ok).toBe(true)
    expect(judgeExplainerBlock(design, { kind: 'explainer', target: DESIGN_EXPLAINER, html: page('') }).ok).toBe(true)
    expect(judgeExplainerBlock(design, { kind: 'explainer', target: 'p.zz', html: page('') })).toMatchObject({ ok: false })
    expect(judgeExplainerBlock(design, { kind: 'explainer', target: '../x', html: page('') })).toMatchObject({ ok: false })
    expect(judgeExplainerBlock(design, { kind: 'explainer', target: 'p.c', html: '<p>半截</p>' })).toMatchObject({ ok: false })
  })
  it('引用对不上的模块不拒（显示时划删除线）', () => {
    expect(judgeExplainerBlock(design, { kind: 'explainer', target: 'p.c', html: page('<span data-arch="nope">x</span>') }).ok).toBe(true)
  })
})

describe('DL-82 上下文包的图解段', () => {
  it('锚在框上为那个框；锚在挂载点上、根或没有锚点为设计图解', () => {
    expect(explainTargetOf({ kind: 'module', module: 'p.c', sheet: 'p' }, 's')).toBe('p.c')
    expect(explainTargetOf({ kind: 'module', module: 'p', sheet: 'p' }, 's')).toBe(DESIGN_EXPLAINER)
    expect(explainTargetOf({ kind: 'module', module: 's' }, 's')).toBe(DESIGN_EXPLAINER)
    expect(explainTargetOf({ kind: 'none' }, 's')).toBe(DESIGN_EXPLAINER)
  })
  it('设计里带图解段（目标、已有、原文、设计记录与写法）；不在设计里不带', () => {
    const explain = { design: 'd', target: 'p.c', existing: ['p.c'], html: page('旧') }
    const pack = buildContextPack(design, { project: 'x', anchor: { kind: 'module', module: 'p.c', sheet: 'p' }, mode: 'edit', text: '给丙生成图解', explain })
    expect(pack.explain).toMatchObject({ design: 'd', target: 'p.c', existing: ['p.c'] })
    expect(pack.explain?.guide.join('\n')).toContain('memory.record')
    expect(pack.explain?.guide).toEqual(EXPLAIN_GUIDE)
    expect(pack.explain?.guide.join('\n')).toContain('改之前')
    const plain = buildContextPack(design, { project: 'x', anchor: { kind: 'none' }, mode: 'ask', text: '问' })
    expect('explain' in plain).toBe(false)
  })
})

describe('DL-83 生成一轮的请求', () => {
  it('模块与设计、生成与重新生成', () => {
    expect(explainerRequest('p.c', '丙')).toBe('给「丙」（p.c）生成图解。')
    expect(explainerRequest('p.c', '丙', true)).toContain('重新生成')
    expect(explainerRequest(DESIGN_EXPLAINER, '')).toContain('讲讲这份设计')
    expect(explainerRequest(DESIGN_EXPLAINER, '', true)).toContain('重新生成设计图解')
  })
})
