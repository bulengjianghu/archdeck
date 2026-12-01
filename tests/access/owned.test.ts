/**
 * 指纹门禁（X6）：owned.json 的登记、写入端点的自动更新、lint 的比对。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { OwnedFilesError, governanceDir, ownedFingerprint, ownedHashes, ownedIssues, readOwned, registerOwned, touchOwned } from '../../vite/governanceStore'
import { appendAllow, appendFeedback } from '../../vite/writeModel'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-owned-'))
const modelRoot = path.join(root, 'model')
const P = path.join(modelRoot, 'p')
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function write(rel: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}
// G0-1 c：与 lint:model 同一口径（起草中设计的草图不比对）
const lint = () => ownedIssues(modelRoot, 'p')

beforeEach(() => {
  fs.rmSync(P, { recursive: true, force: true })
  write('system.yaml', 'system: { id: p, name: P }')
  write(
    'intent/skeleton.yaml',
    'sketch:\n  id: skeleton\n  mount: root\n  modules:\n    - { id: a, name: A, kind: layer, order: 1, abstraction: x, responsibility: x }\n    - { id: b, name: B, kind: layer, order: 2, abstraction: y, responsibility: y }\n',
  )
  write('modules/m.yaml', 'modules:\n  - { id: a.x, name: X, parent: a, responsibility: x }\n')
  write('rules.yaml', 'rules:\n  allow: []\n')
  write('designs/d/design.yaml', 'design:\n  name: D\n  status: accepted\n  revisions:\n    - { id: r1 }\n')
  write('designs/d/sketches/root.yaml', 'sketch: { id: d, mount: root, modules: [{ id: a, name: A, kind: layer, children: [{ id: a.y, name: Y }] }] }\n')
  write('designs/d/sketch.yaml', 'sketch: { id: d }\n')
  write('designs/d/r1/system.yaml', 'system: { id: p, name: P }')
  write('designs/d/r1/intent/skeleton.yaml', 'sketch: { id: skeleton }')
})

describe('X6 指纹门禁', () => {
  it('人拥有的文件：草图（intent/、designs/<设计>/sketches/）、rules、source-ignore、design.yaml、reviewed.yaml；设计各轮快照里的、一期的 sketch.yaml 不算', () => {
    expect(Object.keys(ownedHashes(P)).sort()).toEqual(['designs/d/design.yaml', 'designs/d/sketches/root.yaml', 'intent/skeleton.yaml', 'rules.yaml'])
    expect(ownedHashes(P)['rules.yaml']).toBe(ownedFingerprint('rules:\n  allow: []\n'))
  })

  it('没有登记时提醒 owned.none；arch own 登记后 0 个问题；登记后改动报错 owned.changed，删除也算；新加的文件未登记只提醒', () => {
    expect(lint().map(i => i.code)).toEqual(['owned.none'])
    const r = registerOwned(modelRoot, 'p', '2026-10-22T00:00:00Z')
    expect(r.files).toEqual(['designs/d/design.yaml', 'designs/d/sketches/root.yaml', 'intent/skeleton.yaml', 'rules.yaml'])
    expect(JSON.parse(fs.readFileSync(r.file, 'utf8'))).toMatchObject({ updatedAt: '2026-10-22T00:00:00Z' })
    expect(lint()).toEqual([])
    write('rules.yaml', 'rules:\n  allow: [{ from: a, to: b, reason: AI 偷偷加的 }]\n')
    fs.rmSync(path.join(P, 'designs/d/sketches/root.yaml'))
    write('source-ignore.yaml', 'sourceIgnore: []')
    expect(lint().map(i => [i.severity, i.code, i.file])).toEqual([
      ['error', 'owned.changed', 'designs/d/sketches/root.yaml'],
      ['error', 'owned.changed', 'rules.yaml'],
      ['warning', 'owned.unregistered', 'source-ignore.yaml'],
    ])
    // 联调 64 A-4：说法中性，不猜是谁改的
    expect(lint().find(i => i.file === 'rules.yaml')!.message).toBe(
      '人拥有的文件「rules.yaml」和登记时不一样了：由人核对后恢复，或确认改动后运行 npm run arch -- own（X6）',
    )
    registerOwned(modelRoot, 'p')
    expect(lint()).toEqual([])
  })

  it('写入端点写人拥有的文件后自动更新该文件的指纹；没有 owned.json 时新建、只含这一项', () => {
    registerOwned(modelRoot, 'p')
    appendAllow(modelRoot, 'p', { from: 'a', to: 'b', reason: '过渡期' }, root)
    expect(lint()).toEqual([])
    appendFeedback(modelRoot, 'p', 'd', 'r1', '同意', root)
    expect(lint()).toEqual([])
    fs.rmSync(path.join(governanceDir(modelRoot, 'p'), 'owned.json'))
    appendAllow(modelRoot, 'p', { from: 'b', to: 'a', reason: 'x' }, root)
    expect(Object.keys(readOwned(governanceDir(modelRoot, 'p'))!.files)).toEqual(['rules.yaml'])
    expect(lint().map(i => i.code)).toEqual(['owned.unregistered', 'owned.unregistered', 'owned.unregistered'])
    // 不是人拥有的文件不登记
    touchOwned(modelRoot, 'p', 'modules/m.yaml')
    expect(Object.keys(readOwned(governanceDir(modelRoot, 'p'))!.files)).toEqual(['rules.yaml'])
  })
})

describe('G0-1 c（第二十八轮）：起草中的设计草图不登记指纹、不比对', () => {
  it('draft / reviewing 设计的 sketches/* 不进 arch own、不报 owned.changed；design.yaml 照旧；认可后的照旧比对', () => {
    write('designs/e/design.yaml', 'design:\n  name: E\n  status: draft\n')
    write('designs/e/sketches/root.yaml', 'sketch: { id: e, mount: root, modules: [{ id: a, name: A, kind: layer }] }\n')
    const r = registerOwned(modelRoot, 'p')
    expect(r.files).not.toContain('designs/e/sketches/root.yaml')
    expect(r.files).toContain('designs/e/design.yaml')
    write('designs/e/sketches/root.yaml', 'sketch: { id: e, mount: root, modules: [] }\n')
    expect(lint()).toEqual([])
    // 旧记录里登记过的起草中草图也不比（智能体经写入层代写，并发靠 expect）
    const rec = readOwned(governanceDir(modelRoot, 'p'))!
    fs.writeFileSync(
      path.join(governanceDir(modelRoot, 'p'), 'owned.json'),
      JSON.stringify({ ...rec, files: { ...rec.files, 'designs/e/sketches/root.yaml': 'x' } }),
    )
    expect(lint()).toEqual([])
    write('designs/e/design.yaml', 'design:\n  name: E\n  status: accepted\n')
    expect(lint().map(i => [i.code, i.file])).toEqual([
      ['owned.changed', 'designs/e/design.yaml'],
      ['owned.changed', 'designs/e/sketches/root.yaml'],
    ])
  })
})

describe('OW-1 arch own --files（契约 X6 §6.5，56 §6-1）', () => {
  it('只登记给的文件，其余条目原样保留；没给的改动照旧报 owned.changed', () => {
    registerOwned(modelRoot, 'p', '2026-11-25T00:00:00Z')
    write('rules.yaml', 'rules:\n  allow: [{ from: a, to: b, reason: 卡上同意 }]\n')
    write('intent/skeleton.yaml', 'sketch: { id: skeleton, mount: root }\n')
    const before = readOwned(governanceDir(modelRoot, 'p'))!.files
    const r = registerOwned(modelRoot, 'p', '2026-11-25T01:00:00Z', ['rules.yaml', './rules.yaml'])
    expect(r.files).toEqual(['rules.yaml'])
    const after = readOwned(governanceDir(modelRoot, 'p'))!
    expect(after.updatedAt).toBe('2026-11-25T01:00:00Z')
    expect(after.files['rules.yaml']).not.toBe(before['rules.yaml'])
    expect(after.files['intent/skeleton.yaml']).toBe(before['intent/skeleton.yaml'])
    expect(lint().map(i => [i.code, i.file])).toEqual([['owned.changed', 'intent/skeleton.yaml']])
  })
  it('已删的文件去掉条目；没登记过的新文件登记上', () => {
    registerOwned(modelRoot, 'p')
    fs.rmSync(path.join(P, 'designs/d/sketches/root.yaml'))
    write('source-ignore.yaml', 'sourceIgnore: []')
    const r = registerOwned(modelRoot, 'p', undefined, ['designs/d/sketches/root.yaml', 'source-ignore.yaml'])
    expect(r).toMatchObject({ files: ['source-ignore.yaml'], removed: ['designs/d/sketches/root.yaml'] })
    expect(lint()).toEqual([])
  })
  it('不是人拥有的文件、越出描述目录、绝对路径、空、不存在也没登记过：拒绝，什么都不写', () => {
    registerOwned(modelRoot, 'p', '2026-11-25T00:00:00Z')
    const snap = fs.readFileSync(path.join(governanceDir(modelRoot, 'p'), 'owned.json'), 'utf8')
    for (const bad of [['modules/m.yaml'], ['../q/rules.yaml'], [path.join(P, 'rules.yaml')], [''], ['intent/none.yaml'], ['rules.yaml', 'system.yaml']])
      expect(() => registerOwned(modelRoot, 'p', undefined, bad)).toThrow(OwnedFilesError)
    expect(fs.readFileSync(path.join(governanceDir(modelRoot, 'p'), 'owned.json'), 'utf8')).toBe(snap)
  })
})
