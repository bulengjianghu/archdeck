/**
 * 第二十九轮 C5（ADR-0101；AN-1–AN-9、EV-22）：切段、指纹、定位、双向核对。
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadModel } from '../../../src/model'
import { anchorFindings, anchorFingerprint, anchorIssues, checkAnchors, locateParagraph, paragraphsOf, parseSdAnchor, sdAnchor, suggestAnchor } from '../../../src/model/principles/anchors'
import { sha1Hex } from '../../../src/model/principles/sha1'
import { GOALS, PRINCIPLES } from './fixture'
import { sampleFiles } from '../../fixtures/sample'

const ADR = `# ADR-0019 人拥有的写入

## 决策

页面只追加人拥有的文件，
不改别的。

- 列表一
- 列表二

\`\`\`ts
const a = 1

const b = 2
\`\`\`

## 后果

后果一段。
`
const DOMAIN = `# 领域

## 规则

| 编号 | 规则 |
|---|---|
| PO-2 | 界面只看、问、说、认可 |
| PO-3 | 另一条 |
`

describe('sha1（AN-2 的指纹函数，页面与命令行同一份）', () => {
  it('与 node:crypto 一致（含中文与长文本跨块）', () => {
    for (const s of ['', 'abc', '页面只追加人拥有的文件', 'x'.repeat(1000), 'a'.repeat(55), 'b'.repeat(56), 'c'.repeat(64)])
      expect(sha1Hex(s)).toBe(createHash('sha1').update(s, 'utf8').digest('hex'))
  })
})

describe('AN-1 切段 / AN-2 指纹', () => {
  it('空行分隔；列表与代码块各一段；标题不算段，段号从 1 数', () => {
    const p = paragraphsOf(ADR)
    const dec = p.filter(x => x.heading.join('/') === 'ADR-0019 人拥有的写入/决策')
    expect(dec.map(x => x.para)).toEqual([1, 2, 3])
    expect(dec[0].text).toBe('页面只追加人拥有的文件，\n不改别的。')
    expect(dec[2].text.startsWith('```ts')).toBe(true)
    expect(dec[2].text).toContain('const b = 2')
    expect(p.find(x => x.heading.at(-1) === '后果')!.para).toBe(1)
  })
  it('表格每行一段，首格为行键；分隔行不算', () => {
    const rows = paragraphsOf(DOMAIN)
    expect(rows.map(r => r.rule)).toEqual(['编号', 'PO-2', 'PO-3'])
  })
  it('指纹忽略空白、换行与强调符号，前 12 位', () => {
    expect(anchorFingerprint('  页面 **只**追加\n  人拥有的 `文件`  ')).toBe(anchorFingerprint('页面 只追加 人拥有的 文件'))
    expect(anchorFingerprint('x')).toHaveLength(12)
  })
  it('EV-22 锚点写法可往返', () => {
    expect(sdAnchor({ doc: 'docs/a.md', heading: ['决策'], para: 2 })).toBe('sd:docs/a.md#决策~2')
    expect(parseSdAnchor('sd:docs/a.md#A › 决策~2')).toEqual({ doc: 'docs/a.md', heading: ['A', '决策'], para: 2 })
    expect(parseSdAnchor('docs/02-domain.md#rule:PO-2')).toEqual({ doc: 'docs/02-domain.md', rule: 'PO-2' })
  })
})

const fpOf = (md: string, h: string, para = 1) => paragraphsOf(md).find(p => p.heading.at(-1) === h && p.para === para)!.fp
const C_TEXT = '界面只看、问、说、认可'

function model(anchors: { adr?: object; live?: object }, extra: Record<string, string> = {}) {
  const src = [anchors.adr, anchors.live].filter(Boolean)
  const conclusions = `conclusions:
  - id: 0019-1
    name: 界面只看问说认可
    theme: ownership
    source: ${JSON.stringify(src)}
    versions:
      - { v: 1, text: '${C_TEXT}', basedOn: [SP2], state: current, at: '2026-12-01' }
`
  return loadModel(sampleFiles({ 'principles/goals.yaml': GOALS, 'principles/principles.yaml': PRINCIPLES, 'principles/conclusions/o.yaml': conclusions, ...extra })).index
}
const docs = (adr = ADR, live = DOMAIN) => new Map<string, string | null>([['docs/adr/0019.md', adr], ['docs/02-domain.md', live]])

describe('AN-3 – AN-5 定位与双向核对', () => {
  const adrAnchor = { doc: 'docs/adr/0019.md', heading: ['决策'], para: 1, fp: fpOf(ADR, '决策'), conclusionFp: 'aaaaaaaaaaaa' }
  const liveAnchor = { doc: 'docs/02-domain.md', rule: 'PO-2', fp: paragraphsOf(DOMAIN)[1].fp, conclusionFp: anchorFingerprint(C_TEXT) }

  it('都对得上 → ok；只读来源的 conclusionFp 过时不报 doc-behind', () => {
    const c = checkAnchors(model({ adr: adrAnchor, live: liveAnchor }), docs())
    expect(c.summary).toEqual({ ok: 2, drift: 0, docBehind: 0, missing: 0 })
    expect(c.anchors[0]).toMatchObject({ owner: 'cl:0019-1', k: 0, anchor: 'sd:docs/adr/0019.md#决策~1', readonly: true, todo: null, moved: null })
  })
  it('段落改了 → drift，待办键 anchor.drift:cl:<id>:<k>', () => {
    const changed = ADR.replace('不改别的。', '也不改别的。')
    const idx = model({ adr: adrAnchor })
    const c = checkAnchors(idx, docs(changed))
    expect(c.anchors[0]).toMatchObject({ status: 'drift', todo: 't:anchor.drift:cl:0019-1:0' })
    expect(c.anchors[0].fp.now).not.toBe(c.anchors[0].fp.stored)
    const f = anchorFindings(idx, c)
    expect(f[0]).toMatchObject({ kind: 'anchor.drift', key: 'anchor.drift:cl:0019-1:0', conclusion: '0019-1', principles: ['SP2'] })
  })
  it('段落挪了位置（指纹不变）→ ok，给出新位置', () => {
    const moved = ADR.replace('## 决策\n\n', '## 决策\n\n新加的第一段。\n\n')
    const c = checkAnchors(model({ adr: adrAnchor }), docs(moved))
    expect(c.anchors[0]).toMatchObject({ status: 'ok', moved: { para: 2 } })
  })
  it('找不到 → missing，lint 错误 anchor.missing', () => {
    const gone = ADR.replace(/## 决策[\s\S]*?## 后果/, '## 后果')
    const idx = model({ adr: adrAnchor })
    const c = checkAnchors(idx, docs(gone))
    expect(c.anchors[0].status).toBe('missing')
    expect(anchorIssues(idx, c).map(i => [i.severity, i.code])).toEqual([['error', 'anchor.missing']])
  })
  it('活文档：结论修订了而段落没跟 → doc-behind', () => {
    const c = checkAnchors(model({ live: { ...liveAnchor, conclusionFp: 'bbbbbbbbbbbb' } }), docs())
    expect(c.anchors[0]).toMatchObject({ status: 'doc-behind', todo: 't:anchor.doc-behind:cl:0019-1:0', readonly: false })
  })
  it('AN-6 登记为已由结构取代的文档按只读来源：不报 doc-behind', () => {
    const replaced = { 'principles/sources.yaml': "sources:\n  docs:\n    - { doc: docs/02-domain.md, fate: replaced, replacedBy: ['0019-1'] }\n" }
    const c = checkAnchors(model({ live: { ...liveAnchor, conclusionFp: 'bbbbbbbbbbbb' } }, replaced), docs())
    expect(c.anchors[0]).toMatchObject({ status: 'ok', readonly: true, todo: null })
  })
  it('AN-9 读不到的文档 → source.missing，不判这些锚点', () => {
    const idx = model({ adr: adrAnchor })
    const c = checkAnchors(idx, new Map([['docs/adr/0019.md', null]]))
    expect(c.anchors).toEqual([])
    expect(anchorIssues(idx, c).map(i => i.code)).toEqual(['source.missing'])
  })
  it('anchor locate：段落 → 抽出的结论；suggestAnchor 给指纹', () => {
    const idx = model({ adr: adrAnchor })
    const r = locateParagraph(idx, paragraphsOf(ADR), { doc: 'docs/adr/0019.md', heading: ['决策'], para: 1 })
    expect(r.conclusions).toEqual([{ id: '0019-1', version: 1, status: 'current' }])
    const s = suggestAnchor(paragraphsOf(DOMAIN), { doc: 'docs/02-domain.md', rule: 'PO-2' }, C_TEXT)
    expect(s).toEqual(liveAnchor)
  })
})
