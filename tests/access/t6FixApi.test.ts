/**
 * T6 修复波（L-API，70 §4）：B1 describe write、N1 草图连参与者、N2 开着的改动项号、N3 design link 的 level、N4 形状错点名字段、
 * N5 undescribed 只列涉及的层、N10 按名称查模块、N13 本机文件的 ignore、N14 去掉 arch-origin、N15 待定只提醒。
 * 在冻结夹具 media-web-player 的临时副本上跑。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checklist, checklistOf, emptyNotes, loadModel, parseDesignOp, shapeFieldOf, stripOriginMeta, writeOriginMeta, type ModelIndex } from '../../src/model'
import { isWriteResult } from '../../src/model/contracts/agentInterface'
import { GOVERNANCE_IGNORE, ensureGovernanceIgnore } from '../../vite/write/ignore'
import { newDesign, readDecisions, sha1, writeDescription, writeSketches, type WriteCtx } from '../../vite/write'
import { readModelDir } from '../../vite/readModelDir'
import { createService, modulesByName } from '../../scripts/agent/service'
import { pilotFrozenSourceAvailable } from '../pilot-fixture'
import { runWriteCommand, undescribedPairs } from '../../scripts/agent/write'
import { designLinkOut, designStatusOut } from '../../scripts/agent/design'
import { MP103_FIXTURE } from '../pilot-fixture'

const pkg = path.resolve(__dirname, '../..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-t6-api-'))
const modelRoot = path.join(tmp, 'model')
const project = 'media-web-player'
const P = path.join(modelRoot, project)
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))
beforeAll(() => {
  if (!MP103_FIXTURE) return
  fs.cpSync(path.join(pkg, 'tests/fixtures/frozen/2026-12-01', project), P, { recursive: true })
})

const agent: WriteCtx = { modelRoot, project, root: pkg, actor: { kind: 'agent', via: 'cli', name: 'agent' } }
const index = (): ModelIndex => loadModel(readModelDir(P, pkg).files).index
/** 改一条关系的 purpose（按它自己那一段定位：同一句 purpose 可能出现在几条关系上） */
const setPurpose = (text: string, rel: string, purpose: string) => {
  const at = text.indexOf(`id: ${rel}`)
  const p = text.indexOf('purpose: ', at)
  const end = text.indexOf('\n', p)
  return `${text.slice(0, p)}purpose: ${purpose}${text.slice(end)}`
}
const REL = 'rel.providers.input-host-reconnect'

describe.skipIf(!MP103_FIXTURE || !pilotFrozenSourceAvailable('media-web-player'))('B1 describe write（AP-37–AP-39）', () => {
  const file = 'modules/providers.yaml'
  // AI 拥有的字段（不在骨架里）：关系的 purpose
  it('整份写一个 modules/ 文件：落盘、记 describe.write、当前描述随之变', async () => {
    const before = fs.readFileSync(path.join(P, file), 'utf8')
    const text = setPurpose(before, REL, '重连前问宿主')
    expect(text).not.toBe(before)
    const r = await writeDescription(agent, { files: [{ path: file, yaml: text, expect: sha1(before) }] })
    expect(isWriteResult(r)).toBe(true)
    expect(r).toMatchObject({ outcome: 'applied', applied: [{ op: 0, kind: 'file', target: file }] })
    expect(r.saved.files.map(f => f.path)).toEqual([file])
    expect(fs.readFileSync(path.join(P, file), 'utf8')).toBe(text)
    const rec = readDecisions(modelRoot, project).records.at(-1)!
    expect(rec).toMatchObject({ action: 'describe.write', id: r.decision!.id, targets: [`f:${file}`], result: { outcome: 'applied' } })
    expect(rec.said).toBeUndefined()
    expect(index().relations.get('rel.providers.input-host-reconnect')?.purpose).toBe('重连前问宿主')
  })

  it('指纹不符、人拥有、不在 modules/ scenarios/ 下：这一份不落，其余照常', async () => {
    const r = await writeDescription(agent, {
      files: [
        { path: file, yaml: 'x', expect: '0'.repeat(40) },
        { path: 'intent/roles.yaml', yaml: 'roles: {}\n' },
        { path: 'source-ignore.yaml', yaml: '' },
        { path: 'modules/../rules.yaml', yaml: '' },
      ],
    })
    expect(r.outcome).toBe('rejected')
    expect(r.rejected.map(x => x.code)).toEqual(['fingerprint', 'refused', 'refused', 'refused'])
    expect(r.rejected[0]).toMatchObject({ expected: '0'.repeat(40) })
    expect(r.saved.files).toEqual([])
  })

  it('格式错整批不落（AP-38）：逐条列出、同批的好文件也不落', async () => {
    const good = fs.readFileSync(path.join(P, file), 'utf8')
    const r = await writeDescription(agent, {
      files: [
        { path: file, yaml: setPurpose(good, REL, '改了') },
        { path: 'modules/new-area.yaml', yaml: 'modules:\n  - { id: kit, name: 重复的 ID }\n' },
      ],
    })
    expect(r.outcome).toBe('rejected')
    expect(r.rejected.some(x => x.op === 1 && x.code === 'field')).toBe(true)
    expect(r.rejected.find(x => x.op === 0)).toMatchObject({ code: 'refused' })
    expect(fs.readFileSync(path.join(P, file), 'utf8')).toBe(good)
    expect(fs.existsSync(path.join(P, 'modules/new-area.yaml'))).toBe(false)
  })

  it('--source-commit 推进 system.yaml 的 source.commit；delete 删文件；不合法的提交号没跑成', async () => {
    fs.writeFileSync(path.join(P, 'scenarios/tmp.yaml'), 'scenarios: []\n')
    const r = await writeDescription(agent, { files: [{ path: 'scenarios/tmp.yaml', delete: true }], sourceCommit: 'abcdef1234567' })
    expect(r).toMatchObject({ outcome: 'applied', applied: [{ kind: 'delete' }, { kind: 'source.commit', target: 'abcdef1234567' }] })
    expect(fs.existsSync(path.join(P, 'scenarios/tmp.yaml'))).toBe(false)
    expect(index().model.system.source?.commit).toBe('abcdef1234567')
    await expect(writeDescription(agent, { files: [], sourceCommit: 'main' })).rejects.toMatchObject({ code: 'usage' })
  })

  it('命令出口：CLI / MCP 同一个 runWriteCommand；写完任务单与描述读到新内容（缓存失效）', async () => {
    const svc = createService({ root: pkg, client: 'cli', env: { ...process.env, ARCH_MODEL_ROOT: modelRoot } })
    const rel = () => svc.writeContext(project).facts().index.relations.get('rel.providers.input-host-reconnect')?.purpose
    const cur = rel()!
    expect(cur).toBeTruthy()
    const text = fs.readFileSync(path.join(P, file), 'utf8')
    const o = await runWriteCommand(svc, 'describe.write', { project, path: file, yaml: setPurpose(text, REL, '换地址或叫停') }, 'mcp')
    expect(o.exit).toBe(0)
    expect(o.doc).toMatchObject({ kind: 'arch.describe.write', outcome: 'applied' })
    expect(rel()).toBe('换地址或叫停')
  }, 120_000)
})

describe.skipIf(!MP103_FIXTURE)('N1 草图连参与者（DL-117）与 N2 开着的改动项号（AP-36）', () => {
  const D = 'host-hook'
  const M = 'providers.stream-input'
  it('connect 到 actor.*；删掉到参与者的线能撤回；hints.changes 给出开着的项号', async () => {
    expect((await newDesign(agent, { id: D, name: '重连钩子', mount: M })).outcome).toBe('applied')
    const w = await writeSketches(agent, D, {
      ops: [
        { op: 'edit', sketch: M, edit: { op: 'addModule', parent: M, name: '钩子', id: 'hook' } },
        { op: 'edit', sketch: M, edit: { op: 'connect', from: `${M}.hook`, to: 'actor.host-app', type: 'commands', id: 'rel.hook-host' } },
        { op: 'edit', sketch: M, edit: { op: 'removeRelation', id: 'rel.providers.input-host-reconnect' } },
      ],
    })
    expect(w.rejected).toEqual([])
    expect(w.outcome).toBe('applied')
    const changes = w.hints.changes!
    expect(changes.map(c => c.n)).toEqual([1, 2])
    const removed = changes.find(c => c.key.includes('rel.providers.input-host-reconnect'))!
    expect(removed).toBeTruthy()
    const back = await writeSketches(agent, D, { withdraw: [removed.n] })
    expect(back.rejected).toEqual([])
    expect(back.hints.changes!.some(c => c.n === removed.n)).toBe(false)
    const svc = createService({ root: pkg, client: 'cli', env: { ...process.env, ARCH_MODEL_ROOT: modelRoot } })
    const st = designStatusOut(svc, { project, design: D })
    expect(st.doc.changes).toEqual(back.hints.changes)
  }, 60_000)

  it('N3 design link：选中了模块、没给 sketch 时 level 取画着它的那张（规格 §8.2，AP-39）', () => {
    const svc = createService({ root: pkg, client: 'cli', env: { ...process.env, ARCH_MODEL_ROOT: modelRoot } })
    const ln = designLinkOut(svc, { project, design: D, select: `m:${M}.hook` })
    expect(ln.doc.path).toBe(`/#/p/${project}/d/${D}/sketch?level=${M}&sel=m:${M}.hook`)
  })
})

describe.skipIf(!MP103_FIXTURE)('N4 形状错点名字段与取值（WR-18）', () => {
  it('addModule 多出的字段：field 为第一个、value 为它的取值', () => {
    const raw = { op: 'edit', sketch: 'm', edit: { op: 'addModule', parent: 'm', name: 'x', role: 'kernel', responsibility: '管事' } }
    const p = parseDesignOp(raw, { agent: true })
    expect(p.ok).toBe(false)
    expect(shapeFieldOf(raw, (p as { error: string }).error)).toEqual({ field: 'role', value: 'kernel' })
    expect(shapeFieldOf({ op: 'edit', edit: { op: 'connect', from: 1 } }, 'connect：缺 from 或类型不对')).toEqual({ field: 'from', value: 1 })
  })
  it('写入结果里带上 field / value', async () => {
    const M = 'pipeline.latency'
    await newDesign(agent, { id: 'n4', name: 'n4', mount: M })
    const r = await writeSketches(agent, 'n4', { ops: [{ op: 'edit', sketch: M, edit: { op: 'addModule', parent: M, name: 'x', role: 'kernel' } }] })
    expect(r.rejected[0]).toMatchObject({ code: 'field', field: 'role', value: 'kernel' })
  })
})

describe.skipIf(!MP103_FIXTURE)('N5 undescribed 只列本设计涉及的层（TS-14）', () => {
  it('没改动的草图不列；改动的草图上只列一端与改动到的模块同支的对', () => {
    const idx = index()
    const sheet = (mount: string, ids: string[]) => ({ id: 'd', mount, modules: ids.map(id => ({ id, name: id })), relations: [] })
    const sketches = { root: sheet('root', ['kit', 'pipeline', 'host']), a: sheet('a', ['a.x']) } as never
    const deps = [
      { from: 'kit.k', to: 'pipeline.p' },
      { from: 'host.h', to: 'kit.k' },
    ]
    expect(undescribedPairs(idx, deps, 'd', sketches).map(h => h.evidence)).toHaveLength(2)
    const scoped = undescribedPairs(idx, deps, 'd', sketches, { mounts: new Set(['root']), touched: new Set(['pipeline.p']) })
    expect(scoped.map(h => `${h.from.id}->${h.to.id}`)).toEqual(['kit->pipeline'])
    expect(undescribedPairs(idx, deps, 'd', sketches, { mounts: new Set(['a']), touched: new Set(['kit']) })).toEqual([])
  })
})

describe.skipIf(!MP103_FIXTURE || !pilotFrozenSourceAvailable('media-web-player'))('N10 按名称查模块（AP-40）', () => {
  it('名称相同的唯一一个；包含的列候选；locate 认中文名', () => {
    const idx = index()
    const m = [...idx.modules.values()].find(x => x.id === 'pipeline')!
    expect(modulesByName(idx, m.name)).toEqual([{ id: 'pipeline', name: m.name }])
    const svc = createService({ root: pkg, client: 'cli', env: { ...process.env, ARCH_MODEL_ROOT: modelRoot } })
    expect(svc.locate(m.name, project)).toMatchObject({ kind: 'module', module: { id: 'pipeline' } })
    expect(modulesByName(idx, '没有这个名字的模块')).toEqual([])
  }, 60_000)
})

describe.skipIf(!MP103_FIXTURE)('N13 本机文件的 ignore（AP-41）', () => {
  it('写过一次后 governance/.gitignore 列着写锁与本机记录；缺行补行、不重复', () => {
    const file = path.join(P, 'governance/.gitignore')
    expect(fs.readFileSync(file, 'utf8').split('\n')).toEqual(expect.arrayContaining([...GOVERNANCE_IGNORE]))
    fs.writeFileSync(file, '.write.lock*')
    ensureGovernanceIgnore(path.join(P, 'governance'))
    ensureGovernanceIgnore(path.join(P, 'governance'))
    expect(fs.readFileSync(file, 'utf8')).toBe('.write.lock*\nledger.local.jsonl\n')
  })
})

describe.skipIf(!MP103_FIXTURE)('N14 写图解去掉 arch-origin（EX-27）', () => {
  it('stripOriginMeta 去掉来历 meta，不碰别的', () => {
    const html = writeOriginMeta('<html><head><meta name="arch-basis" content="v1"></head><body>x</body></html>', 'v1 task=a')
    expect(html).toContain('arch-origin')
    const out = stripOriginMeta(html)
    expect(out).not.toContain('arch-origin')
    expect(out).toContain('arch-basis')
  })
})

describe.skipIf(!MP103_FIXTURE)('N15 待定开着只提醒（DL-118）', () => {
  it('页面检查单与契约检查单：noteOpen 逐条 open、不拦认可', () => {
    const notes = { ...emptyNotes(), open: [{ id: 'q1', question: '要不要拆？', at: '2026-12-01T00:00:00Z', by: 'ai' as const }] }
    const page = checklist({
      unsaved: [],
      issues: [],
      unassigned: [],
      handoffs: [],
      notes,
      drift: [],
      records: [],
      added: [],
      explained: new Set(),
      nameOf: x => x,
    })
    expect(page).toMatchObject({ green: true, blocking: 0, counts: { open: 1 } })
    const idx = index()
    const c = checklistOf({ design: 'd', sketches: {}, baseline: idx, current: idx, persistent: [], notes, explained: new Set() })
    expect(c.canAccept).toBe(true)
    expect(c.items).toEqual([{ kind: 'open', key: 'open:q1', text: '要不要拆？', blocks: false, waivable: false }])
  })
})
