/**
 * 第二十九轮 C3（M37、SY-11、SY-13、CL-9–CL-11）：决定的 basis、检查单新项、目标态。
 */
import { describe, expect, it } from 'vitest'
import { basisOf, emptyNotes, isRooted, loadModel, parseDesignNotes, principlesIndex, rootingItems, serializeNotes, withTargets, type DesignNotes } from '../../../src/model'
import { addDecision } from '../../../src/model/design/notes'
import { withPrinciples } from './fixture'

const p = () => loadModel(withPrinciples()).index.principles!
const notesWith = (...inputs: Record<string, unknown>[]): DesignNotes =>
  inputs.reduce<DesignNotes>((n, x) => {
    const r = addDecision(n, { question: 'q', choice: 'c', ...x }, 'ai', '2026-12-02T00:00:00Z')
    if (!r.ok) throw new Error(r.reason)
    return r.notes
  }, emptyNotes())

describe('M37 决定的 basis', () => {
  it('结论 ID 规整、空 basis 读成没有；读写往返', () => {
    expect(basisOf({ basedOn: ['SP1', '0019·1'], revises: '0019·1' })).toEqual({ ok: true, basis: { basedOn: ['SP1', '0019-1'], revises: '0019-1' } })
    expect(basisOf({})).toEqual({ ok: true, basis: null })
    const n = notesWith({ basis: { basedOn: ['SP1'] }, changes: ['added:module:x'] })
    expect(parseDesignNotes(serializeNotes(n)).notes.decisions[0]).toMatchObject({ basis: { basedOn: ['SP1'] }, changes: ['added:module:x'] })
  })
  it('SY-11 有根：基于 / 修订 / 取代任一，或立的结论连上目标', () => {
    expect(isRooted({})).toBe(false)
    expect(isRooted({ basis: { conclusion: { name: 'n', text: 't', theme: 'view' } } })).toBe(false)
    expect(isRooted({ basis: { conclusion: { name: 'n', text: 't', theme: 'view', for: ['GO1'] } } })).toBe(true)
    expect(isRooted({ basis: { supersedesConclusions: ['0094-1'] } })).toBe(true)
  })
  it('读时宽进：坏 basis 只丢 basis，决定照读', () => {
    const r = parseDesignNotes('notes:\n  decisions:\n    - { id: d1, question: q, choice: c, basis: 3 }\n')
    expect(r.notes.decisions[0].basis).toBeUndefined()
    expect(r.issues[0]).toContain('basis')
  })
})

describe('检查单新项（15 §3.3）', () => {
  const keys = ['added:module:a', 'changed:module:b']
  it('新设计：无根拦、改动无决定说明不单独拦；引旧版本 / 已取代拦（CL-9）', () => {
    const n = notesWith({}, { basis: { basedOn: ['0019-1@v1'] }, changes: ['added:module:a'] }, { basis: { basedOn: ['0094-1'] } })
    const items = rootingItems({ design: 'x', notes: n, principles: p(), createdAt: '2026-12-02', changeKeys: keys })
    expect(items.map(i => [i.key, i.blocks])).toEqual([
      ['decision.unrooted:d1', true],
      ['conclusion.ref-old:d2', true],
      ['conclusion.ref-superseded:d3', true],
      ['change.no-decision:changed:module:b', false],
    ])
    expect(items[0].anchor).toBe('ds:x')
  })
  it('CL-11 旧设计不查无根与改动说明；没启用原则目录一项都不出', () => {
    const n = notesWith({})
    expect(rootingItems({ design: 'x', notes: n, principles: p(), createdAt: '2026-12-01', changeKeys: keys })).toEqual([])
    expect(rootingItems({ design: 'x', notes: n, principles: p(), changeKeys: keys })).toEqual([])
    expect(rootingItems({ design: 'x', notes: n, changeKeys: keys, createdAt: '2026-12-02' })).toEqual([])
  })
})

describe('CL-10、CL-5 目标态', () => {
  it('已认可未归档的设计：修订出 target 版、上一版仍现行；新立的结论是 target', () => {
    const { index } = loadModel(withPrinciples())
    const n = notesWith(
      { basis: { basedOn: ['SP1'], revises: '0098-5', conclusion: { name: '写入只经写入层', text: '新说法', theme: 'ownership' } } },
      { basis: { basedOn: ['SP1'], conclusion: { name: '新的', text: '新的', theme: 'view', for: ['GO1'] } } },
    )
    const { principles, ops } = withTargets(index.model.principles!, [{ design: 'x', notes: n, at: '2026-12-02' }])
    expect(ops.map(o => [o.kind, o.conclusion])).toEqual([
      ['revise', '0098-5'],
      ['add', 'x-d2'],
    ])
    const pi = principlesIndex(index.model, principles)!
    expect(pi.statusOf('0098-5')).toBe('current')
    expect(pi.conclusions.get('0098-5')!.versions.map(v => v.state)).toEqual(['current', 'target'])
    expect(pi.statusOf('x-d2')).toBe('target')
  })
})
