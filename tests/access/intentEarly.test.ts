/**
 * X50（R2.1–R2.4）：归档时把人的意图（分层、角色、骨架名称）写进人拥有的意图文件并登记；同一处分层只留一处；
 * 提前生效：同一份计划、人点了才写，ledger 记 early、可撤回、幂等，归档时不重复写；DL-45：提前生效的意图相对代码的偏差降为提醒。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { intentAhead, loadModel } from '../../src/model'
import { readModelDir, sketchHash } from '../../vite/readModelDir'
import { readOwned, ownedHashes } from '../../vite/governanceStore'
import { activeEarly, applyEarly, archiveDesign, archivePreview, earlyPlan, revertEarly } from '../../vite/writeModel'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-early-'))
const modelRoot = path.join(root, 'model')
const P = path.join(modelRoot, 'p')
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}
const read = (rel: string) => fs.readFileSync(path.join(P, rel), 'utf8')
const GREEN = { ratchet: () => ({ errors: [] }) }

const SKELETON =
  'sketch:\n  id: skeleton\n  mount: root\n  lifetime: persistent\n  modules:\n    - { id: a, name: A, responsibility: x }\n    - { id: b, name: B, responsibility: y }\n'
const STRATA = '# 人拥有\nstrata:\n  b:\n    - { id: old, name: 旧, members: [b.y] }\n'
const ROLES = '# 人拥有\nroles:\n  a.p: core\n'
// 设计：a 下分两层（上 / 下）、a.q 是 core（由 a.p 改 ID 而来）、b 改名
const DESIGN_A =
  'sketch:\n  id: d\n  mount: a\n  modules:\n    - { id: a.q, name: Q, from: [a.p], role: core, stratum: top }\n    - { id: a.r, name: R, stratum: low }\n  strata:\n    a:\n      - { id: top, name: 上, order: 1, mayDependOn: [low] }\n      - { id: low, name: 下, order: 2 }\n'
const DESIGN_B = 'sketch:\n  id: d\n  mount: b\n  modules:\n    - { id: b.y, name: Y }\n'

function accept() {
  const dir = path.join(P, 'designs/d/sketches')
  const lines = fs
    .readdirSync(dir)
    .sort()
    .map(f => `      sketches/${f}: ${sketchHash(fs.readFileSync(path.join(dir, f), 'utf8'))}`)
  write('designs/d/design.yaml', `design:\n  name: D\n  status: accepted\n  approval:\n    at: '2026-11-17'\n    sketches:\n${lines.join('\n')}\n`)
}

beforeEach(() => {
  fs.rmSync(P, { recursive: true, force: true })
  write('system.yaml', 'system: { id: p, name: P }')
  write('intent/skeleton.yaml', SKELETON)
  write('intent/strata.yaml', STRATA)
  write('intent/roles.yaml', ROLES)
  // 代码已按设计改完（描述里有 a.q、a.r）
  write('modules/m.yaml', 'modules:\n  - { id: a.q, name: Q, parent: a }\n  - { id: a.r, name: R, parent: a }\n  - { id: b.y, name: Y, parent: b }\n')
  write('designs/d/sketches/a.yaml', DESIGN_A)
  write('designs/d/sketches/b.yaml', DESIGN_B)
  accept()
})

describe('X50 归档写人的意图', () => {
  it('预览列出每一处；三关按写完以后判（归档前意图本就对不上）；归档写进意图文件、登记指纹、保留注释', () => {
    const pv = archivePreview(modelRoot, 'p', 'd', root, GREEN)
    expect(pv.reason).toBeUndefined()
    expect(pv.intent?.map(x => x.file).sort()).toEqual(['intent/roles.yaml', 'intent/roles.yaml', 'intent/strata.yaml'])
    expect(pv.intent?.map(x => x.what).join()).toContain('a.p')
    const r = archiveDesign(modelRoot, 'p', 'd', root, GREEN)
    expect(r.intent?.sort()).toEqual(['intent/roles.yaml', 'intent/strata.yaml'])
    expect(parse(read('intent/roles.yaml')).roles).toEqual({ 'a.q': 'core' })
    expect(read('intent/strata.yaml')).toContain('# 人拥有')
    const s = parse(read('intent/strata.yaml')).strata
    expect(s.a).toEqual([
      { id: 'top', name: '上', order: 1, mayDependOn: ['low'], members: ['a.q'] },
      { id: 'low', name: '下', order: 2, members: ['a.r'] },
    ])
    expect(s.b).toBeDefined()
    // D2：写后登记指纹——不需要再 arch own
    const owned = readOwned(path.join(P, 'governance'))!.files
    const now = ownedHashes(P)
    for (const f of ['intent/roles.yaml', 'intent/strata.yaml']) expect(owned[f]).toBe(now[f])
    const idx = loadModel(readModelDir(P, root).files).index
    expect(idx.modules.get('a.q')!.role).toBe('core')
  })

  it('同一处分层只留一处：supersedes 的根草图把分层晋升进骨架时，strata.yaml 里同一父模块的一节去掉', () => {
    fs.rmSync(path.join(P, 'designs/d/sketches/a.yaml'))
    fs.rmSync(path.join(P, 'designs/d/sketches/b.yaml'))
    write(
      'designs/d/sketches/root.yaml',
      'sketch:\n  id: d\n  mount: root\n  supersedes: skeleton\n  modules:\n    - { id: a, name: A }\n    - id: b\n      name: B\n      children:\n        - { id: b.y, name: Y, stratum: neo }\n  strata:\n    b:\n      - { id: neo, name: 新 }\n',
    )
    write('modules/m.yaml', 'modules:\n  - { id: b.y, name: Y, parent: b }\n')
    accept()
    const pv = archivePreview(modelRoot, 'p', 'd', root, GREEN)
    expect(pv.intent).toEqual([expect.objectContaining({ file: 'intent/strata.yaml', what: expect.stringContaining('晋升进骨架') })])
    archiveDesign(modelRoot, 'p', 'd', root, GREEN)
    expect(parse(read('intent/strata.yaml')).strata.b).toBeUndefined()
    expect(parse(read('intent/skeleton.yaml')).sketch.strata.b).toEqual([{ id: 'neo', name: '新' }])
  })
})

describe('X50 提前生效', () => {
  it('人点了才写：写意图文件、登记指纹、ledger 记 early；重复点是空操作；撤回按记录还原；之后的归档不重复写', () => {
    expect(earlyPlan(modelRoot, 'p', 'd', root).edits.length).toBe(3)
    const a = applyEarly(modelRoot, 'p', 'd', root)
    expect(a.noop).toBe(false)
    expect(parse(read('intent/roles.yaml')).roles).toEqual({ 'a.q': 'core' })
    expect(activeEarly(modelRoot, 'p', 'd')?.keys).toEqual(expect.arrayContaining(['a', 'a.q', 'a.p']))
    expect(read('governance/ledger.jsonl')).toContain('"tool":"early"')
    // 幂等
    expect(applyEarly(modelRoot, 'p', 'd', root).noop).toBe(true)
    expect(earlyPlan(modelRoot, 'p', 'd', root).edits).toEqual([])
    // 撤回：原样还原（注释在），再撤是空操作
    expect(revertEarly(modelRoot, 'p', 'd').noop).toBe(false)
    expect(read('intent/roles.yaml')).toBe(ROLES)
    expect(read('intent/strata.yaml')).toBe(STRATA)
    expect(activeEarly(modelRoot, 'p', 'd')).toBeNull()
    expect(revertEarly(modelRoot, 'p', 'd').noop).toBe(true)
    // 再提前生效，然后归档：意图已写过，归档不再写
    applyEarly(modelRoot, 'p', 'd', root)
    const pv = archivePreview(modelRoot, 'p', 'd', root, GREEN)
    expect(pv.intent).toBeUndefined()
    const before = read('intent/strata.yaml')
    archiveDesign(modelRoot, 'p', 'd', root, GREEN)
    expect(read('intent/strata.yaml')).toBe(before)
    expect(activeEarly(modelRoot, 'p', 'd')).toBeNull()
  })

  it('还没认可的设计不能提前生效', () => {
    write('designs/d/design.yaml', 'design:\n  name: D\n')
    expect(() => earlyPlan(modelRoot, 'p', 'd', root)).toThrow('还没认可')
  })
})

describe('DL-45 意图已先行', () => {
  it('提前生效写过的父模块 / 模块的分层、角色、骨架重定义错误降为提醒并标「意图已先行」；别的不动', () => {
    const issues = [
      { severity: 'error', code: 'stratum.missing', message: '「a」声明了分层，「a.z」不在任何层' },
      { severity: 'error', code: 'stratum.missing', message: '「c」声明了分层，「c.z」不在任何层' },
      { severity: 'error', code: 'rule.new', message: '「a」新增违规' },
    ]
    const out = intentAhead(issues, [{ design: 'd', keys: ['a'] }])
    expect(out.map(i => i.severity)).toEqual(['warning', 'error', 'error'])
    expect(out[0].message).toMatch(/^意图已先行（设计 d，待实现）/)
  })
})
