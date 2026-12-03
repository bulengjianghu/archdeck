/**
 * 说一说的回应结构（ADR-0100；AP-74、SY-3、SY-6、SY-32、SY-36、SY-37；规格 §15.2）：读法、计数、缺口、认可带的 say、上下文包。
 */
import { describe, expect, it } from 'vitest'
import { approveSay, parseBlock, parseSayResponse, sayGaps, sayOpenCount, sayOpenText, buildContextPack, loadModel, type SayResponse } from '../../src/model'
import { readProject } from '../../vite/readModelDir'
import path from 'node:path'
import fs from 'node:fs'

const RAW = {
  kind: 'say',
  round: 2,
  coverage: { ok: false, missing: [{ change: 'changed:module:access.write', note: '还差：页面写入' }, { note: '' }] },
  consistency: { ok: true, conflicts: [] },
  elevation: { ok: true, suggest: [] },
  focus: ['一', '二', '三'],
  undecided: [{ change: 'changed:module:access.write', note: '没有对应决定' }, { note: '缺 change' }],
  done: true,
}

describe('AP-74 / SY-36 说一说块的读法', () => {
  it('坏条目只丢自己；focus 至多 2 点（SY-3）；有还差条目的不算满足，done 由三项推（AI 写的 done 只作参考）', () => {
    const r = parseSayResponse(RAW)
    expect(r.ok).toBe(true)
    const v = (r as { value: SayResponse }).value
    expect(v.coverage).toEqual({ ok: false, missing: [{ change: 'changed:module:access.write', note: '还差：页面写入' }] })
    expect(v.focus).toEqual(['一', '二'])
    expect(v.undecided).toEqual([{ change: 'changed:module:access.write', note: '没有对应决定' }])
    expect(v.done).toBe(false)
  })
  it('写了 ok: true 却带还差条目——以条目为准；三项都缺整块不收；缺一项按没满足', () => {
    const v = (parseSayResponse({ coverage: { ok: true, missing: [{ note: 'x' }] }, consistency: { ok: true }, elevation: { ok: true } }) as { value: SayResponse }).value
    expect(v.coverage.ok).toBe(false)
    expect(parseSayResponse({ focus: [] }).ok).toBe(false)
    const w = (parseSayResponse({ coverage: { ok: true }, consistency: { ok: true } }) as { value: SayResponse }).value
    expect(w.elevation.ok).toBe(false)
    expect(w.done).toBe(false)
  })
  it('R-10：没有还差条目时只认 ok === true；ok 缺了或取值不合法都按没满足，不放行认可', () => {
    const v = (parseSayResponse({ coverage: { missing: [] }, consistency: { conflicts: [] }, elevation: { ok: 'yes', suggest: [] } }) as { value: SayResponse }).value
    expect([v.coverage.ok, v.consistency.ok, v.elevation.ok, v.done]).toEqual([false, false, false, false])
    const ok = (parseSayResponse({ coverage: { ok: true }, consistency: { ok: true }, elevation: { ok: true } }) as { value: SayResponse }).value
    expect(ok.done).toBe(true)
  })
  it('协议里 say 块经 parseBlock 读成 { kind: say, response }', () => {
    const b = parseBlock(RAW)
    expect(b.ok && b.value.kind === 'say' && b.value.response.round).toBe(2)
  })
})

describe('SY-37 / SY-32 计数与缺口', () => {
  const v = (parseSayResponse({ ...RAW, consistency: { ok: false, conflicts: [{ conclusion: '0075-1', note: '对不上' }] }, elevation: { ok: false } }) as { value: SayResponse })
    .value
  it('还差 N 项：条目数，没写条目的没满足项按 1 计', () => {
    expect(sayOpenCount(v)).toBe(3)
  })
  it('验收 #15：「还差」按条数说并写明落在哪几项；都满足时为空', () => {
    expect(sayOpenText(v)).toBe('还差 3 条：覆盖 1 条、一致 1 条、升维 1 条')
    const two = { ...v, coverage: { ok: true, missing: [] }, consistency: { ok: true, conflicts: [] }, elevation: { ok: false, suggest: [{ to: 'a', note: '一' }, { to: 'b', note: '二' }] } }
    expect(sayOpenText(two)).toBe('还差 2 条：升维 2 条')
    expect(sayOpenText({ ...two, elevation: { ok: true, suggest: [] } })).toBe('')
  })
  it('理解缺口计数、设计未定不计数；同一改动只记成设计未定', () => {
    const g = sayGaps(v)
    expect(g.filter(x => x.kind === 'understanding').map(x => x.dimension)).toEqual(['consistency', 'elevation'])
    expect(g.filter(x => x.kind === 'undecided')).toEqual([{ kind: 'undecided', note: '没有对应决定', change: 'changed:module:access.write' }])
  })
  it('DR-25：认可带的 say 只公开理解缺口的 note；待定项去重', () => {
    expect(approveSay(' 最后一轮 ', 3, sayGaps(v), ['a', 'a'])).toEqual({
      final: '最后一轮',
      rounds: 3,
      gaps: [
        { kind: 'understanding', note: '对不上' },
        { kind: 'understanding', note: '升维还没满足' },
      ],
      pending: ['a'],
    })
  })
})

describe('AP-86 say 模式的上下文包（规格 §15.2）', () => {
  it('只带 say 段（材料、这一轮、上一轮回应）；不带设计记录、最近几轮与图解；输出约定是说一说块', () => {
    const root = path.resolve(__dirname, '../..')
    const payload = readProject(path.join(root, 'tests/fixtures/frozen', fs.readdirSync(path.join(root, 'tests/fixtures/frozen')).sort().at(-1)!), 'h5p-arch-desk', root)
    const { index } = loadModel(payload!.files)
    const pack = buildContextPack(index, {
      project: 'h5p-arch-desk',
      anchor: { kind: 'system' },
      mode: 'say',
      text: '我说说看',
      memory: { record: 'R', recent: [{ question: 'q', conclusion: 'c' }] },
      say: { purpose: 'approve', round: 2, design: 'd', context: { changes: [] }, previous: null },
    })
    expect(pack.memory).toBeNull()
    expect(pack.say).toEqual({ purpose: 'approve', round: 2, design: 'd', context: { changes: [] }, previous: null })
    expect(pack.output.join('\n')).toContain('"kind":"say"')
    expect(pack.output.join('\n')).not.toContain('"kind":"answer"')
  })
})
