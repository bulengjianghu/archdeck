/**
 * 依据（EV-1–EV-4、EV-7）：锚点语法、四种依据的次序、结论与等价命令。
 */
import { describe, expect, it } from 'vitest'
import { assignFiles, evidenceOf, governanceReport, loadModel, parseEvidenceAnchor, type EvidenceAnchor, type EvidenceCore, type FileDep } from '../../src/model'
import { EVIDENCE_ITEM_ORDER, isEvidenceDoc } from '../../src/model/contracts/agentInterface'

const MODULES = `modules:
  - { id: app, name: 应用, responsibility: 应用, codeRefs: [src/app/**] }
  - { id: lib, name: 库, responsibility: 库, codeRefs: [src/lib/**] }
  - { id: db, name: 存储, responsibility: 存储, codeRefs: [src/db/**] }
relations:
  - { id: r.use, from: app, to: lib, type: queries }
  - { id: r.ghost, from: app, to: db, type: commands }
`
const FILES = ['src/app/a.ts', 'src/lib/l.ts', 'src/db/d.ts']
const dep = (from: string, to: string, line: number): FileDep => ({ from, to, via: to, kind: 'value', line, uses: true, invokes: true })

function core(withFacts = true): EvidenceCore {
  const files = [
    { path: 'system.yaml', text: 'system: { id: sys, name: Sys }' },
    { path: 'modules/m.yaml', text: MODULES },
    { path: 'rules.yaml', text: 'rules:\n  order:\n    - [app, lib]\n' },
  ]
  const { index } = loadModel(files)
  const own = assignFiles(index, FILES, [])
  const report = governanceReport(index, own, { files: FILES, packages: {} }, { deps: [dep('src/app/a.ts', 'src/lib/l.ts', 7), dep('src/lib/l.ts', 'src/db/d.ts', 3)], external: {}, parsed: 3 }, null)
  return withFacts
    ? { project: 'sys', modelPrefix: 'model/sys', index, files, report, issues: [{ severity: 'warning', code: 'fact.unconfirmed', message: '关系 r.ghost 没有代码依据' }], commit: 'abc1234' }
    : { project: 'sys', modelPrefix: 'model/sys', index, files, report: null, factsNote: '代码事实不可得：测试', issues: [] }
}
const A = (s: string) => parseEvidenceAnchor(s) as EvidenceAnchor

describe('EV-1 锚点语法', () => {
  it('种类、键、上下文（缺省 current；提交号；design:）', () => {
    expect(parseEvidenceAnchor('m:app')).toMatchObject({ kind: 'm', key: 'app', context: { kind: 'current' } })
    expect(parseEvidenceAnchor('d:app->lib@94db1ac7')).toMatchObject({ kind: 'd', key: 'app->lib', context: { kind: 'commit', commit: '94db1ac7' } })
    expect(parseEvidenceAnchor('x:missing-relation:rel.a@design:split')).toMatchObject({ kind: 'x', context: { kind: 'design', design: 'split' } })
    expect(parseEvidenceAnchor('f:src/a.ts:12')).toMatchObject({ kind: 'f', key: 'src/a.ts:12' })
  })
  it('解析不了给原因：不认识的种类、缺键、x 不带 design、d / b 缺箭头、坏上下文', () => {
    for (const bad of ['q:app', 'm:', 'app', 'x:missing-relation:r', 'd:app', 'b:app->lib', 'm:app@what'])
      expect(parseEvidenceAnchor(bad)).toHaveProperty('error')
  })
})

describe('EV-2、EV-3 依据', () => {
  it('关系：描述原文（路径:行）→ 代码事实（承载）→ 检查；次序固定；等价命令与复制引用自带锚点', () => {
    const doc = evidenceOf(core(), A('r:r.use'))
    expect(isEvidenceDoc(doc)).toBe(true)
    expect(doc.items[0]).toMatchObject({ kind: 'model', path: 'model/sys/modules/m.yaml', line: 6 })
    expect(doc.items.find(i => i.kind === 'fact')).toMatchObject({ file: 'src/app/a.ts', line: 7, carriedBy: 'r:r.use', missing: false })
    expect(doc.command).toBe("npm run arch -- evidence 'r:r.use' --project sys --json")
    expect(doc.copyRef).toBe("架构台 sys · 应用 → 库（r:r.use）· arch evidence 'r:r.use'")
    expect(doc.context).toEqual({ kind: 'current', commit: 'abc1234' })
  })
  it('没有代码依据的关系：缺的那条 missing，待办带 t:fact.unconfirmed；检查原样', () => {
    const doc = evidenceOf(core(), A('r:r.ghost'))
    expect(doc.items.filter(i => i.kind === 'fact')).toEqual([expect.objectContaining({ missing: true, file: null, carriedBy: 'r:r.ghost' })])
    expect(doc.items.at(-1)).toMatchObject({ kind: 'check', code: 'fact.unconfirmed' })
    expect(doc.todo).toEqual(['t:fact.unconfirmed:r.ghost'])
    expect(doc.conclusion).toMatch(/缺代码依据 1/)
  })
  it('依赖与本层模块对：没写进描述的代码依赖进 fact，待办 t:undescribed', () => {
    const doc = evidenceOf(core(), A('d:lib->db'))
    expect(doc.subject).toMatchObject({ kind: 'dependency', from: { id: 'lib', name: '库' }, to: { id: 'db', name: '存储' } })
    expect(doc.items).toEqual([expect.objectContaining({ kind: 'fact', file: 'src/lib/l.ts', line: 3 })])
    expect(doc.todo).toEqual(['t:undescribed:lib->db'])
    expect(evidenceOf(core(), A('b:app=>lib')).subject.kind).toBe('pair')
  })
  it('EV-4：解析得了但没有证据：items 空、结论写原因', () => {
    const doc = evidenceOf(core(false), A('d:db->app'))
    expect(doc.items).toEqual([])
    expect(doc.conclusion).toBe('没有找到依据：代码事实不可得：测试')
  })
  it('次序总是 model → fact → rule → check', () => {
    for (const a of ['m:app', 'r:r.use', 'r:r.ghost', 'd:app->lib', 'u:order', 'f:src/app/a.ts']) {
      const order = evidenceOf(core(), A(a)).items.map(i => EVIDENCE_ITEM_ORDER.indexOf(i.kind))
      expect(order).toEqual([...order].sort((x, y) => x - y))
    }
  })
})

describe('EV-14 结论按差异分类（第二十八轮波 3，议）', () => {
  it('缺代码依据、没写进描述分开计条，再写依据的构成', () => {
    expect(evidenceOf(core(), A('b:app=>db')).conclusion).toMatch(/^本处差异 1 条：缺代码依据 1 · 依据：/)
    expect(evidenceOf(core(), A('d:lib->db')).conclusion).toMatch(/^本处差异 1 条：没写进描述 1 · 依据：代码事实 1 条$/)
    expect(evidenceOf(core(), A('r:r.use')).conclusion).toMatch(/^依据：描述 1 处；代码事实 1 条/)
  })
  it('CV-7（批 4）：处的键里框外一端写成 boundary:<模块> 时按模块认，结论与手写的模块对相同', () => {
    expect(evidenceOf(core(), A('b:app=>boundary:db')).conclusion).toBe(evidenceOf(core(), A('b:app=>db')).conclusion)
  })
  it('t: 认核对里的待办键（返工项 id）：未证实的关系、未解释的依赖', () => {
    const u = evidenceOf(core(), A('t:unconfirmed:r.ghost'))
    expect(u.subject).toEqual({ kind: 'todo', key: 'unconfirmed:r.ghost' })
    expect(u.items.some(i => i.kind === 'fact' && i.missing)).toBe(true)
    expect(u.conclusion).toMatch(/缺代码依据 1/)
    expect(u.todo).toContain('t:unconfirmed:r.ghost')
    const d = evidenceOf(core(), A('t:undescribed:lib->db'))
    expect(d.items).toEqual([expect.objectContaining({ kind: 'fact', file: 'src/lib/l.ts', line: 3 })])
    expect(d.conclusion).toMatch(/没写进描述 1/)
  })
})
