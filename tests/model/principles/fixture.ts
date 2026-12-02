/** 第二十九轮原则目录的单测夹具：样例项目 + principles/ */
import { sampleFiles } from '../../fixtures/sample'

export const GOALS = `goals:
  - { id: GO1, name: 感知, text: 让人看懂系统 }
  - { id: GO2, name: 不卸载, text: 人保有判断 }
`
export const PRINCIPLES = `themes:
  - { id: ownership, name: 谁拥有什么 }
  - { id: view, name: 怎么看 }
sources:
  readonly: ['docs/adr/**']
principles:
  - { id: SP1, name: 心智模型优先, text: 先让人看懂, for: [GO1] }
  - { id: SP2, name: 意图·描述·代码分开, text: 三者分开, for: [GO2] }
  - { id: SP9, name: 没人用的原则, text: 孤儿, for: [GO1] }
`
export const CONCLUSIONS = `conclusions:
  - id: 0019-1
    name: 界面只看问说认可
    theme: ownership
    versions:
      - { v: 1, text: 页面只追加人拥有的文件, basedOn: [SP2], state: old, at: '2026-10-20' }
      - { v: 2, text: 界面只看、问、说、认可, basedOn: [SP2, SP1], rules: [PO-2], state: current, at: '2026-12-01' }
  - id: 0098-5
    name: 写入只经写入层
    theme: ownership
    versions:
      - { v: 1, text: 写入只经写入层一个入口, basedOn: ['0019-1@v2'], state: current, at: '2026-12-01' }
  - id: 0094-1
    name: 人只在 GIX 拍板
    theme: ownership
    versions:
      - { v: 1, text: 人只在 GIX 拍板, basedOn: [SP2], state: current, at: '2026-11-20' }
  - id: dethrone-d1
    name: 架构台独立
    theme: view
    supersedes: ['0094-1']
    versions:
      - { v: 1, text: 架构台独立，界面只为看懂, basedOn: [SP1], state: current, at: '2026-12-01' }
  - id: say-d2
    name: 认可前说一说
    theme: view
    versions:
      - { v: 1, text: 认可前先说, basedOn: [SP1], state: target, at: '2026-12-02', design: say, decision: d2 }
`

export const LANDINGS = `module:
  id: infra.extra
  name: Extra
  parent: infra
  conclusions: ['0019-1@v1', '0098-5']
  invariants:
    - { text: 只经一个入口, conclusion: 0098-5 }
    - 普通的一条
`

export function withPrinciples(extra: Record<string, string> = {}) {
  return sampleFiles({
    'principles/goals.yaml': GOALS,
    'principles/principles.yaml': PRINCIPLES,
    'principles/conclusions/ownership.yaml': CONCLUSIONS,
    ...extra,
  })
}

