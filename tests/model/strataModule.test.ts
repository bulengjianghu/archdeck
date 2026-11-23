/**
 * 层是一个模块（ST-8、ST-9，ADR-0090）：多成员层报错（当前版本）/ 提醒（草图版本）、并列（order 相同）、索引的行与小谓词、
 * 并列的层互相依赖算违规（U2 口径不变）。
 */
import { describe, expect, it } from 'vitest'
import { isLayered, isParallel, loadModel } from '../../src/model'
import { layerJudgement } from '../../src/model/governance/rules'

const SYSTEM = 'system: { id: sys, name: S }'
const files = (text: string, extra: Record<string, string> = {}) =>
  Object.entries({ 'system.yaml': SYSTEM, 'm.yaml': text, ...extra }).map(([path, t]) => ({ path, text: t }))
const codes = (issues: { code: string; severity: string }[]) => issues.filter(i => i.severity !== 'info').map(i => `${i.severity}:${i.code}`)

const APP = `
modules:
  - id: app
    name: App
    responsibility: 应用
    children:
      - { id: app.ui, name: UI, responsibility: 界面 }
      - { id: app.cli, name: CLI, responsibility: 命令行 }
      - { id: app.core, name: Core, responsibility: 内核 }
`
const STRATA = `
strata:
  app:
    - { id: ui, name: 界面, order: 1, asks: a, admits: b, members: [app.ui], mayDependOn: [core] }
    - { id: cli, name: 命令行, order: 1, asks: a, admits: b, members: [app.cli], mayDependOn: [core] }
    - { id: core, name: 内核, order: 2, asks: a, admits: b, members: [app.core] }
`

describe('ST-9 并列的层', () => {
  it('order 相同即并列：索引给出行；层模块即 module；isParallel / isLayered', () => {
    const { index, issues } = loadModel(files(APP, { 'intent/strata.yaml': STRATA }))
    expect(codes(issues)).toEqual([])
    expect(index.strataRows.get('app')!.map(r => r.map(s => s.module))).toEqual([['app.ui', 'app.cli'], ['app.core']])
    expect(index.strata.get('app')!.map(s => [s.id, s.order, s.module])).toEqual([
      ['ui', 1, 'app.ui'],
      ['cli', 1, 'app.cli'],
      ['core', 2, 'app.core'],
    ])
    expect(isParallel(index, 'app.ui', 'app.cli')).toBe(true)
    expect(isParallel(index, 'app.ui', 'app.core')).toBe(false)
    expect(isLayered(index, 'app')).toBe(true)
    expect(isLayered(index, 'app.ui')).toBe(false)
  })

  it('并列的层之间出现依赖算违规（U2：互不在对方 mayDependOn 里）', () => {
    const { index } = loadModel(files(APP, { 'intent/strata.yaml': STRATA }))
    expect(layerJudgement(index, 'app.ui', 'app.cli')!.allowed).toBe(false)
    expect(layerJudgement(index, 'app.ui', 'app.core')!.allowed).toBe(true)
  })

  it('审核 M1、X2：并列的层彼此不许依赖——任一方把对方写进 mayDependOn 都报错 stratum.parallel-depends 并去掉；去掉后两个方向都判违规', () => {
    const one = STRATA.replace('members: [app.ui], mayDependOn: [core]', 'members: [app.ui], mayDependOn: [core, cli]')
    const a = loadModel(files(APP, { 'intent/strata.yaml': one }))
    expect(codes(a.issues)).toEqual(['error:stratum.parallel-depends'])
    expect(a.index.strata.get('app')!.map(s => s.mayDependOn)).toEqual([['core'], ['core'], undefined])
    expect(layerJudgement(a.index, 'app.ui', 'app.cli')!.allowed).toBe(false)
    expect(layerJudgement(a.index, 'app.cli', 'app.ui')!.allowed).toBe(false)
    const both = one.replace('members: [app.cli], mayDependOn: [core]', 'members: [app.cli], mayDependOn: [core, ui]')
    const { issues } = loadModel(files(APP, { 'intent/strata.yaml': both }))
    expect(codes(issues)).toEqual(['error:stratum.parallel-depends', 'error:stratum.parallel-depends'])
  })

  it('缺 order 的按声明次序补成 1, 2, …', () => {
    const plain = STRATA.replace(/order: \d, /g, '')
    const { index } = loadModel(files(APP, { 'intent/strata.yaml': plain }))
    expect(index.strata.get('app')!.map(s => s.order)).toEqual([1, 2, 3])
  })
})

describe('ST-8 层要是一个模块', () => {
  const MULTI = STRATA.replace('members: [app.ui], mayDependOn: [core]', 'members: [app.ui, app.cli], mayDependOn: [core]').replace(/ {4}- \{ id: cli,.*\n/, '')
  it('当前版本里多成员层报错，消息写明怎么改；声明照旧生效（议，Q16：旧草图与换带照常可用）', () => {
    const { index, issues } = loadModel(files(APP, { 'intent/strata.yaml': MULTI }))
    const e = issues.filter(i => i.code === 'stratum.multi-member')
    expect(e.map(i => i.severity)).toEqual(['error'])
    expect(e[0].message).toContain('层要是一个模块，多个成员请收成一个模块或改写成次序规则')
    expect(index.strata.get('app')![0].module).toBeUndefined()
    expect(index.strata.get('app')![1].module).toBe('app.core')
  })

  it('草图版本（设计的草图 + 当前版本的 intent/**）里只提醒', () => {
    const sk = `sketch:\n  id: d1\n  mount: app\n  strata:\n    app:\n      - { id: ui, name: 界面, order: 1, asks: a, admits: b, members: [app.ui, app.cli], mayDependOn: [core] }\n      - { id: core, name: 内核, order: 2, asks: a, admits: b, members: [app.core] }\n`
    const { issues } = loadModel([
      { path: 'system.yaml', text: SYSTEM },
      {
        path: 'intent/skeleton.yaml',
        text: 'sketch:\n  id: skeleton\n  mount: root\n  modules:\n    - id: app\n      name: App\n      responsibility: 应用\n      children:\n        - { id: app.ui, name: UI, responsibility: 界面 }\n        - { id: app.cli, name: CLI, responsibility: 命令行 }\n        - { id: app.core, name: Core, responsibility: 内核 }\n',
      },
      { path: 'sketches/app.yaml', text: sk },
    ])
    expect(issues.filter(i => i.code === 'stratum.multi-member').map(i => i.severity), JSON.stringify(issues.map(i => i.code))).toEqual(['warning'])
  })
})
