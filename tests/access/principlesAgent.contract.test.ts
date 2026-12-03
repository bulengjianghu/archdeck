/**
 * 第二十九轮智能体接口契约（agent-interface §13–§16，AP-70–AP-75、AN-7）：
 * 真实输出覆盖样例 tests/fixtures/agent-interface/samples.json 里 r29* 的字段；HTTP 路由与命令行同一份文档。
 * 冻结夹具复制到临时目录，补一份原则目录与来源文档；不碰 model/。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { anchorCheckOf, anchorFingerprint, reworkList } from '../../src/model'
import { createService } from '../../scripts/agent/service'
import { runWriteCommand } from '../../scripts/agent/write'
import {
  anchorCheckOut,
  anchorLocateOut,
  conclusionOut,
  principlesCtx,
  historyOut,
  principlesOut,
  sayContextOut,
  traceOut,
} from '../../scripts/agent/principles'
import { principlesRoutes } from '../../vite/principlesRoutes'
import { sourceRootEnvKey } from '../../vite/readSource'
import { MP103_FIXTURE } from '../../pilot-fixture'

const pkg = path.resolve(__dirname, '../..')
const samples = JSON.parse(fs.readFileSync(path.join(pkg, 'tests/fixtures/agent-interface/samples.json'), 'utf8')) as Record<string, Record<string, unknown>>
const project = 'media-web-player'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-r29-contract-'))
const modelRoot = path.join(tmp, 'model')
const src = path.join(tmp, 'src')
const P = path.join(modelRoot, project)
const envKey = sourceRootEnvKey(project)
const prevEnv = process.env[envKey]
afterAll(() => {
  if (prevEnv === undefined) delete process.env[envKey]
  else process.env[envKey] = prevEnv
  fs.rmSync(tmp, { recursive: true, force: true })
})

const keys = (x: unknown) => Object.keys(x as object).filter(k => !k.startsWith('$comment'))
const put = (base: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true })
  fs.writeFileSync(path.join(base, rel), text)
}

const PARA = '页面只追加人拥有的文件。'
const C1 = '界面只看问说认可'

let svc: ReturnType<typeof createService>
beforeAll(() => {
  if (!MP103_FIXTURE) return
  fs.cpSync(path.join(pkg, 'tests/fixtures/frozen/2026-12-01', project), P, { recursive: true })
  put(src, 'docs/adr/0019.md', `# ADR-0019\n\n## 决策\n\n${PARA}\n`)
  put(P, 'principles/goals.yaml', 'goals:\n  - { id: GO1, name: 感知, text: 看懂 }\n')
  put(
    P,
    'principles/principles.yaml',
    "sources:\n  docs:\n    - { doc: docs/adr/0019.md, fate: source }\n    - { doc: docs/03-architecture.md, fate: replaced, replacedBy: ['0019-1'], note: 模块表退役 }\nthemes:\n  - { id: ownership, name: 谁拥有什么 }\nprinciples:\n  - { id: SP1, name: 心智模型优先, text: 先看懂, for: [GO1] }\n",
  )
  put(
    P,
    'principles/conclusions/ownership.yaml',
    `conclusions:
  - id: 0019-1
    name: 界面只看
    theme: ownership
    source: [{ doc: docs/adr/0019.md, heading: [决策], para: 1, fp: ${anchorFingerprint(PARA)}, conclusionFp: ${anchorFingerprint(C1)} }]
    versions:
      - { v: 1, text: ${C1}, basedOn: [SP1], state: current, at: '2026-12-01' }
`,
  )
  // 模块 kit 的边界落实 0019-1（M35）
  const kit = path.join(P, 'modules/kit.yaml')
  fs.writeFileSync(
    kit,
    fs.readFileSync(kit, 'utf8').replace('  - id: kit\n    name: 播放器 Kit\n', "  - id: kit\n    name: 播放器 Kit\n    conclusions: ['0019-1']\n"),
  )
  process.env[envKey] = src
  svc = createService({ root: pkg, client: 'cli', env: { ...process.env, ARCH_MODEL_ROOT: modelRoot } })
})

const covers = (sample: string, doc: Record<string, unknown>, skip: string[] = []) => {
  for (const k of keys(samples[sample]).filter(k => !skip.includes(k))) expect(doc, `${sample}.${k}`).toHaveProperty(k)
}

describe.skipIf(!MP103_FIXTURE)('r29 真实输出覆盖样例的字段', () => {
  it('principles（AP-70）', () => {
    const o = principlesOut(svc, { project })
    expect(o.exit).toBe(0)
    covers('r29Principles', o.doc)
    expect(o.doc).toMatchObject({ kind: 'arch.principles', tool: 'arch 0099/1' })
    // AN-6：来源登记带出 fate 与 replacedBy（界面「已由结构取代」读它）
    expect(o.doc.sources).toContainEqual({ doc: 'docs/03-architecture.md', fate: 'replaced', replacedBy: ['0019-1'], note: '模块表退役' })
  })
  it('conclusion（AP-70）：落点与来源', () => {
    const o = conclusionOut(svc, { project, id: '0019·1' })
    expect(o.exit).toBe(0)
    covers('r29Conclusion', o.doc)
    expect(o.doc).toMatchObject({ id: '0019-1', label: '0019·1', status: 'current' })
    expect((o.doc.landings as { ref: string }[]).map(l => l.ref)).toContain('m:kit')
    expect(conclusionOut(svc, { project, id: '9999-1' }).exit).toBe(2)
    // R-01：--version 出口按这一版的状态（CLI、MCP、/api/conclusion 同一个函数）
    expect(conclusionOut(svc, { project, id: '0019-1', version: '1' }).doc).toMatchObject({ status: 'current', versions: [{ v: 1 }] })
  })
  it('trace up / down（AP-71）', () => {
    const up = traceOut(svc, { project, dir: 'up', anchor: 'm:kit' })
    expect(up.exit).toBe(0)
    covers('r29TraceUp', up.doc)
    expect(up.doc.unrooted).toBe(false)
    const down = traceOut(svc, { project, dir: 'down', anchor: 'pr:SP1' })
    expect(down.exit).toBe(0)
    covers('r29TraceDown', down.doc)
    expect(down.doc.conclusions).toContain('0019-1')
  })
  it('history（AP-72）：给锚点时带 anchor', () => {
    const o = historyOut(svc, { project, anchor: 'cl:0019-1' })
    expect(o.exit).toBe(0)
    covers('r29History', o.doc)
  })
  it('anchor locate（AN-7）：带出这篇的来源登记', () => {
    const o = anchorLocateOut(svc, { project, anchor: 'docs/adr/0019.md#决策' })
    expect(o.exit).toBe(0)
    expect(o.doc).toMatchObject({ anchor: 'sd:docs/adr/0019.md#ADR-0019 › 决策~1', source: { doc: 'docs/adr/0019.md', fate: 'source' } })
  })
  it('anchor check（AN-7）：一致', () => {
    const o = anchorCheckOut(svc, { project })
    expect(o.exit).toBe(0)
    covers('r29AnchorCheck', o.doc)
    expect(o.doc.summary).toMatchObject({ ok: 1, drift: 0, docBehind: 0, missing: 0 })
  })
  it('say-context（AP-75）：新设计的改动与决定', async () => {
    const created = await runWriteCommand(svc, 'design.new', { project, id: 'r29-say', name: '说一说', mount: 'pipeline.latency' }, 'cli')
    expect(created.exit).toBe(0)
    const w = await runWriteCommand(
      svc,
      'sketch.write',
      {
        project,
        design: 'r29-say',
        ops: [{ op: 'edit', sketch: 'pipeline.latency', edit: { op: 'addModule', parent: 'pipeline.latency', name: '门控', id: 'gate' } }],
      },
      'cli',
    )
    expect(w.exit).toBe(0)
    const o = sayContextOut(svc, { project, design: 'r29-say' })
    expect(o.exit).toBe(0)
    covers('r29SayContext', o.doc)
    expect(o.doc.noDecision).toContain('added:module:pipeline.latency.gate')
  }, 60_000)
})

describe.skipIf(!MP103_FIXTURE)('HTTP 路由与命令行同一份文档（AP-1）', () => {
  const get = (url: string) =>
    new Promise<{ status: number; body: Record<string, unknown> } | null>(resolve => {
      const res = {
        statusCode: 200,
        setHeader() {},
        end(text: string) {
          resolve({ status: this.statusCode, body: JSON.parse(text) as Record<string, unknown> })
        },
      }
      principlesRoutes(() => Promise.resolve(svc))({ url, method: 'GET' } as IncomingMessage, res as unknown as ServerResponse, () => resolve(null))
    })
  const strip = (d: Record<string, unknown>) => ({ ...d, generatedAt: '*' })

  it('/api/principles 与 /api/conclusion', async () => {
    const r = await get(`/api/principles?project=${project}`)
    expect(r?.status).toBe(200)
    expect(strip(r!.body)).toEqual(strip(principlesOut(svc, { project }).doc))
    const c = await get(`/api/conclusion?project=${project}&id=0019-1`)
    expect(strip(c!.body)).toEqual(strip(conclusionOut(svc, { project, id: '0019-1' }).doc))
  })
  it('R-07 design 参数不合法或不存在 → 400，不读模型目录外的 notes.yaml', async () => {
    for (const url of [
      `/api/principles?project=${project}&design=../../x`,
      `/api/conclusion?project=${project}&id=0019-1&design=..%2F..%2Fx`,
      `/api/say/context?project=${project}&design=nope`,
    ]) {
      const r = await get(url)
      expect(r!.status, url).toBe(400)
      expect(r!.body).toMatchObject({ error: { code: 'design' } })
    }
  })
  it('认不出的锚点 → 4xx；别的路径交给下一个', async () => {
    const bad = await get(`/api/trace?project=${project}&dir=up&anchor=zz`)
    expect(bad!.status).toBeGreaterThanOrEqual(400)
    expect(await get('/api/other')).toBeNull()
  })
})

describe.skipIf(!MP103_FIXTURE)('R-13 页面拿 /api/anchors 的结果喂返工清单；R-18 原则类件带 owner', () => {
  it('来源改了：路由文档经 anchorCheckOf 进 reworkList，与命令行 arch issues 的锚点件一致；件带 owner cl:', async () => {
    put(src, 'docs/adr/0019.md', `# ADR-0019\n\n## 决策\n\n${PARA}另加一句。\n`)
    const fresh = createService({ root: pkg, client: 'cli', env: { ...process.env, ARCH_MODEL_ROOT: modelRoot } })
    const r = await new Promise<Record<string, unknown>>(resolve => {
      const res = { statusCode: 200, setHeader() {}, end: (t: string) => resolve(JSON.parse(t) as Record<string, unknown>) }
      principlesRoutes(() => Promise.resolve(fresh))(
        { url: `/api/anchors?project=${project}`, method: 'GET' } as IncomingMessage,
        res as unknown as ServerResponse,
        () => {},
      )
    })
    expect(r.unreadable).toEqual([])
    const index = principlesCtx(fresh, project).index
    const page = reworkList({ index, issues: [], anchors: anchorCheckOf(r as never) }).items.filter(i => i.code.startsWith('anchor.'))
    const cli = fresh.issues(project, 'principle').list.items.filter(i => i.code.startsWith('anchor.'))
    expect(page.map(i => i.id)).toEqual(['anchor.drift:cl:0019-1:0'])
    expect(page).toEqual(cli)
    expect(page[0]).toMatchObject({ owner: 'cl:0019-1', target: {} })
  })
})
