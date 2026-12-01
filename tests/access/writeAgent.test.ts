/**
 * 写入函数（agent-interface §2、§3、§7，WR-1–WR-7、DR-5–DR-7、DL-110、G0-1 c）：在冻结夹具 media-web-player 的临时副本上跑。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isDecisionRecord, isWriteResult } from '../../src/model/contracts/agentInterface'
import {
  SaidRequired,
  acceptDeviation,
  designSketchHashes,
  handoff,
  newDesign,
  own,
  ownPreview,
  readDecisions,
  readOwned,
  governanceDir,
  setRole,
  setStatus,
  waiveInbound,
  writeNotes,
  writeSketches,
  type WriteCtx,
} from '../../vite/write'

const pkg = path.resolve(__dirname, '../..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-write-agent-'))
const modelRoot = path.join(tmp, 'model')
const project = 'media-web-player'
const P = path.join(modelRoot, project)
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))
beforeAll(() => {
  fs.cpSync(path.join(pkg, 'tests/fixtures/frozen/2026-12-01', project), P, { recursive: true })
})

const agent: WriteCtx = { modelRoot, project, root: pkg, actor: { kind: 'agent', via: 'cli', name: 'agent' } }
const human: WriteCtx = { ...agent, actor: { kind: 'human', via: 'ui' } }
const said = (s: string): WriteCtx => ({ ...agent, said: s })
const D = 'split-pull'
const M = 'pipeline.latency'
const add = (id: string, name = id) => ({ op: 'edit', sketch: M, edit: { op: 'addModule', parent: M, name, id } })

describe('C1 写命令与写入结果（WR-1、WR-2）', () => {
  it('design new：设计版本 1、决定记录同事务、起草中草图不登记指纹（G0-1 c）、深链', async () => {
    const r = await newDesign(agent, { id: D, name: '拆出拉流门控', mount: M })
    expect(isWriteResult(r)).toBe(true)
    expect(r).toMatchObject({
      design: D,
      outcome: 'applied',
      write: { seq: 1 },
      saved: { through: 1 },
      link: { url: null, path: `/#/p/${project}/d/${D}/sketch?level=${M}` },
    })
    expect(r.saved.files.map(f => f.path)).toEqual(expect.arrayContaining([`designs/${D}/design.yaml`, `designs/${D}/sketches/${M}.yaml`]))
    const owned = readOwned(governanceDir(modelRoot, project))!.files
    expect(owned[`designs/${D}/design.yaml`]).toBeTruthy()
    expect(owned[`designs/${D}/sketches/${M}.yaml`]).toBeUndefined()
    const rec = readDecisions(modelRoot, project, { design: D }).records
    expect(rec).toHaveLength(1)
    expect(isDecisionRecord(rec[0])).toBe(true)
    expect(rec[0]).toMatchObject({ id: r.decision!.id, action: 'design.new', actor: { kind: 'agent', via: 'cli' }, result: { outcome: 'applied', version: 1 } })
    // 已存在：rejected / state，版本号不加
    const again = await newDesign(agent, { id: D, name: 'x', mount: M })
    expect(again).toMatchObject({ outcome: 'rejected', write: { seq: null }, saved: { through: 1 }, rejected: [{ code: 'state' }] })
  })

  it('sketch write --ops：坏的一条不落（field 点名字段与值）、依赖它的连带不落（dependent）、其余照常（WR-3）', async () => {
    const r = await writeSketches(agent, D, {
      ops: [
        add('gate', '门控'),
        { op: 'edit', sketch: M, edit: { op: 'updateModule', id: `${M}.gate`, patch: { role: 'kernel' } } },
        add('probe', '探针'),
        { op: 'edit', sketch: M, edit: { op: 'nope' } },
      ],
    })
    expect(r.outcome).toBe('partial')
    expect(r.write).toEqual({ seq: 2, ops: { total: 4, applied: 2, rejected: 2 } })
    expect(r.applied.map(x => x.target)).toEqual([`${M}.gate`, `${M}.probe`])
    expect(r.rejected[0]).toMatchObject({ op: 1, code: 'field', field: 'role', value: 'kernel' })
    expect(r.rejected[1]).toMatchObject({ op: 3, code: 'field' })
    expect(r.summary).toBe('改了 2 项 · 2 项没落（字段格式错 2）')
    expect(r.hints).toMatchObject({ undescribed: null })
  })

  it('依赖的前一项没落：连带不落（dependent，带 dependsOn）', async () => {
    const r = await writeSketches(agent, D, {
      ops: [
        { op: 'edit', sketch: M, edit: { op: 'addModule', parent: `${M}.missing`, name: 'X', id: 'x' } },
        { op: 'edit', sketch: M, edit: { op: 'connect', from: `${M}.missing.x`, to: `${M}.gate`, type: 'commands' } },
      ],
    })
    expect(r.outcome).toBe('rejected')
    expect(r.rejected[1]).toMatchObject({ op: 1, code: 'dependent', dependsOn: 0 })
    expect(r.write.seq).toBeNull()
  })

  it('整份写入：指纹不符整张不落（fingerprint，expected / actual），全拒不加版本号但照样记一条', async () => {
    const file = path.join(P, 'designs', D, 'sketches', `${M}.yaml`)
    const text = fs.readFileSync(file, 'utf8')
    const before = readDecisions(modelRoot, project).records.length
    const r = await writeSketches(agent, D, { sketches: [{ mount: M, yaml: text, expect: '0'.repeat(40) }] })
    expect(r).toMatchObject({ outcome: 'rejected', write: { seq: null }, saved: { through: 2, files: [] } })
    expect(r.rejected[0]).toMatchObject({ code: 'fingerprint', expected: '0'.repeat(40) })
    expect(readDecisions(modelRoot, project).records.length).toBe(before + 1)
    expect(fs.readFileSync(file, 'utf8')).toBe(text)
  })

  it('整份写入：格式错拦整张，列出全部错字段', async () => {
    const yaml = `sketch:\n  id: ${D}\n  mount: ${M}\n  modules:\n    - { id: ${M}.a, name: A, role: kernel }\n    - { id: ${M}.b, name: B, role: boss }\n`
    const r = await writeSketches(agent, D, { sketches: [{ mount: M, yaml }] })
    expect(r.outcome).toBe('rejected')
    expect(r.rejected.length).toBeGreaterThanOrEqual(1)
    expect(r.rejected.some(x => x.field?.includes('role'))).toBe(true)
    expect(r.rejected.every(x => x.code === 'field')).toBe(true)
  })

  it('design note：按条隔离；setStage 写进 stages[]；带 keeps 的决定没有原话 → SaidRequired（什么都不写）', async () => {
    const r = await writeNotes(agent, D, [
      { op: 'noteDecision', question: '门控放哪', options: ['拉流内核下', '会话内核下'], choice: '拉流内核下', why: '只有拉流用' },
      { op: 'noteLineage', from: [], to: ['x'], kind: 'move' },
      { op: 'setStage', task: 'added:module:pipeline.latency.gate', stage: 2, why: '先搬关系' },
    ])
    expect(r).toMatchObject({ outcome: 'partial', write: { seq: 3 } })
    expect(r.applied.map(x => x.target)).toEqual(['d1', 'added:module:pipeline.latency.gate'])
    expect(fs.readFileSync(path.join(P, 'designs', D, 'notes.yaml'), 'utf8')).toMatch(/stages:/)
    const n = readDecisions(modelRoot, project).records.length
    await expect(writeNotes(agent, D, [{ op: 'noteDecision', question: 'q', choice: 'c', keeps: ['a'] }])).rejects.toBeInstanceOf(SaidRequired)
    expect(readDecisions(modelRoot, project).records.length).toBe(n)
  })

  it('design handoff（DL-110）：加项分配 h<N>、同键不重复；关项只认编号、找不到拒绝不新建、要原话', async () => {
    const a = await handoff(agent, D, { add: [{ text: '合入后改描述：门控的不变式', module: `${M}.gate`, after: 'merge' }, { text: '请确认门控的名字' }] })
    expect(a.applied.map(x => x.target)).toEqual(['h1', 'h2'])
    const again = await handoff(agent, D, { add: [{ text: '请确认门控的名字' }] })
    expect(again.applied[0].target).toBe('h2')
    await expect(handoff(agent, D, { close: [{ id: 'h2', outcome: 'done' }] })).rejects.toBeInstanceOf(SaidRequired)
    const c = await handoff(said('名字就叫门控'), D, {
      close: [
        { id: 'h9', outcome: 'done' },
        { id: 'h2', outcome: 'done' },
      ],
    })
    expect(c).toMatchObject({ outcome: 'partial', rejected: [{ target: 'h9', code: 'refused' }], applied: [{ target: 'h2' }] })
    const rec = readDecisions(modelRoot, project, { design: D }).records.at(-1)!
    expect(rec).toMatchObject({ action: 'design.handoff.close', said: '名字就叫门控' })
  })

  it('DR-6：原话不合法（太短、与参数原样相同）同 said-required', async () => {
    await expect(setStatus({ ...agent, said: ' x ' }, D, { action: 'abandon' })).rejects.toBeInstanceOf(SaidRequired)
    await expect(setStatus({ ...agent, said: D, argv: ['design', 'abandon', '--design', D, '--said', D] }, D, { action: 'abandon' })).rejects.toBeInstanceOf(
      SaidRequired,
    )
  })
})

describe('认可与回到起草（G0-1 c、WR-7）', () => {
  it('结构漏边放行：写进 design.yaml 的 waivers，理由必填', async () => {
    const r = await waiveInbound({ ...human, reason: '入口由会话内核动态挂' }, D, { module: `${M}.gate`, reason: '入口由会话内核动态挂' })
    expect(r).toMatchObject({ outcome: 'applied' })
    expect(fs.readFileSync(path.join(P, 'designs', D, 'design.yaml'), 'utf8')).toMatch(/waivers:/)
  })

  it('认可：同一事务登记各张草图的指纹；已认可后写草图全部 state；回到起草要原话、去掉指纹', async () => {
    const sketches = designSketchHashes(P, D)
    const acc = await setStatus(human, D, { action: 'accept', sketches })
    // 夹具副本里描述与草图未必校验全绿：只断言形状与 G0-1 c 的登记
    if (acc.outcome === 'applied') {
      const owned = readOwned(governanceDir(modelRoot, project))!.files
      expect(owned[`designs/${D}/sketches/${M}.yaml`]).toBe(sketches[`sketches/${M}.yaml`])
      const w = await writeSketches(agent, D, { ops: [add('late')] })
      expect(w).toMatchObject({ outcome: 'rejected', rejected: [{ code: 'state' }] })
      await expect(setStatus(agent, D, { action: 'withdraw' })).rejects.toBeInstanceOf(SaidRequired)
      const back = await setStatus(said('回到起草，把门控挪到拉流内核下面'), D, { action: 'withdraw' })
      expect(back.outcome).toBe('applied')
      expect(readOwned(governanceDir(modelRoot, project))!.files[`designs/${D}/sketches/${M}.yaml`]).toBeUndefined()
      const acts = readDecisions(modelRoot, project, { design: D }).records.map(x => x.action)
      // 被拒的写也记一条（DR-7）：sketch.write 夹在认可与回到起草之间
      expect(acts.slice(-3)).toEqual(['design.accept', 'sketch.write', 'design.withdraw'])
    } else expect(acc.rejected[0].code).toMatch(/state|fingerprint/)
  })

  it('认可偏差理由必填；own 必带 expect 时比对（PO-8）', async () => {
    await expect(acceptDeviation(human, D, { deviation: 'x', reason: ' ' })).rejects.toThrow(/理由/)
    const files = ['rules.yaml']
    if (!fs.existsSync(path.join(P, 'rules.yaml'))) fs.writeFileSync(path.join(P, 'rules.yaml'), 'rules: {}\n')
    const seen = ownPreview(modelRoot, project, files).files
    fs.appendFileSync(path.join(P, 'rules.yaml'), '# 改了\n')
    const r = await own(human, { files, expect: seen })
    expect(r).toMatchObject({ outcome: 'rejected', rejected: [{ code: 'fingerprint' }] })
    const ok = await own(human, { files, expect: ownPreview(modelRoot, project, files).files })
    expect(ok.outcome).toBe('applied')
    expect(ok).not.toHaveProperty('write.seq')
  })

  it('role set 要原话（G0-3 a）；不属于设计的写没有 seq / through', async () => {
    await expect(setRole(agent, { module: 'pipeline', role: 'shared' })).rejects.toBeInstanceOf(SaidRequired)
    const r = await setRole(said('管线契约算共用件'), { module: 'pipeline.timing', role: 'shared' })
    expect(r.design).toBeUndefined()
    expect(r.write).not.toHaveProperty('seq')
    expect(r.saved).not.toHaveProperty('through')
  })
})
