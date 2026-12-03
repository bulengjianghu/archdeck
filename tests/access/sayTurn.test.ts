/**
 * 说一说的接入（AP-74、AP-85、AP-86、SY-9、SY-33、SY-34；规格 §15.2）：页面回合 say 的校验与上下文包、不落设计转录；个人记录与 /me 端点（只本机）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createAgentRunner, type DialogueEvent } from '../../vite/agentProcess'
import { anchorKnown, startTurn, type TurnBody } from '../../vite/agentTurn'
import { appendPersonal, lastVisit, personalFile, readPersonal } from '../../vite/personalStore'
import { isCrossSite, isLocalHost, isLoopback, sayRoutes } from '../../vite/sayRoutes'

const ROOT = path.resolve(import.meta.dirname, '../..')
const FAKE = path.join(ROOT, 'scripts/agent/fake-agent.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-say-'))
const modelRoot = path.join(tmp, 'model')
const P = path.join(modelRoot, 'p')
const HOME = path.join(tmp, 'home')
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

function write(rel: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}
beforeEach(() => {
  fs.rmSync(P, { recursive: true, force: true })
  write('system.yaml', 'system: { id: p, name: P }\n')
  write('modules/m.yaml', 'modules:\n  - { id: m, name: 模块 }\n')
  write('designs/d1/design.yaml', 'design:\n  name: D1\n  status: draft\n')
})

function turn(body: Record<string, unknown>, sayContext?: (p: string, d: string) => Promise<unknown>) {
  const dump = path.join(tmp, `pack-${Math.random().toString(36).slice(2)}.json`)
  process.env.FAKE_AGENT_DUMP = dump
  return new Promise<{ events: DialogueEvent[]; pack: Record<string, unknown> }>((resolve, reject) => {
    const events: DialogueEvent[] = []
    const runner = createAgentRunner(
      { command: process.execPath, args: [FAKE, '--dir', path.join(ROOT, 'scripts/agent/scripts')], protocol: 'thin', input: 'json', timeoutMs: 10_000 },
      (_p, e) => {
        events.push(e)
        if (e.type !== 'text')
          setTimeout(() => {
            delete process.env.FAKE_AGENT_DUMP
            resolve({ events, pack: JSON.parse(fs.readFileSync(dump, 'utf8')) })
          }, 30)
      },
    )
    startTurn({ modelRoot, root: tmp, runner, ...(sayContext ? { sayContext } : {}) }, 'p', {
      session: 's',
      turn: `t${Math.random().toString(36).slice(2, 6)}`,
      ...body,
    }).then(r => (r.ok ? undefined : reject(new Error(r.error))), reject)
  })
}

describe('AP-74 / AP-85 页面回合 say', () => {
  it('说完给说一说块；上下文包只带 say 段（say-context、这一轮、上一轮回应），不带设计记录；不落设计的对话转录（SY-9）', async () => {
    const prev = {
      round: 1,
      coverage: { ok: true, missing: [] },
      consistency: { ok: true, conflicts: [] },
      elevation: { ok: false, suggest: [] },
      focus: [],
      undecided: [],
      done: false,
    }
    const { events, pack } = await turn(
      { mode: 'say', anchor: { kind: 'module', module: 'm' }, text: '我说说', design: 'd1', say: { purpose: 'approve', round: 2, previous: prev } },
      async (_p, d) => ({ design: d, changes: [] }),
    )
    const doneEv = events.find(e => e.type === 'done')
    expect(doneEv?.type === 'done' && doneEv.blocks[0].kind).toBe('say')
    expect(pack.say).toMatchObject({
      purpose: 'approve',
      round: 2,
      design: 'd1',
      context: { design: 'd1', changes: [] },
      previous: { elevation: { ok: false } },
    })
    expect(pack.memory).toBeNull()
    expect(pack.explain).toBeUndefined()
    expect(fs.existsSync(path.join(P, 'designs/d1/dialogue/transcript.jsonl'))).toBe(false)
  })
  it('校验：缺 say 段、认可前不带设计、带图片、超长 → 400', async () => {
    const ctx = { modelRoot, root: tmp, runner: createAgentRunner({ command: 'false', args: [], protocol: 'thin', input: 'json', timeoutMs: 1000 }, () => {}) }
    const base = { session: 's', turn: 't', mode: 'say', anchor: { kind: 'system' }, text: 'x' }
    expect(await startTurn(ctx, 'p', base)).toMatchObject({ ok: false, status: 400 })
    expect(await startTurn(ctx, 'p', { ...base, say: { purpose: 'approve', round: 1 } })).toMatchObject({ ok: false, error: '认可前说一说要带设计' })
    expect(
      await startTurn(ctx, 'p', {
        ...base,
        say: { purpose: 'any', round: 1 },
        images: [{ name: 'a', type: 'image/png', dataUrl: 'data:image/png;base64,AA==' }],
      }),
    ).toMatchObject({
      ok: false,
      error: '说一说不收图片',
    })
    expect(await startTurn(ctx, 'p', { ...base, text: 'x'.repeat(2001), say: { purpose: 'any', round: 1 } })).toMatchObject({ ok: false, status: 400 })
  })

  it('验收 B1：锚到本设计时，草图根 root 与草图里新建的模块放行；别的设计的草图、没带设计、问一问不带草图仍 400', async () => {
    const index = { rootId: 'p', modules: new Set(['m']) }
    const sketch = {
      design: 'd1',
      mount: 'root',
      current: { id: 'd1', mount: 'root', modules: [{ id: 'm.new', name: '新' }] },
      others: [{ mount: 'm', modules: [{ id: 'm.other', name: '另' }] }],
      baseline: { modules: [], relations: [] },
      changes: [],
    }
    const say = (module: string, extra: Partial<TurnBody> = {}) =>
      ({
        session: 's',
        turn: 't',
        mode: 'say',
        anchor: { kind: 'module', module },
        text: 'x',
        design: 'd1',
        say: { purpose: 'approve', round: 1 },
        ...extra,
      }) as TurnBody
    expect(anchorKnown(index, say('m'))).toBe(true)
    expect(anchorKnown(index, say('root'))).toBe(true)
    expect(anchorKnown(index, say('m.new', { sketch: sketch as never }))).toBe(true)
    expect(anchorKnown(index, say('m.other', { sketch: sketch as never }))).toBe(true)
    expect(anchorKnown(index, say('m.new'))).toBe(false)
    expect(anchorKnown(index, say('m.new', { sketch: { ...sketch, design: 'd2' } as never }))).toBe(false)
    expect(anchorKnown(index, say('root', { design: undefined, say: { purpose: 'any', round: 1 } }))).toBe(false)
    expect(anchorKnown(index, { ...say('ghost'), mode: 'ask', design: undefined })).toBe(false)
    // 端到端：草图根经 startTurn 不再回「模块不存在：root」
    const ctx = { modelRoot, root: tmp, runner: createAgentRunner({ command: 'false', args: [], protocol: 'thin', input: 'json', timeoutMs: 1000 }, () => {}) }
    expect(await startTurn(ctx, 'p', say('ghost'))).toMatchObject({ ok: false, error: '模块不存在：ghost' })
    expect(await startTurn(ctx, 'p', say('root'))).toMatchObject({ ok: true })
  })
})

describe('SY-9 / SY-33 个人记录', () => {
  it('只追加、按种类读、坏行跳过；来访取最后一条；项目名不合法拒', () => {
    appendPersonal('p', { kind: 'visit', at: '2026-11-22T00:00:00Z' }, HOME)
    appendPersonal('p', { kind: 'say', text: '一' }, HOME)
    fs.appendFileSync(personalFile('p', HOME), '不是 JSON\n')
    appendPersonal('p', { kind: 'visit', at: '2026-12-01T00:00:00Z' }, HOME)
    expect(readPersonal('p', { kind: 'say' }, HOME)).toMatchObject([{ kind: 'say', text: '一' }])
    expect(lastVisit('p', HOME)).toBe('2026-12-01T00:00:00Z')
    expect(() => appendPersonal('p', { kind: 'nope' as 'say' }, HOME)).toThrow()
    expect(() => personalFile('../x', HOME)).toThrow()
  })
})

describe('SY-34 /me 端点只本机', () => {
  function call(method: string, url: string, body?: unknown, addr = '127.0.0.1', headers: Record<string, string> = {}) {
    return new Promise<{ status: number; data: Record<string, unknown> }>((resolve, reject) => {
      const listeners: Record<string, ((c?: Buffer) => void)[]> = {}
      const req = {
        method,
        url,
        headers: { host: 'localhost', 'content-type': 'application/json', ...headers },
        socket: { remoteAddress: addr },
        on: (ev: string, cb: (c?: Buffer) => void) => ((listeners[ev] ??= []).push(cb), req),
        destroy: () => {},
      } as unknown as IncomingMessage
      const res = {
        statusCode: 200,
        setHeader: () => {},
        end: (s: string) => resolve({ status: res.statusCode, data: JSON.parse(s) }),
      } as unknown as ServerResponse & { statusCode: number }
      sayRoutes({ home: () => path.join(tmp, 'routes') })(req, res, () => reject(new Error('next')))
      if (method === 'POST') {
        listeners.data?.forEach(cb => cb(Buffer.from(JSON.stringify(body ?? {}))))
        listeners.end?.forEach(cb => cb())
      }
    })
  }
  it('回环地址判断', () => {
    expect([isLoopback('127.0.0.1'), isLoopback('::1'), isLoopback('::ffff:127.0.0.1'), isLoopback('192.168.1.2'), isLoopback(undefined)]).toEqual([
      true,
      true,
      true,
      false,
      false,
    ])
  })
  it('非本机 403；来访返回上一次；写一条再读回；不收 visit 与未知种类', async () => {
    expect((await call('GET', '/me/p/records', undefined, '10.0.0.2')).status).toBe(403)
    expect((await call('POST', '/me/p/visit')).data).toEqual({ previous: null })
    expect((await call('POST', '/me/p/visit')).data.previous).toBeTypeOf('string')
    expect((await call('POST', '/me/p/records', { kind: 'predict', hit: ['a'] })).status).toBe(200)
    expect((await call('GET', '/me/p/records?kind=predict')).data.records).toMatchObject([{ kind: 'predict', hit: ['a'] }])
    expect((await call('POST', '/me/p/records', { kind: 'visit' })).status).toBe(400)
    expect((await call('GET', '/me/p/records?kind=bad')).status).toBe(400)
  })
  it('R-12：Host 只放行本机名（挡 DNS 重绑定）；Sec-Fetch-Site 跨站与 Origin: null 回 403', async () => {
    expect(['localhost', 'localhost:5845', 'app.localhost:5845', '127.0.0.1:5845', '[::1]:5845'].map(isLocalHost)).toEqual([true, true, true, true, true])
    expect(['evil.example:5845', '127.0.0.1.evil.example', 'localhost.evil.example', '', undefined].map(isLocalHost)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ])
    expect((await call('GET', '/me/p/records', undefined, '127.0.0.1', { host: 'evil.example:5845' })).status).toBe(403)
    expect((await call('GET', '/me/p/records', undefined, '127.0.0.1', { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await call('GET', '/me/p/records', undefined, '127.0.0.1', { 'sec-fetch-site': 'same-site' })).status).toBe(403)
    expect((await call('GET', '/me/p/records', undefined, '127.0.0.1', { origin: 'null' })).status).toBe(403)
    expect((await call('GET', '/me/p/records', undefined, '127.0.0.1', { origin: 'http://evil.example' })).status).toBe(403)
    expect((await call('GET', '/me/p/records', undefined, '127.0.0.1', { 'sec-fetch-site': 'same-origin', origin: 'http://localhost' })).status).toBe(200)
    expect((await call('GET', '/me/p/records', undefined, '127.0.0.1', { 'sec-fetch-site': 'none' })).status).toBe(200)
    expect(isCrossSite({ host: 'localhost' })).toBe(false)
  })
})
