/**
 * 决定记录（DR-2、DR-3、DR-6）与设计版本号（WR-2）的纯函数。
 */
import { describe, expect, it } from 'vitest'
import { decisionId, designDecisions, designVersion, lastAccept, parseDecisionLines, validSaid } from '../../src/model'

const rec = (o: object) => JSON.stringify({ id: 'D-x', at: '2026-12-01T00:00:00Z', actor: { kind: 'agent', via: 'cli' }, result: { outcome: 'applied', summary: 's' }, ...o })

describe('DR-2 编号', () => {
  it('D-<UTC 秒>-<6 位十六进制>', () => {
    expect(decisionId(new Date('2026-12-01T10:00:00.123Z'), () => 0.25)).toBe('D-20261201T100000Z-444444')
    expect(decisionId(new Date())).toMatch(/^D-\d{8}T\d{6}Z-[0-9a-f]{6}$/)
  })
})

describe('DR-3 读法宽进', () => {
  it('坏行只丢自己并点名；不认识的 action 照样保留', () => {
    const text = [rec({ action: 'design.new', design: 'a' }), 'not json', '{"id":"D-y"}', rec({ action: 'future.thing' }), ''].join('\n')
    const r = parseDecisionLines(text)
    expect(r.records.map(x => x.action)).toEqual(['design.new', 'future.thing'])
    expect(r.warnings).toEqual(['决定记录第 2 行不是 JSON，已跳过', '决定记录第 3 行缺少 id、at、actor、action 或 result，已跳过'])
  })
})

describe('WR-2 设计版本号', () => {
  it('取这个设计的 result.version 最大值；新的在前；最后一条认可之后没有回到起草', () => {
    const lines = [
      rec({ id: 'D-1', action: 'design.new', design: 'a', result: { outcome: 'applied', summary: '', version: 1 } }),
      rec({ id: 'D-2', action: 'sketch.write', design: 'a', result: { outcome: 'rejected', summary: '' } }),
      rec({ id: 'D-3', action: 'design.accept', design: 'a', result: { outcome: 'applied', summary: '', version: 2 } }),
      rec({ id: 'D-4', action: 'design.new', design: 'b', result: { outcome: 'applied', summary: '', version: 1 } }),
    ].join('\n')
    const { records } = parseDecisionLines(lines)
    expect(designVersion(records, 'a')).toBe(2)
    expect(designVersion(records, 'c')).toBe(0)
    expect(designDecisions(records, 'a').map(x => x.id)).toEqual(['D-3', 'D-2', 'D-1'])
    expect(lastAccept(records, 'a')?.id).toBe('D-3')
    const withdrawn = parseDecisionLines(`${lines}\n${rec({ id: 'D-5', action: 'design.withdraw', design: 'a' })}`).records
    expect(lastAccept(withdrawn, 'a')).toBeNull()
  })
})

describe('DR-6 原话合法', () => {
  it('去首尾空白后 2–2000 字；不与命令参数原样相同（原话自己那一次不算）', () => {
    expect(validSaid(undefined).ok).toBe(false)
    expect(validSaid('  ').ok).toBe(false)
    expect(validSaid(' 好 ').ok).toBe(false)
    expect(validSaid('好的').ok).toBe(true)
    expect(validSaid('啊'.repeat(2001)).ok).toBe(false)
    expect(validSaid('split-pull', ['design', 'withdraw', '--design', 'split-pull', '--said', 'split-pull']).ok).toBe(false)
    expect(validSaid('回到起草吧', ['design', 'withdraw', '--said', '回到起草吧']).ok).toBe(true)
  })
})
