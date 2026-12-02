/**
 * 第二十九轮终审 R-13、R-18（ui-principle 接线）：页面把锚点核对整份交给返工清单；没有所属模块的原则类件按 owner 跳到原则 / 结论。
 */
import { describe, expect, it } from 'vitest'
import { checkAnchors, loadModel, principleItems, reworkList } from '../../src/model'
import { paragraphsOf } from '../../src/model/principles/anchors'
import { anchorCheckInput, type AnchorsPayload } from '../../src/state/desk/browse/principles'
import { ownerTarget, todoTargetOf } from '../../src/state/desk/browse/todo'
import { GOALS, PRINCIPLES } from '../model/principles/fixture'
import { sampleFiles } from '../fixtures/sample'

const ADR = '# ADR-0019\n\n## 决策\n\n页面只追加人拥有的文件。\n'
const conclusions = (fp: string) => `conclusions:
  - id: 0019-1
    name: 界面只看问说认可
    theme: ownership
    source: [{ doc: docs/adr/0019.md, heading: ['决策'], para: 1, fp: ${fp}, conclusionFp: aaaaaaaaaaaa }]
    versions:
      - { v: 1, text: '界面只看、问、说、认可', basedOn: [SP2], state: current, at: '2026-12-01' }
`
const fp = paragraphsOf(ADR).find(x => x.heading.at(-1) === '决策')!.fp
const index = loadModel(
  sampleFiles({ 'principles/goals.yaml': GOALS, 'principles/principles.yaml': PRINCIPLES, 'principles/conclusions/o.yaml': conclusions(fp) }),
).index
/** 端点给的文档（JSON 往返后的形状） */
const payload = (): AnchorsPayload =>
  JSON.parse(JSON.stringify(checkAnchors(index, new Map([['docs/adr/0019.md', ADR.replace('文件。', '文件，不改别的。')]])))) as AnchorsPayload

describe('R-13：锚点核对进返工清单', () => {
  it('端点文档 → anchors 输入；没有 summary 或没读到为 null', () => {
    const doc = payload()
    expect(anchorCheckInput(doc)).toMatchObject({ summary: doc.summary, unreadable: [] })
    expect(anchorCheckInput(null)).toBeNull()
    expect(anchorCheckInput({ anchors: [] })).toBeNull()
  })
  it('段落改了的锚点在返工清单里出件，带 owner', () => {
    const anchors = anchorCheckInput(payload())!
    expect(anchors.summary.drift).toBe(1)
    const list = reworkList({ index, issues: [], anchors })
    const it = list.items.find(i => i.id === 'anchor.drift:cl:0019-1:0')
    expect(it).toMatchObject({ category: 'principle', owner: 'cl:0019-1' })
    expect(reworkList({ index, issues: [] }).items.some(i => i.id.startsWith('anchor.'))).toBe(false)
  })
})

describe('R-18：没有所属模块的原则类件按 owner 跳', () => {
  it('pr: 选中原则、cl: 选中结论（去掉钉的版本），落点 ref 不跳', () => {
    expect(ownerTarget('pr:SP1')).toEqual({ kind: 'subject', selection: { kind: 'principle', id: 'SP1' } })
    expect(ownerTarget('cl:0019-1@v2')).toEqual({ kind: 'subject', selection: { kind: 'conclusion', id: '0019-1' } })
    expect(ownerTarget('u:module:infra')).toBeNull()
    expect(ownerTarget(undefined)).toBeNull()
  })
  it('锚点件、孤儿原则件的跳转目标来自 owner；有所属模块的仍到模块', () => {
    const drift = reworkList({ index, issues: [], anchors: anchorCheckInput(payload())! }).items.find(i => i.id.startsWith('anchor.drift'))!
    expect(todoTargetOf(index, drift, null)).toEqual({ kind: 'subject', selection: { kind: 'conclusion', id: '0019-1' } })
    const orphan = principleItems(index).find(i => i.id.startsWith('principle.orphan:'))
    if (orphan) expect(todoTargetOf(index, orphan, null)).toEqual({ kind: 'subject', selection: { kind: 'principle', id: orphan.owner!.slice(3) } })
    expect(todoTargetOf(index, { ...drift, owner: 'cl:0019-1' }, 'infra')).toEqual({ kind: 'module', id: 'infra' })
  })
})
