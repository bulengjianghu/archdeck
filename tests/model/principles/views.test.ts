/**
 * 第二十九轮 AP-70 `conclusion <ID> --version N` 的状态（R-01；CL-5、M4）：这一版的状态，不是整条的。
 */
import { describe, expect, it } from 'vitest'
import { conclusionView, emptyNotes, loadModel, principlesIndex, withTargets, type ModelIndex } from '../../../src/model'
import { addDecision } from '../../../src/model/design/notes'
import { withPrinciples } from './fixture'

const base = () => loadModel(withPrinciples()).index
const statusOf = (index: Pick<ModelIndex, 'modules' | 'principles'>, id: string, version?: number) =>
  conclusionView(index, [], id, version !== undefined ? { version } : {})?.status

describe('R-01 conclusion --version 的状态', () => {
  it('现行版 current、旧版 old-version；整条已取代时每一版都是 superseded', () => {
    const i = base()
    expect(statusOf(i, '0019-1', 2)).toBe('current')
    expect(statusOf(i, '0019-1', 1)).toBe('old-version')
    expect(statusOf(i, '0094-1', 1)).toBe('superseded')
    expect(statusOf(i, 'say-d2', 1)).toBe('target')
    expect(statusOf(i, '0019-1', 9)).toBeUndefined()
  })
  it('已认可未归档设计叠出的目标版是 target，现行版仍 current，整条仍 current', () => {
    const i = base()
    const r = addDecision(emptyNotes(), { question: 'q', choice: 'c', basis: { revises: '0019-1', conclusion: { name: '界面只看问说认可', text: '新文字', theme: 'ownership' } } }, 'ai', '2026-12-03T00:00:00Z')
    if (!r.ok) throw new Error(r.reason)
    const t = withTargets(i.model.principles!, [{ design: 'x', notes: r.notes, at: '2026-12-03' }]).principles
    const ti = { ...i, principles: principlesIndex(i.model, t) }
    expect(statusOf(ti, '0019-1', 3)).toBe('target')
    expect(statusOf(ti, '0019-1', 2)).toBe('current')
    expect(statusOf(ti, '0019-1')).toBe('current')
  })
})
