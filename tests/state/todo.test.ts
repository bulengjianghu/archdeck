/**
 * TD-1–TD-8（ADR-0093，第二十七轮 4-3）：待办的唯一数据源——分组口径（Q5）、范围、所属模块与顶层、跳转目标、
 * 合成提示（热度排名、不变式没有检查）、stale、countOf 与 of(m).count 同数、提示按种类合成一行。
 */
import { describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import { loadModel, type EvolutionStats, type ReviewState, type ReworkItem, type ReworkList } from '../../src/model'
import { createTodo, groupTodo, hintLines, TODO_REST_BUCKET, todoItemOf, todoKindOf, uncheckedInvariantsFallback } from '../../src/state/desk/browse/todo'

const MODEL = `
modules:
  - id: ui
    name: 界面
    responsibility: 界面
    children:
      - { id: ui.view, name: 视图, responsibility: 视图, invariants: [只读状态, { text: 不写文件 }] }
      - { id: ui.store, name: 状态, responsibility: 状态 }
  - id: core
    name: 内核
    responsibility: 内核
    invariants: [不依赖界面]
    children:
      - { id: core.api, name: 接口, responsibility: 接口 }
      - { id: core.impl, name: 实现, responsibility: 实现 }
relations:
  - { id: rel.q, from: ui.store, to: core.api, type: queries }
`
const { index } = loadModel([
  { path: 'system.yaml', text: 'system: { id: sys, name: 系统 }' },
  { path: 'modules.yaml', text: MODEL },
])

const item = (p: Partial<ReworkItem> & Pick<ReworkItem, 'id' | 'category' | 'severity'>): ReworkItem => ({
  rules: [],
  code: 'x',
  title: p.id,
  affected: [],
  actions: [],
  target: {},
  ...p,
})

const ITEMS: ReworkItem[] = [
  item({
    id: 'violation:new:layer:ui:*->ui.view',
    category: 'violation',
    severity: 'error',
    status: 'new',
    target: { modules: ['ui.view', 'core.impl'], dep: 'core.impl->ui.view' },
  }),
  item({
    id: 'violation:known:order:core/x:*->core.impl',
    category: 'violation',
    severity: 'warning',
    status: 'known',
    target: { modules: ['core.impl', 'core.api'], dep: 'core.api->core.impl' },
  }),
  item({
    id: 'violation:allowed:deps:ui:*->core.api',
    category: 'violation',
    severity: 'info',
    status: 'allowed',
    target: { modules: ['core.api', 'ui.view'] },
  }),
  item({ id: 'cycle:core', category: 'cycle', severity: 'error', target: { modules: ['core'] } }),
  item({ id: 'unconfirmed:rel.q', category: 'unconfirmed', severity: 'warning', target: { relation: 'rel.q' } }),
  item({ id: 'unconfirmed:info', category: 'unconfirmed', severity: 'info', target: { relation: 'rel.q' } }),
  item({
    id: 'undescribed:ui.view->core.api',
    category: 'undescribed',
    severity: 'info',
    target: { modules: ['ui.view', 'core.api'], dep: 'ui.view->core.api' },
  }),
  item({ id: 'unevidenced:ui.store->core.api', category: 'unevidenced', severity: 'warning', target: { modules: ['ui.store', 'core.api'], scenario: 'sc' } }),
  item({ id: 'ownership:src/x', category: 'ownership', severity: 'warning', target: { file: 'src/x.ts' } }),
  item({ id: 'description:bad', category: 'description', severity: 'warning', target: {} }),
  item({ id: 'review:ui.view', category: 'review', severity: 'warning', target: { modules: ['ui.view'] } }),
  item({ id: 'review:core', category: 'review', severity: 'warning', target: { modules: ['core'] } }),
  item({ id: 'split:core', category: 'split', severity: 'info', target: { modules: ['core'] } }),
  item({ id: 'surface:a', category: 'surface', severity: 'info', target: { modules: ['core.api'] } }),
  item({ id: 'surface:b', category: 'surface', severity: 'warning', target: { modules: ['core.api'] } }),
  item({ id: 'strata:stratum.not-uplift:ui', category: 'strata', severity: 'info', code: 'stratum.not-uplift', target: { modules: ['ui'] } }),
  item({ id: 'strata:stratum.instability-order:ui', category: 'strata', severity: 'info', code: 'stratum.instability-order', target: { modules: ['ui'] } }),
  item({ id: 'coupling:a~b', category: 'coupling', severity: 'info', target: { modules: ['ui.view', 'core.impl'] } }),
]
const LIST: ReworkList = { items: ITEMS, counts: { error: 2, warning: 8, info: 8 }, byCategory: {} as ReworkList['byCategory'], facts: true }

const DIFF = {
  count: 3,
  description: [],
  responsibility: [{}],
  abstraction: [],
  includes: [],
  excludes: [],
  mayDependOn: [],
  provides: [],
  children: [{}, {}],
  strata: [],
}
const REVIEW: Record<string, ReviewState> = {
  'ui.view': {
    status: 'stale',
    entry: { module: 'ui.view', at: '2026-11-01', hash: 'h', source: 'manual', src: { file: 'reviewed.yaml' } } as never,
    diff: DIFF as never,
  },
  core: { status: 'stale', entry: { module: 'core', at: '2026-11-01', hash: 'h', source: 'manual', src: { file: 'reviewed.yaml' } } as never },
}
const review = { of: (id: string): ReviewState => REVIEW[id] ?? { status: 'unreviewed' } }

const STATS = {
  days: 180,
  modules: new Map(
    [
      ['ui.view', 9],
      ['ui.store', 5],
      ['core.api', 5],
      ['core.impl', 0],
      ['core', 20],
    ].map(([id, changes]) => [
      id as string,
      { id: id as string, direct: true, changes: changes as number, fixes: 1, lines: 10, heat: 0, fixHeat: 0, commits: [] },
    ]),
  ),
} as unknown as EvolutionStats

const todo = (opts: Partial<Parameters<typeof createTodo>[0]> = {}) =>
  createTodo({
    index: () => index,
    rework: () => LIST,
    review,
    evolution: { stats: shallowRef(STATS) },
    report: () => null,
    ownersOf: f => (f === 'src/x.ts' ? ['core.impl'] : []),
    ...opts,
  })

describe('TD-2 分组口径（Q5）', () => {
  it('error / warning 全是待办：需复核进待确认，其余进待修；info 进提示', () => {
    const p = todo().project.value!
    expect(p.confirm.map(i => i.key)).toEqual(['review:ui.view', 'review:core'])
    expect(p.fix.map(i => i.kind)).toEqual(['violation', 'order', 'cycle', 'unproven', 'unevidenced', 'other-fix', 'other-fix', 'other-fix'])
    expect(p.count).toBe(LIST.counts.error + LIST.counts.warning)
    expect(p.count).toBe(p.confirm.length + p.fix.length)
  })
  it('次序规则的违规写 order；已豁免（info）进提示；未证实 info 进提示', () => {
    const kinds = Object.fromEntries(ITEMS.map(i => [i.id, todoKindOf(i)]))
    expect(kinds['violation:known:order:core/x:*->core.impl']).toEqual({ group: 'fix', kind: 'order' })
    expect(kinds['violation:allowed:deps:ui:*->core.api']).toEqual({ group: 'hint', kind: 'other-hint' })
    expect(kinds['unconfirmed:info']).toEqual({ group: 'hint', kind: 'other-hint' })
  })
  it('提示：拆分、表面、升维（ST-10 stratum.not-uplift）、逆稳定（ST-3）各有种类，其余为 other-hint', () => {
    const k = (id: string) => todoKindOf(ITEMS.find(i => i.id === id)!).kind
    expect(k('split:core')).toBe('split')
    expect(k('surface:a')).toBe('surface')
    expect(k('surface:b')).toBe('other-fix')
    expect(k('strata:stratum.not-uplift:ui')).toBe('uplift')
    expect(k('strata:stratum.instability-order:ui')).toBe('against')
    expect(k('coupling:a~b')).toBe('other-hint')
  })
  it('待确认：有差异摘要的是 review，写「确认后 … 变了」与处数；没有摘要的是 stale（确认过期）', () => {
    const p = todo().project.value!
    expect(p.confirm[0]).toMatchObject({ kind: 'review', module: 'ui.view', changes: 3, text: '确认后职责、子模块变了' })
    expect(p.confirm[1]).toMatchObject({ kind: 'stale', module: 'core' })
    expect(p.confirm[1].changes).toBeUndefined()
  })
})

describe('TD-4、TD-5 所属模块、顶层与跳转目标', () => {
  const t = (id: string) =>
    todoItemOf(
      index,
      ITEMS.find(i => i.id === id)!,
      { review: review.of, ownersOf: f => (f === 'src/x.ts' ? ['core.impl'] : []) },
    )
  it('所属模块：违规挂依赖方（X6）→ target.modules[0] → 关系依赖方 → 文件唯一归属；都没有为 null；顶层 = 根的子模块', () => {
    expect(t('violation:new:layer:ui:*->ui.view')).toMatchObject({ module: 'core.impl', top: 'core' })
    expect(t('unconfirmed:rel.q')).toMatchObject({ module: 'ui.store', top: 'ui' })
    expect(t('ownership:src/x')).toMatchObject({ module: 'core.impl', top: 'core' })
    expect(t('description:bad')).toMatchObject({ module: null, top: null, target: null })
  })
  it('指向两个模块的停在对照态它们之间的那一处（公共祖先这一层的 pairKey，方向为依赖方 → 被依赖方）', () => {
    expect(t('violation:new:layer:ui:*->ui.view').target).toEqual({ kind: 'place', level: 'sys', place: 'core=>ui' })
    expect(t('violation:known:order:core/x:*->core.impl').target).toEqual({ kind: 'place', level: 'core', place: 'core.api=>core.impl' })
    expect(t('unevidenced:ui.store->core.api').target).toEqual({ kind: 'place', level: 'sys', place: 'ui=>core' })
  })
  it('关系到它（公共祖先层选中关系）；文件选中文件；单个模块到模块', () => {
    expect(t('unconfirmed:rel.q').target).toEqual({ kind: 'selection', level: 'sys', selection: { kind: 'relation', id: 'rel.q' } })
    expect(t('ownership:src/x').target).toEqual({ kind: 'selection', level: 'core', selection: { kind: 'file', id: 'src/x.ts' } })
    expect(t('cycle:core').target).toEqual({ kind: 'module', id: 'core' })
  })
})

describe('TD-1 范围与 countOf', () => {
  it('of(m) 只含落在 m 子树里的返工项（目标模块、关系两端、依赖两端）；根 = project', () => {
    const s = todo()
    expect(s.of('sys')).toEqual(s.project.value)
    expect(s.of('ui.store')!.fix.map(i => i.key)).toEqual(['unconfirmed:rel.q', 'unevidenced:ui.store->core.api'])
    expect(s.of('nope')).toBeNull()
  })
  it('countOf(m) = of(m).count，每个模块都相等', () => {
    const s = todo()
    for (const id of [index.rootId, ...index.modules.keys()]) expect(s.countOf(id)).toBe(s.of(id)!.count)
    expect(s.countOf('ui.view')).toBe(2)
  })
  it('没有描述或返工清单时为 null，countOf 为 0', () => {
    const s = todo({ rework: () => null })
    expect(s.project.value).toBeNull()
    expect(s.of('ui')).toBeNull()
    expect(s.countOf('ui')).toBe(0)
  })
})

describe('TD-6、TD-7 合成提示', () => {
  it('模块范围：热度只写「全项目第 k / n」（并列同名次，S16 不给裸数）；不变式没有检查合成一行', () => {
    const h = todo().of('ui.store')!.hint
    expect(h.find(i => i.kind === 'heat')).toMatchObject({ key: 'heat:ui.store', text: '改动热度：全项目第 3 / 5' })
    expect(
      todo()
        .of('ui')!
        .hint.find(i => i.kind === 'unchecked-invariants'),
    ).toMatchObject({ key: 'invariants:ui', text: '2 条不变式没有检查' })
  })
  it('系统范围不给热度；不变式按全项目数；没有改动的模块不给热度', () => {
    const p = todo().project.value!.hint
    expect(p.some(i => i.kind === 'heat')).toBe(false)
    expect(p.find(i => i.kind === 'unchecked-invariants')!.text).toBe('3 条不变式没有检查')
    expect(
      todo()
        .of('core.impl')!
        .hint.some(i => i.kind === 'heat'),
    ).toBe(false)
  })
  it('提示不计入件数；注入的 uncheckedInvariants（线 A）优先于回落', () => {
    const s = todo({ uncheckedInvariants: () => 0 })
    expect(s.of('ui')!.hint.some(i => i.kind === 'unchecked-invariants')).toBe(false)
    expect(uncheckedInvariantsFallback(index, 'core')).toBe(1)
  })
})

describe('TD-11、TD-12 合成提示：逆稳定与超长文件（01 4-2）', () => {
  const s = todo({
    againstOf: id =>
      id === 'ui.view'
        ? [
            { module: 'core.impl', hit: { from: 0.47, to: 0.8 } },
            { module: 'core.api', hit: { from: 0.47, to: 0.6 } },
          ]
        : [],
    longFilesOf: id => ({
      files:
        id === 'ui.view'
          ? [
              { file: 'src/ui/a.ts', lines: 1004 },
              { file: 'src/ui/b.ts', lines: 716 },
            ]
          : [],
      max: 500,
    }),
  })
  it('模块范围各合成一行，不计入件数；逆稳定的目标是第一个更易变的模块，超长文件没有图上目标', () => {
    const v = s.of('ui.view')!
    const a = v.hint.find(i => i.key === 'against:ui.view')!
    expect(a).toMatchObject({ kind: 'against', target: { kind: 'module', id: 'core.impl' }, text: '依赖比自己更易变的模块 2 个：实现、接口 · I 0.47 → 0.80' })
    const l = v.hint.find(i => i.key === 'long-files:ui.view')!
    expect(l).toMatchObject({ kind: 'split', target: null, text: '2 个文件超过 500 行：a.ts 1004 · b.ts 716' })
    expect(v.count).toBe(v.confirm.length + v.fix.length)
  })
  it('系统范围不合成；没有的不出；合成项各自一行，不与同种类的返工项合并', () => {
    expect(s.project.value!.hint.some(i => i.key.startsWith('against:') || i.key.startsWith('long-files:'))).toBe(false)
    expect(s.of('ui.store')!.hint.some(i => i.key.startsWith('against:'))).toBe(false)
    const lines = hintLines([...s.of('core')!.hint, ...s.of('ui.view')!.hint])
    expect(lines.filter(l => l.kind === 'split').map(l => l.key)).toEqual(['split', 'long-files:ui.view'])
  })
})

describe('TD-8 提示按种类合成一行', () => {
  it('同种类合成一行带全部条目；其他提示按返工类别细分并用类别名', () => {
    const lines = hintLines(todo().project.value!.hint)
    expect(lines.map(l => [l.key, l.items.length])).toEqual([
      ['against', 1],
      ['split', 1],
      ['surface', 1],
      ['uplift', 1],
      ['invariants:sys', 1],
      ['other-hint:violation', 1],
      ['other-hint:unconfirmed', 1],
      ['other-hint:undescribed', 1],
      ['other-hint:coupling', 1],
    ])
    expect(lines.find(l => l.key === 'other-hint:coupling')!.label).toBe('时间耦合')
  })
})

describe('审核 X7：只有出处的返工项按出处补所属模块', () => {
  const at = (file: string, line?: number) => ({ in: 'description' as const, file, ...(line ? { line } : {}) })
  it('图解文件 explainers/<模块>.html 归那个模块；系统的图解归「系统」（null）', () => {
    const x = (file: string) =>
      todoItemOf(index, item({ id: `description:${file}`, category: 'description', severity: 'warning', at: at(file), affected: [] })).module
    expect(x('explainers/ui.view.html')).toBe('ui.view')
    expect(x('explainers/sys.html')).toBeNull()
  })
  it('描述文件：同一文件里出处在它之前最近的模块；源码出处：归属唯一时归它；补不出来的为 null', () => {
    const line = index.modules.get('core.api')!.src.line!
    const d = todoItemOf(index, item({ id: 'description:x', category: 'description', severity: 'warning', at: at('modules.yaml', line), affected: [] }))
    expect(d.module).toBe('core.api')
    const src = todoItemOf(index, item({ id: 'ownership:y', category: 'ownership', severity: 'warning', affected: [{ in: 'source', file: 'src/x.ts' }] }), {
      ownersOf: f => (f === 'src/x.ts' ? ['core.impl'] : []),
    })
    expect(src.module).toBe('core.impl')
    expect(
      todoItemOf(index, item({ id: 'description:z', category: 'description', severity: 'warning', at: at('nowhere.yaml'), affected: [] })).module,
    ).toBeNull()
  })
  it('补出来的归属也算进范围：of(模块) 与 countOf 都含它', () => {
    const extra = item({
      id: 'description:explainers/ui.view.html',
      category: 'description',
      severity: 'warning',
      at: at('explainers/ui.view.html'),
      affected: [],
    })
    const s = todo({ rework: () => ({ ...LIST, items: [...LIST.items, extra] }) })
    expect(s.of('ui.view')!.fix.some(i => i.key === extra.id)).toBe(true)
    expect(s.countOf('ui.view')).toBe(s.of('ui.view')!.count)
    expect(s.countOf('ui')).toBe(s.of('ui')!.count)
  })
})

describe('审核措辞：提示组名', () => {
  it('描述类的提示组名是「描述提醒」（不带「错误」）', () => {
    const d = todoItemOf(index, item({ id: 'description:info', category: 'description', severity: 'info', affected: [] }))
    expect(hintLines([d])[0].label).toBe('描述提醒')
  })
})

describe('E2、E4（第二十八轮波 3，T5）核对分组与人话结论', () => {
  const all = ITEMS.map(i => todoItemOf(index, i, { review: review.of, ownersOf: f => (f === 'src/x.ts' ? ['core.impl'] : []) }))
  const fix = all.filter(i => i.group === 'fix')
  it('模块对：dep 优先（依赖方 → 被依赖方），其次关系两端；只关一个模块的没有', () => {
    expect(all.find(i => i.key === 'violation:new:layer:ui:*->ui.view')?.pair).toEqual({ from: 'core.impl', to: 'ui.view' })
    expect(all.find(i => i.key === 'unconfirmed:rel.q')?.pair).toEqual({ from: 'ui.store', to: 'core.api' })
    expect(all.find(i => i.key === 'cycle:core')?.pair).toBeUndefined()
  })
  it('人话结论：未证实写「描述找不到代码依据」，违规写「违反规则：A → B」', () => {
    expect(all.find(i => i.key === 'unconfirmed:rel.q')?.conclusion).toMatch(/^描述找不到代码依据：「/)
    expect(all.find(i => i.key === 'violation:new:layer:ui:*->ui.view')?.conclusion).toMatch(/^违反规则（新增）：实现 → 视图/)
  })
  it('分组：组头件数相加 = 件数（总数始终是件数，不是组数）；按件数从多到少；不分时一组', () => {
    for (const by of ['pair', 'cause'] as const) {
      const g = groupTodo(index, fix, by)
      expect(g.reduce((n, b) => n + b.items.length, 0)).toBe(fix.length)
      const ranked = g.filter(b => b.key !== TODO_REST_BUCKET)
      expect(ranked.map(b => b.items.length)).toEqual([...ranked.map(b => b.items.length)].sort((a, b) => b - a))
      expect(new Set(g.map(b => b.key)).size).toBe(g.length)
    }
    expect(groupTodo(index, fix, 'none')).toEqual([{ key: 'all', label: '', items: fix }])
    expect(groupTodo(index, [], 'pair')).toEqual([])
    const byCause = groupTodo(index, fix, 'cause')
    expect(byCause.find(b => b.key === 'c:violation')?.label).toBe('违反规则')
    const byPair = groupTodo(index, fix, 'pair')
    expect(byPair.some(b => b.label === '实现 → 视图' || Object.values(b.pairOf ?? {}).includes('实现 → 视图'))).toBe(true)
  })
  it('E6（88 N6）：按模块对时只有一件的组并成最后一组「其余 N 对 · M 件」，行上留原来的组名；只有一组单件不并', () => {
    const mk = (key: string, from: string, to: string) => ({ ...fix[0], key, pair: { from, to } })
    const items = [mk('a1', 'core.impl', 'ui.view'), mk('a2', 'core.impl', 'ui.view'), mk('b', 'ui.store', 'core.api'), mk('c', 'core.api', 'ui.view')]
    const g = groupTodo(index, items, 'pair')
    expect(g.map(b => b.items.length)).toEqual([2, 2])
    const rest = g.at(-1)!
    expect(rest.key).toBe(TODO_REST_BUCKET)
    expect(rest.label).toBe('其余 2 对 · 2 件')
    expect(rest.items.map(x => x.key)).toEqual(['b', 'c'])
    expect(Object.keys(rest.pairOf ?? {})).toEqual(['b', 'c'])
    expect(groupTodo(index, items.slice(0, 3), 'pair').map(b => b.key)).not.toContain(TODO_REST_BUCKET)
    expect(groupTodo(index, items, 'cause').map(b => b.key)).not.toContain(TODO_REST_BUCKET)
  })
})
