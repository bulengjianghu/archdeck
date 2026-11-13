/**
 * 薄协议的逐行读法（第二十三轮 R1，DA-12、DL-52、DL-53，ADR-0065）：坏块只丢自己、整行不是协议只丢这一行、
 * 机制图后跟原样 SVG 段（原样的行与 claude 适配器翻成的文本片段都认）、转义写错的机制图兜底修一次（用走查 C11 的真实坏行回归）。
 */
import { describe, expect, it } from 'vitest'
import { createProtocolReader, INVALID_RAW_LIMIT, invalidBlock, repairDiagramLine, type AgentBlock, type AgentEvent } from '../../src/model'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 120"><rect x="1" y="1" width="9" height="9"/></svg>'
const read = (lines: string[]): AgentEvent[] => {
  const r = createProtocolReader()
  return [...lines.flatMap(l => r.feed(l)), ...r.end()]
}
const blocks = (evs: AgentEvent[]): AgentBlock[] => evs.flatMap(e => (e.type === 'block' ? [e.block] : []))
const line = (o: unknown) => JSON.stringify(o)

/** 走查 C11：SVG 写进 JSON，转义写到一半忘了（`y1=\"80\"` 之后接着 `y1="80"`），整行不是 JSON */
const C11 =
  '{"type":"block","block":{"kind":"diagram","caption":"dispatch 与操作只占「写」这一面","svg":"<svg xmlns=\\"http://www.w3.org/2000/svg\\" viewBox=\\"0 0 560 230\\"><text x=\\"50\\" y=\\"174\\" fill=\\"currentColor\\">派生</text><line x1=\\"90\\" y1="80" x2="550" y2="80" stroke="#d0d7de" stroke-dasharray="4 3"/></svg>"}}'

describe('DA-12 坏块只丢自己', () => {
  it('形状不合法的块换成 invalid（自称的种类、原因、原文），前后合法的块照常', () => {
    const evs = read([
      line({ type: 'block', block: { kind: 'answer', parts: [{ text: '甲' }] } }),
      line({ type: 'block', block: { kind: 'digest', groups: { weird: [] } } }),
      line({ type: 'text', text: '乙' }),
      line({ type: 'done' }),
    ])
    expect(evs.map(e => e.type)).toEqual(['block', 'block', 'text', 'done'])
    const [a, bad] = blocks(evs)
    expect(a).toEqual({ kind: 'answer', parts: [{ text: '甲' }] })
    expect(bad).toMatchObject({ kind: 'invalid', of: 'digest', error: expect.stringContaining('weird'), raw: expect.stringContaining('"digest"') })
  })

  it('整行不是协议（不是 JSON、事件类型不认识、不是对象）只丢这一行，记一块不带种类的 invalid', () => {
    const bs = blocks(read(['随口一句', line({ type: 'tool', x: 1 }), '[1,2]', '', line({ type: 'done' })]))
    expect(bs).toHaveLength(3)
    expect(bs.every(b => b.kind === 'invalid' && b.of === undefined)).toBe(true)
    expect(bs[0]).toMatchObject({ error: expect.stringContaining('不是 JSON'), raw: '随口一句' })
    expect(bs[1]).toMatchObject({ error: expect.stringContaining('tool') })
  })

  it('合并后（B 线 DL-63）：交给人块同样走块级隔离——一条都没有 text 时只这一块记 invalid', () => {
    const bs = blocks(read([line({ type: 'block', block: { kind: 'handoff', items: [{ file: 'a' }] } }), line({ type: 'block', block: { kind: 'answer', parts: [{ text: 'x' }] } })]))
    expect(bs.map(b => (b.kind === 'invalid' ? `invalid:${b.of}` : b.kind))).toEqual(['invalid:handoff', 'answer'])
  })

  it('AI 自己写 invalid 块不收（不认识的结构化块）；原文过长截断', () => {
    expect(blocks(read([line({ type: 'block', block: { kind: 'invalid', error: 'x', raw: 'y' } })]))[0]).toMatchObject({
      kind: 'invalid',
      of: 'invalid',
      error: expect.stringContaining('不认识'),
    })
    expect(invalidBlock('e', 'x'.repeat(INVALID_RAW_LIMIT + 10)).raw).toHaveLength(INVALID_RAW_LIMIT + '…（截断）'.length)
  })
})

describe('DL-53 机制图的 SVG 不靠手工转义', () => {
  it('不带 svg 的机制图块后跟原样 SVG 段（可跨多行）：段就是它的 svg，段里的行不当文本片段', () => {
    const evs = read([
      line({ type: 'block', block: { kind: 'diagram', caption: '原样段' } }),
      '```svg',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 120">',
      '  <rect x="1" y="1" width="9" height="9"/>',
      '</svg>',
      line({ type: 'done' }),
    ])
    expect(evs.map(e => e.type)).toEqual(['block', 'done'])
    expect(blocks(evs)[0]).toEqual({
      kind: 'diagram',
      caption: '原样段',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 120">\n  <rect x="1" y="1" width="9" height="9"/>\n</svg>',
    })
  })

  it('真实 claude 的适配器把段翻成文本片段（带换行）也认', () => {
    const evs = read([
      line({ type: 'block', block: { kind: 'diagram', caption: 'c' } }),
      line({ type: 'text', text: '<svg viewBox="0 0 400 120">\n' }),
      line({ type: 'text', text: '</svg>\n' }),
      line({ type: 'text', text: '说完了\n' }),
    ])
    expect(blocks(evs)[0]).toEqual({ kind: 'diagram', caption: 'c', svg: '<svg viewBox="0 0 400 120">\n</svg>' })
    expect(evs.at(-1)).toEqual({ type: 'text', text: '说完了\n' })
  })

  it('段没开始就来了别的、或到结束都没有 </svg>：这块图记 invalid，后面的行照常读', () => {
    const a = read([line({ type: 'block', block: { kind: 'diagram', caption: 'c' } }), line({ type: 'block', block: { kind: 'answer', parts: [{ text: 'x' }] } })])
    expect(blocks(a).map(b => b.kind)).toEqual(['invalid', 'answer'])
    expect(blocks(a)[0]).toMatchObject({ of: 'diagram', error: expect.stringContaining('没有跟 SVG 段') })
    const b = read([line({ type: 'block', block: { kind: 'diagram', caption: 'c' } }), '<svg viewBox="0 0 1 1">'])
    expect(blocks(b)[0]).toMatchObject({ kind: 'invalid', of: 'diagram', error: expect.stringContaining('没写完') })
  })

  it('写进 JSON 的 svg 照样收；转义写错的（走查 C11 的原行）兜底修好，说明按 JSON 读', () => {
    expect(blocks(read([line({ type: 'block', block: { kind: 'diagram', caption: 'c', svg: SVG } })]))[0]).toEqual({ kind: 'diagram', caption: 'c', svg: SVG })
    const fixed = blocks(read([C11]))[0]
    expect(fixed).toMatchObject({ kind: 'diagram', caption: 'dispatch 与操作只占「写」这一面' })
    expect(fixed.kind === 'diagram' && fixed.svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 560 230">.*y1="80" x2="550".*<\/svg>$/)
    expect(fixed.kind === 'diagram' && fixed.svg).not.toContain('\\"')
  })

  it('兜底只认机制图：别的坏行、没有 <svg> 或没有说明的不修', () => {
    expect(repairDiagramLine('{"kind":"answer","svg":"<svg></svg>"')).toBeNull()
    expect(repairDiagramLine('{"kind":"diagram","caption":"c"')).toBeNull()
    expect(repairDiagramLine('{"kind":"diagram","svg":"<svg></svg>"')).toBeNull()
  })
})
