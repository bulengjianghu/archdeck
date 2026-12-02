/**
 * 第二十九轮 C3 / C5 写入层（ADR-0099–0101）：认可带说一说（SY-2、SY-13、DR-25）、决定的依据（AP-77、SY-11、CL-9）、
 * 归档晋升结论（CL-10）、首次回填（AP-76、DR-27）、锚点刷新（AN-8）。临时模型根目录，不碰 model/。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { anchorFingerprint, loadModel, paragraphsOf } from '../../src/model'
import { readModelDir } from '../../vite/readModelDir'
import { registerOwned } from '../../vite/governanceStore'
import { readDecisions } from '../../vite/write/decisions'
import { setStatus, writeNotes } from '../../vite/write/actions'
import { bootstrapPrinciples, principlePromotionTexts, refreshAnchors } from '../../vite/write/principles'
import { conclusionsFile } from '../../vite/write/principlesTexts'
import { designSketchHashes } from '../../vite/write/status'
import type { WriteCtx } from '../../vite/write/types'
import { createService } from '../../scripts/agent/service'
import { conclusionOut, historyOut } from '../../scripts/agent/principles'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-r29-'))
const modelRoot = path.join(tmp, 'model')
const src = path.join(tmp, 'src')
const P = path.join(modelRoot, 'p')
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

const write = (rel: string, text: string, base = P) => {
  fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true })
  fs.writeFileSync(path.join(base, rel), text)
}
const read = (rel: string) => fs.readFileSync(path.join(P, rel), 'utf8')
const agent: WriteCtx = { modelRoot, project: 'p', root: src, actor: { kind: 'agent', via: 'cli', name: 'agent' } }
const human: WriteCtx = { ...agent, actor: { kind: 'human', via: 'ui' } }

const SKELETON = `sketch:
  id: skeleton
  mount: root
  lifetime: persistent
  closed: [core]
  modules:
    - id: core
      name: Core
      kind: layer
      order: 1
      responsibility: 内核
      children:
        - { id: core.a, name: A, responsibility: a }
`
const SKETCH = `sketch:
  id: d
  mount: core.a
  modules:
    - { id: core.a.x, name: X, responsibility: x }
`
const ADR = '# ADR-0019\n\n## 决策\n\n页面只追加人拥有的文件。\n'
const C_TEXT = '界面只看问说认可'
const PRIN = `themes:
  - { id: ownership, name: 谁拥有什么 }
principles:
  - { id: SP1, name: 心智模型优先, text: 先看懂, for: [GO1] }
`
const conclusions = (fp = anchorFingerprint('页面只追加人拥有的文件。'), cfp = anchorFingerprint(C_TEXT)) => `conclusions:
  - id: 0019-1
    name: 界面只看
    theme: ownership
    source: [{ doc: docs/adr/0019.md, heading: [决策], para: 1, fp: ${fp}, conclusionFp: ${cfp} }]
    versions:
      - { v: 1, text: ${C_TEXT}, basedOn: [SP1], state: current, at: '2026-12-01' }
  - id: 0094-1
    name: 旧的
    theme: ownership
    versions:
      - { v: 1, text: 旧的, basedOn: [SP1], state: current, at: '2026-11-01' }
  - id: dethrone-d1
    name: 接替
    theme: ownership
    supersedes: ['0094-1']
    versions:
      - { v: 1, text: 接替, basedOn: [SP1], state: current, at: '2026-12-01' }
`

function seed(opts: { principles?: boolean; createdAt?: string } = {}) {
  fs.rmSync(P, { recursive: true, force: true })
  fs.rmSync(src, { recursive: true, force: true })
  write('system.yaml', 'system: { id: p, name: P, source: { commit: 0e4c6bae00000000000000000000000000000000, generatedAt: "2026-12-01" } }')
  write('intent/skeleton.yaml', SKELETON)
  write('designs/d/design.yaml', `# 人拥有\ndesign:\n  name: D\n  status: draft\n${opts.createdAt ? `  createdAt: '${opts.createdAt}'\n` : ''}`)
  write('designs/d/sketches/core.a.yaml', SKETCH)
  if (opts.principles !== false) {
    write('principles/goals.yaml', 'goals:\n  - { id: GO1, name: 感知, text: 看懂 }\n')
    write('principles/principles.yaml', PRIN)
    write('principles/conclusions/ownership.yaml', conclusions())
  }
  write('docs/adr/0019.md', ADR, src)
  registerOwned(modelRoot, 'p')
}
const KEY = 'added:module:core.a.x'
const accept = (say?: unknown) => setStatus(human, 'd', { action: 'accept', sketches: designSketchHashes(P, 'd'), ...(say !== undefined ? { say } : {}) })
const note = (op: Record<string, unknown>) => writeNotes(agent, 'd', [{ op: 'noteDecision', question: '要不要', choice: '要', ...op }])

describe('SY-2、SY-13、DR-25 认可带说一说（只对启用原则目录的新设计）', () => {
  beforeEach(() => seed({ createdAt: '2026-12-02' }))

  it('没说一说 → 拒（state）', async () => {
    const r = await accept()
    expect(r.outcome).toBe('rejected')
    expect(r.rejected[0]).toMatchObject({ code: 'state' })
    expect(r.rejected[0].message).toContain('认可前要先说一说')
  })
  it('改动没有决定说明、也没标待定 → 拒并点名；标了待定 → 认可，决定记录带 refs.say、理由 = 最终一轮', async () => {
    const say = { final: '新增 X 模块承接 a 的一部分', rounds: 2, gaps: [{ kind: 'understanding', note: '没说为什么' }], pending: [] }
    const no = await accept(say)
    expect(no.rejected[0].message).toContain(KEY)
    const ok = await accept({ ...say, pending: [KEY] })
    expect(ok.outcome).toBe('applied')
    expect(ok.summary).toContain('带缺口 1')
    const rec = readDecisions(modelRoot, 'p')
      .records.filter(x => x.action === 'design.accept')
      .at(-1)!
    expect(rec.reason).toBe(say.final)
    expect(rec.refs?.say).toEqual({ ...say, pending: [KEY] })
  })
  it('SY-11 无根的决定拦认可；补了依据、覆盖了改动 → 认可', async () => {
    await note({ changes: [KEY] })
    const say = { final: '新增 X', rounds: 1, gaps: [], pending: [] }
    expect((await accept(say)).rejected[0].message).toContain('没有依据')
    seed({ createdAt: '2026-12-02' })
    expect((await note({ changes: [KEY], basis: { basedOn: ['SP1'] } })).outcome).toBe('applied')
    expect((await accept(say)).outcome).toBe('applied')
  })
  it('CL-11 旧设计（没有 createdAt）、没启用原则目录的项目：照旧认可，不要说一说', async () => {
    seed({})
    expect((await accept()).outcome).toBe('applied')
    seed({ principles: false, createdAt: '2026-12-02' })
    expect((await accept()).outcome).toBe('applied')
  })
})

describe('AP-77 design note 的 basis', () => {
  beforeEach(() => seed({ createdAt: '2026-12-02' }))
  it('引不存在或已取代的结论 → 这一条不收，点名 basis.ref；引现行的收下并写进 notes.yaml', async () => {
    const gone = await note({ basis: { basedOn: ['0099-9'] } })
    expect(gone.rejected[0]).toMatchObject({ code: 'refused', field: 'basis', value: 'cl:0099-9' })
    expect(gone.rejected[0].message).toMatch(/^basis\.ref cl:0099-9/)
    const sup = await note({ basis: { revises: '0094·1' } })
    expect(sup.rejected[0]).toMatchObject({ value: 'cl:0094-1' })
    const ok = await note({ basis: { basedOn: ['SP1', '0019·1'] }, changes: [KEY] })
    expect(ok.outcome).toBe('applied')
    const d = (parse(read('designs/d/notes.yaml')) as { notes: { decisions: { basis: unknown; changes: string[] }[] } }).notes.decisions[0]
    expect(d).toMatchObject({ basis: { basedOn: ['SP1', '0019-1'] }, changes: [KEY] })
  })
  it('basis 形状不对 → field', async () => {
    const r = await note({ basis: { conclusion: { name: '缺文字' } } })
    expect(r.rejected[0].code).toBe('field')
  })
})

describe('CL-10 归档晋升：设计的结论变化写进根目录、转现行；锚点指纹不动（AN-8）', () => {
  it('修订 → 新版本 current（带 commit、design、decision），旧现行转 old；新立 → 追加到主题文件', async () => {
    seed({ createdAt: '2026-12-02' })
    await note({
      basis: { basedOn: ['SP1'], revises: '0019-1', conclusion: { name: '界面只看', text: '界面只看、问、说、认可；写入都走智能体', theme: 'ownership' } },
    })
    await note({ basis: { basedOn: ['SP1'], conclusion: { name: '说一说', text: '认可前先说', theme: 'ownership', for: ['GO1'] } } })
    const texts = principlePromotionTexts(P, src, 'd', '2026-12-03', '0e4c6bae00000000000000000000000000000000')
    expect([...texts.keys()]).toEqual(['principles/conclusions/ownership.yaml'])
    const files = readModelDir(P, src).files.map(f => (texts.has(f.path) ? { ...f, text: texts.get(f.path)! } : f))
    const { index, issues } = loadModel(files)
    expect(issues.filter(i => i.severity === 'error')).toEqual([])
    const c = index.principles!.conclusions.get('0019-1')!
    expect(c.versions.map(v => [v.v, v.state])).toEqual([
      [1, 'old'],
      [2, 'current'],
    ])
    expect(c.versions[1]).toMatchObject({ design: 'd', decision: 'd1', commit: '0e4c6bae00000000000000000000000000000000' })
    expect(c.source![0].conclusionFp).toBe(anchorFingerprint(C_TEXT))
    expect(index.principles!.conclusions.get('d-d2')).toMatchObject({ name: '说一说', versions: [{ v: 1, state: 'current', for: ['GO1'] }] })
  })
})

describe('R-02、R-03 写入层：算不出的写法不收；能算的归档真正落盘；主题不许带路径', () => {
  beforeEach(() => seed({ createdAt: '2026-12-02' }))
  const C = { name: '界面只看', text: '新文字', theme: 'ownership' }
  it('② 只取代不立接替者、③ 新立撞已有 ID、主题带路径 → 这一条不收（basis.ref）', async () => {
    expect((await note({ basis: { supersedesConclusions: ['dethrone-d1'] } })).rejected[0]).toMatchObject({
      code: 'refused',
      field: 'basis',
      value: 'cl:dethrone-d1',
    })
    expect((await note({ basis: { basedOn: ['SP1'], conclusion: { ...C, id: '0019-1' } } })).rejected[0]).toMatchObject({ value: 'cl:0019-1' })
    expect((await note({ basis: { basedOn: ['SP1'], conclusion: { ...C, theme: '../../rules' } } })).rejected[0]).toMatchObject({ value: 'theme:../../rules' })
    expect(fs.existsSync(path.join(P, 'designs/d/notes.yaml'))).toBe(false)
  })
  it('N-04 同一设计第二条决定立同一个结论 ID → 不收（shape）', async () => {
    expect((await note({ basis: { basedOn: ['SP1'], conclusion: { ...C, id: 'dup-1' } } })).outcome).toBe('applied')
    const r = await note({ basis: { basedOn: ['SP1'], conclusion: { ...C, id: 'dup-1' } } })
    expect(r.rejected[0]).toMatchObject({ code: 'refused', field: 'basis', value: 'cl:dup-1' })
  })
  it('① 修订同时取代 + ④ 带版本的修订引用：归档写出新版本，且把 supersedes 写上', async () => {
    expect((await note({ basis: { basedOn: ['SP1'], revises: '0019-1@v1', supersedesConclusions: ['dethrone-d1'], conclusion: C } })).outcome).toBe('applied')
    const texts = principlePromotionTexts(P, src, 'd', '2026-12-03', '0e4c6bae00000000000000000000000000000000')
    const files = readModelDir(P, src).files.map(f => (texts.has(f.path) ? { ...f, text: texts.get(f.path)! } : f))
    const pr = loadModel(files).index.principles!
    expect(pr.conclusions.get('0019-1')!.versions.map(v => [v.v, v.state])).toEqual([
      [1, 'old'],
      [2, 'current'],
    ])
    expect(pr.conclusions.get('0019-1')!.supersedes).toEqual(['dethrone-d1'])
    expect(pr.statusOf('dethrone-d1')).toBe('superseded')
  })
  it('手改设计记录绕过写入层：归档报错不写，主题文件名也校验', () => {
    write(
      'designs/d/notes.yaml',
      "notes:\n  decisions:\n    - { id: d1, question: q, choice: c, basis: { basedOn: [SP1], conclusion: { name: x, text: y, theme: '../../rules' } } }\n",
    )
    expect(() => principlePromotionTexts(P, src, 'd', '2026-12-03')).toThrow(/主题/)
    expect(() => conclusionsFile('../../rules')).toThrow(/主题/)
    expect(conclusionsFile('ownership')).toBe('principles/conclusions/ownership.yaml')
  })
})

describe('R-08 已认可的设计不收改变原则的决定（E3、CL-10）', () => {
  it('认可后：立结论的新决定、作废或取代带 basis 的决定 → state；不带 basis、只带 basedOn 的照收', async () => {
    seed({ createdAt: '2026-12-02' })
    expect((await note({ basis: { basedOn: ['SP1'] }, changes: [KEY] })).outcome).toBe('applied')
    expect((await accept({ final: '新增 X', rounds: 1, gaps: [], pending: [] })).outcome).toBe('applied')
    const add = await note({ basis: { basedOn: ['SP1'], conclusion: { name: 'n', text: 't', theme: 'ownership', for: ['GO1'] } } })
    expect(add.rejected[0]).toMatchObject({ code: 'state' })
    expect(add.rejected[0].message).toContain('撤回认可')
    const v = await writeNotes({ ...agent, said: '这条作废' }, 'd', [{ op: 'voidNote', id: 'd1', reason: '不要了' }])
    expect(v.rejected[0]).toMatchObject({ code: 'state' })
    expect((await note({})).outcome).toBe('applied')
    // 复核：不带 basis、但取代带 basis 的 d1 的新决定 → 也会让它失效，拒
    const sup = await note({ supersedes: ['d1'] })
    expect(sup.rejected[0]).toMatchObject({ code: 'state' })
    expect(sup.rejected[0].message).toContain('d1')
    // 收窄：只带 basedOn、不立不改结论的新决定照收（不把智能体推向写无根决定）
    expect((await note({ basis: { basedOn: ['SP1'] } })).outcome).toBe('applied')
    const live = (parse(read('designs/d/notes.yaml')) as { notes: { decisions: { id: string }[] } }).notes.decisions.map(d => d.id)
    expect(live).toContain('d1')
  })
})

describe('B2 已归档的设计仍在履历里（E2、R7）；#8 草稿设计不出目标', () => {
  const svc = () => createService({ root: path.resolve(__dirname, '../..'), client: 'cli', env: { ...process.env, ARCH_MODEL_ROOT: modelRoot } })
  const archived = async () => {
    seed({ createdAt: '2026-12-02' })
    await note({ basis: { basedOn: ['SP1'], revises: '0019-1', conclusion: { name: '界面只看', text: '新文字', theme: 'ownership' } } })
    await note({ basis: { basedOn: ['SP1'], conclusion: { name: '说一说', text: '认可前先说', theme: 'ownership', for: ['GO1'] } } })
  }
  it('认可后是设计事件；归档（结论转现行、设计 implemented）后仍是同一条设计事件，改了哪些结论从目录里认', async () => {
    await archived()
    for (const [rel, text] of principlePromotionTexts(P, src, 'd', '2026-12-03')) write(rel, text)
    write('designs/d/design.yaml', "# 人拥有\ndesign:\n  name: D\n  status: implemented\n  createdAt: '2026-12-02'\n  approval: { at: '2026-12-02' }\n")
    const ev = historyOut(svc(), { project: 'p' }).doc.events as { kind: string; design?: string; changes: { conclusion: string; op: string; to?: number }[] }[]
    const d = ev.find(e => e.kind === 'design' && e.design === 'd')!
    expect(d.changes).toEqual([
      { conclusion: '0019-1', op: 'revise', from: 1, to: 2 },
      { conclusion: 'd-d2', op: 'add' },
    ])
    expect((historyOut(svc(), { project: 'p', anchor: 'cl:d-d2' }).doc.events as unknown[]).length).toBe(1)
  })
  it('#8 草稿设计：conclusion --design 不叠目标态（只有认可了的设计才有目标）', async () => {
    await archived()
    expect(conclusionOut(svc(), { project: 'p', id: '0019-1', design: 'd' }).doc).toMatchObject({ status: 'current', versions: [{ v: 1 }] })
    expect(conclusionOut(svc(), { project: 'p', id: 'd-d2', design: 'd' }).exit).toBe(2)
  })
})

describe('AP-76 principles write --bootstrap', () => {
  it('要人的原话；principles/ 空时整份拆文件写入、记 principles.bootstrap；已有内容拒绝 state', async () => {
    seed({ principles: false })
    const input = `goals: [{ id: GO1, name: 感知, text: 看懂 }]\n${PRIN}${conclusions()}`
    await expect(bootstrapPrinciples(agent, input)).rejects.toThrow(/原话/)
    const said = { ...agent, said: '可以，按这份回填原则目录' }
    const r = await bootstrapPrinciples(said, input)
    expect(r.outcome).toBe('applied')
    expect(fs.existsSync(path.join(P, 'principles/goals.yaml'))).toBe(true)
    expect(fs.existsSync(path.join(P, 'principles/conclusions/ownership.yaml'))).toBe(true)
    expect(readDecisions(modelRoot, 'p').records.at(-1)).toMatchObject({ action: 'principles.bootstrap', said: said.said })
    // R-04：回填不替人登记指纹（arch own 只由人执行），结果里列出待 own 的文件
    const owned = JSON.parse(fs.readFileSync(path.join(P, 'governance/owned.json'), 'utf8')) as { files: Record<string, string> }
    expect(Object.keys(owned.files).filter(f => f.startsWith('principles/'))).toEqual([])
    expect(r.summary).toContain('arch own --files principles/goals.yaml')
    expect((await bootstrapPrinciples(said, input)).rejected[0].code).toBe('state')
  })
})

describe('AN-8 anchor refresh', () => {
  it('漂移后刷新：fp 与 conclusionFp 同时刷成当前值，记 anchor.refresh', async () => {
    seed({})
    write('principles/conclusions/ownership.yaml', conclusions('aaaaaaaaaaaa', 'bbbbbbbbbbbb'))
    const r = await refreshAnchors({ ...agent, said: '这段文档和结论一致了，刷新' }, '0019·1')
    expect(r.outcome).toBe('applied')
    const c = (parse(read('principles/conclusions/ownership.yaml')) as { conclusions: { id: string; source: { fp: string; conclusionFp: string }[] }[] })
      .conclusions[0]
    expect(c.source[0]).toMatchObject({ fp: paragraphsOf(ADR)[0].fp, conclusionFp: anchorFingerprint(C_TEXT) })
    expect(readDecisions(modelRoot, 'p').records.at(-1)).toMatchObject({ action: 'anchor.refresh' })
  })
})
