/**
 * 影响面的两层口径（第二十五轮 R5，ADR-0078；DL-7 修订、DL-27 修订、DL-96、DL-97）：
 * 直接改动按分组（结构 / 文字 / 张级意图，含分层）、直接依赖者只看一跳、传入闭包只给数字；sketch-editor2 认可快照上直接改动覆盖实际改动。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  changeItems,
  directByGroup,
  estimateImpact,
  fieldGroup,
  IMPACT_GROUP_LANDING,
  incomingByRelations,
  loadModel,
  parseDesignSketches,
  strataChanges,
  type RawFile,
  type SketchSet,
} from '../../src/model'

const FIX = path.join(__dirname, '../fixtures/se2-approval')
const walk = (dir: string, rel = ''): RawFile[] =>
  fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap(e => {
    const r = rel ? `${rel}/${e.name}` : e.name
    return e.isDirectory() ? walk(dir, r) : [{ path: r, text: fs.readFileSync(path.join(dir, r), 'utf8') }]
  })

describe('DL-96 直接改动的分组', () => {
  it('字段 → 分组：角色、所在层、分层是张级意图；职责、原则、名称是文字；父模块、kind、可依赖、代码位置是结构', () => {
    expect(['role', 'stratum', 'strata'].map(fieldGroup)).toEqual(['intent', 'intent', 'intent'])
    expect(['responsibility', 'abstraction', 'name', 'description'].map(fieldGroup)).toEqual(['text', 'text', 'text', 'text'])
    expect(['parent', 'kind', 'mayDependOn', 'codeRefs'].map(fieldGroup)).toEqual(['structure', 'structure', 'structure', 'structure'])
  })
  it('映射点：结构 → 改代码、文字 → 改说明、张级意图 → 人来做（R1 的落点合入时只改这一处）', () => {
    expect(IMPACT_GROUP_LANDING).toEqual({ structure: 'code', text: 'describe', intent: 'owner' })
  })
})

const SMALL: RawFile[] = Object.entries({
  'system.yaml': 'system: { id: sys, name: S }',
  'intent/skeleton.yaml': `
sketch:
  id: skeleton
  mount: root
  lifetime: persistent
  modules:
    - { id: app, name: App, kind: layer }
`,
  'intent/strata.yaml': `
strata:
  app:
    - { id: top, name: 上, order: 1, mayDependOn: [low], members: [app.ui] }
    - { id: low, name: 下, order: 2, mayDependOn: [], members: [app.core, app.store] }
`,
  'modules/all.yaml': `
modules:
  - { id: app.ui, name: UI, parent: app }
  - { id: app.core, name: Core, parent: app }
  - { id: app.store, name: Store, parent: app }
  - { id: app.cli, name: Cli, parent: app, stratum: top }
relations:
  - { id: r.ui-core, from: app.ui, to: app.core, type: queries }
  - { id: r.cli-ui, from: app.cli, to: app.ui, type: commands }
  - { id: r.core-store, from: app.core, to: app.store, type: queries }
`,
}).map(([p, text]) => ({ path: p, text }))
const small = loadModel(SMALL).index

/** app 那张草图：只写要改的 */
const ALL = `  modules:\n    - { id: app.ui, name: UI }\n    - { id: app.core, name: Core }\n    - { id: app.store, name: Store }\n    - { id: app.cli, name: Cli, stratum: top }\n  relations:\n    - { id: r.ui-core, from: app.ui, to: app.core, type: queries }\n    - { id: r.cli-ui, from: app.cli, to: app.ui, type: commands }\n    - { id: r.core-store, from: app.core, to: app.store, type: queries }\n`
const sheet = (extra: string, body = ALL): SketchSet => {
  const [e] = parseDesignSketches([{ design: 'd', file: { path: 'designs/d/sketches/app.yaml', text: `sketch:\n  id: d\n  mount: app\n  lifetime: until-implemented\n${body}${extra}` } }])
  return { app: e.def }
}

describe('DL-96 张级意图：分层改了算直接改动', () => {
  it('把 store 从下层挪到上层：父模块 app 记一处张级意图', () => {
    const set = sheet(`  strata:\n    app:\n      - { id: top, name: 上, order: 1, mayDependOn: [low], members: [app.ui, app.store] }\n      - { id: low, name: 下, order: 2, mayDependOn: [], members: [app.core] }\n`)
    expect(strataChanges(set, small)).toEqual([{ mount: 'app', module: 'app' }])
    const est = estimateImpact(changeItems(set, small, 'd'), set, small, small, incomingByRelations(small))
    expect(directByGroup(est)).toEqual([{ group: 'intent', modules: ['app'] }])
    expect(est.fresh).toBe(false)
  })
  it('写了但与基线相同：不算', () => {
    const set = sheet(`  strata:\n    app:\n      - { id: top, name: 上, order: 1, mayDependOn: [low], members: [app.ui, app.cli] }\n      - { id: low, name: 下, order: 2, mayDependOn: [], members: [app.core, app.store] }\n`)
    expect(strataChanges(set, small)).toEqual([])
  })
  it('只估一轮的号（sheets: false）时不带分层', () => {
    const set = sheet(`  strata:\n    app:\n      - { id: top, name: 上, order: 1, members: [app.ui] }\n`)
    expect(estimateImpact([], set, small, small, incomingByRelations(small), { sheets: false }).direct).toEqual([])
  })
})

describe('DL-97 直接依赖者只看一跳，闭包只给数字', () => {
  it('删掉 store：core 是直接改动（关系的依赖方），ui 是一跳，cli 只计入闭包的数', () => {
    const set = sheet('', `  modules:\n    - { id: app.ui, name: UI }\n    - { id: app.core, name: Core }\n    - { id: app.cli, name: Cli, stratum: top }\n  relations:\n    - { id: r.ui-core, from: app.ui, to: app.core, type: queries }\n    - { id: r.cli-ui, from: app.cli, to: app.ui, type: commands }\n`)
    const est = estimateImpact(changeItems(set, small, 'd'), set, small, small, incomingByRelations(small))
    expect(est.directModules).toEqual(['app.core', 'app.store'])
    expect(est.dependents).toEqual(['app.ui'])
    expect(est.closure).toBe(1)
    expect(est.modules).toEqual(['app.core', 'app.store', 'app.ui'])
  })
  it('只改文字（职责）不带直接依赖者', () => {
    const set = sheet('', ALL.replace('{ id: app.core, name: Core }', '{ id: app.core, name: Core, responsibility: 算 }'))
    const est = estimateImpact(changeItems(set, small, 'd'), set, small, small, incomingByRelations(small))
    expect(directByGroup(est)).toEqual([{ group: 'text', modules: ['app.core'] }])
    expect(est.dependents).toEqual([])
    expect(est.closure).toBe(0)
  })
})

describe('R5 验收：sketch-editor2 认可快照（2f632ace，夹具）', () => {
  // 第二十五轮合并：与 B 线的同一份夹具共用（base = 设计基线的自描述，design/sketch-editor2/sketches = 认可时的草图）
  const SKETCHES = path.join(FIX, 'design/sketch-editor2/sketches')
  const baseline = loadModel(walk(path.join(FIX, 'base'))).index
  const entities = parseDesignSketches(
    fs.readdirSync(SKETCHES).map(f => ({ design: 'sketch-editor2', file: { path: `designs/sketch-editor2/sketches/${f}`, text: fs.readFileSync(path.join(SKETCHES, f), 'utf8') } })),
  )
  const set: SketchSet = Object.fromEntries(entities.map(e => [e.def.mount, e.def]))
  const actual = JSON.parse(fs.readFileSync(path.join(FIX, 'actual.json'), 'utf8')) as { covered: string[]; closure: string[]; missedBefore: string[] }
  const est = estimateImpact(changeItems(set, baseline, 'sketch-editor2'), set, baseline, baseline, incomingByRelations(baseline))

  it('不再漏 state 的分层：state 在直接改动的张级意图里（原口径漏估的就是它）', () => {
    expect(actual.missedBefore).toEqual(['state'])
    expect(est.direct.find(d => d.module === 'state')).toMatchObject({ group: 'intent' })
  })
  it('实际改的属于本设计的模块：都在直接改动里，只有关系被改指的依赖方在一跳里', () => {
    const near = new Set(est.modules)
    expect(actual.covered.filter(m => !near.has(m))).toEqual([])
    // present.canvas.legend：描述里只是两条关系的 to 跟着改了 ID（state.desk.legend → state.desk.browse.legend），属一跳
    expect(actual.covered.filter(m => !est.directModules.includes(m))).toEqual(['present.canvas.legend'])
    expect(est.dependents).toContain('present.canvas.legend')
  })
  it('估算闭包内实际改了的（原 ② 组）都在直接改动或一跳里', () => {
    expect(actual.closure.filter(m => !est.modules.includes(m))).toEqual([])
  })
  it('数字收窄：直接改动（不含旧 ID）远少于原口径的 102', () => {
    expect(est.directCount).toBeLessThan(40)
    expect(est.modules.length).toBeLessThan(102)
  })
})
