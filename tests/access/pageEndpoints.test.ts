/**
 * 页面写端点收窄（第二十八轮 L-UI；规格 §10、ADR-0098 决策 3，PO-3、PO-8、PO-20–PO-24）：开发服务器只留认可类写端点，调写入层，返回 §3 的写入结果并写决定记录。
 * 不起 vite：直接拿插件的 configureServer 装进一个假的 connect，按中间件次序跑请求；描述是 mp103 冻结夹具的临时副本（写不碰 tests/fixtures）。
 */
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { archModelPlugin } from '../../vite/archModelPlugin'
import { MP103_DESIGN, MP103_MODEL_ROOT, MP103_PROJECT } from '../fixtures/mp103'

const modelRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-page-endpoints-'))
fs.cpSync(path.join(MP103_MODEL_ROOT, MP103_PROJECT), path.join(modelRoot, MP103_PROJECT), { recursive: true })
afterAll(() => fs.rmSync(modelRoot, { recursive: true, force: true }))

type Mw = (req: EventEmitter & Record<string, unknown>, res: Record<string, unknown>, next: () => void) => void
const mws: Mw[] = []
const plugin = archModelPlugin({ modelRoot, root: path.resolve(import.meta.dirname, '../..') })
;(plugin.configureServer as (s: unknown) => void)({
  watcher: { add() {}, on() {} },
  ws: { send() {} },
  httpServer: null,
  middlewares: { use: (fn: Mw) => mws.push(fn) },
})

/** 按次序跑中间件；都 next() 时为 404（同 vite 的兜底） */
function call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise(resolve => {
    let k = 0
    const res = {
      statusCode: 200,
      setHeader() {},
      end(text: string) {
        resolve({ status: res.statusCode, body: JSON.parse(text) as Record<string, unknown> })
      },
    }
    const req = Object.assign(new EventEmitter(), {
      url,
      method,
      headers: { host: 'localhost', 'content-type': 'application/json', ...headers },
      destroy() {},
    })
    const next = () => {
      const mw = mws[k++]
      if (!mw) return resolve({ status: 404, body: {} })
      mw(req as never, res as never, next)
    }
    next()
    setTimeout(() => {
      if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)))
      req.emit('end')
    }, 0)
  })
}
const P = MP103_PROJECT
const decisions = async (design?: string) =>
  (await call('GET', `/source/${P}/decisions.json${design ? `?design=${design}` : ''}`)).body.records as {
    action: string
    actor: { kind: string; via: string }
    reason?: string
    result: { outcome: string }
  }[]

describe('PO-3：撤掉的写端点', () => {
  it('草图、设计、记录、目标、图解、提前生效、归档、评审意见、角色都 404，什么都不写；/agent/<P>/outcome 也撤掉', async () => {
    const before = fs.readFileSync(path.join(modelRoot, P, 'designs', MP103_DESIGN, 'design.yaml'), 'utf8')
    for (const url of [
      `/write/${P}/sketch`,
      `/write/${P}/designs`,
      `/write/${P}/designs/${MP103_DESIGN}/sketches`,
      `/write/${P}/designs/${MP103_DESIGN}/sketch`,
      `/write/${P}/designs/${MP103_DESIGN}/notes`,
      `/write/${P}/designs/${MP103_DESIGN}/record`,
      `/write/${P}/designs/${MP103_DESIGN}/goal`,
      `/write/${P}/designs/${MP103_DESIGN}/explainers`,
      `/write/${P}/designs/${MP103_DESIGN}/early`,
      `/write/${P}/archive`,
      `/write/${P}/feedback`,
      `/write/${P}/role`,
      `/agent/${P}/outcome`,
    ])
      expect((await call('POST', url, { design: MP103_DESIGN })).status, url).toBe(404)
    expect(fs.readFileSync(path.join(modelRoot, P, 'designs', MP103_DESIGN, 'design.yaml'), 'utf8')).toBe(before)
  })
})

describe('PO-20（议）：认可类端点的门槛', () => {
  it('缺理由 400（认可偏差、写理由放行、例外、忽略）；状态端点只收认可；跨站 403', async () => {
    expect((await call('POST', `/write/${P}/allow`, { from: 'a', to: 'b' })).status).toBe(400)
    expect((await call('POST', `/write/${P}/ignore`, { pattern: 'x/*' })).status).toBe(400)
    expect((await call('POST', `/write/${P}/accept`, { design: MP103_DESIGN, deviation: 'x' })).status).toBe(400)
    expect((await call('POST', `/write/${P}/designs/${MP103_DESIGN}/waive`, { module: 'm' })).status).toBe(400)
    const w = await call('POST', `/write/${P}/designs/${MP103_DESIGN}/status`, { action: 'withdraw' })
    expect([w.status, w.body.error]).toEqual([400, '页面只能认可设计（回到起草、放弃由智能体带你的原话执行）'])
    expect((await call('POST', `/write/${P}/ignore`, { pattern: 'x/*', reason: 'r' }, { origin: 'http://evil.test' })).status).toBe(403)
  })

  it('忽略带理由：§3 的写入结果（applied），决定记录记人在界面上、带理由', async () => {
    const r = await call('POST', `/write/${P}/ignore`, { pattern: 'zz-e2e/*', reason: '临时目录不归模块' })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ outcome: 'applied' })
    const rec = (await decisions()).find(d => d.action === 'ignore')
    expect(rec).toMatchObject({ actor: { kind: 'human', via: 'ui' }, reason: '临时目录不归模块' })
  })
})

describe('PO-8：own 先预览、确认带 expect', () => {
  it('预览给文件与指纹；expect 与此刻不符整次 rejected（fingerprint），什么都不写；符合时 applied 并写决定记录', async () => {
    const owned = path.join(modelRoot, P, 'governance/owned.json')
    const before = fs.readFileSync(owned, 'utf8')
    const pre = (await call('GET', `/source/${P}/own-preview.json?files=intent/skeleton.yaml`)).body as { files: { path: string; sha1: string | null }[] }
    expect(pre.files).toEqual([{ path: 'intent/skeleton.yaml', sha1: expect.stringMatching(/^[0-9a-f]+$/) }])
    expect((await call('POST', `/write/${P}/own`, { files: ['intent/skeleton.yaml'] })).status).toBe(400)
    const stale = await call('POST', `/write/${P}/own`, { files: ['intent/skeleton.yaml'], expect: { 'intent/skeleton.yaml': 'not-this' } })
    expect(stale.body).toMatchObject({ outcome: 'rejected', rejected: [{ code: 'fingerprint' }] })
    expect(fs.readFileSync(owned, 'utf8')).toBe(before)
    const ok = await call('POST', `/write/${P}/own`, {
      files: ['intent/skeleton.yaml'],
      expect: { 'intent/skeleton.yaml': pre.files[0].sha1 },
      reason: '已核对',
    })
    expect(ok.body.error).toBeUndefined()
    expect(ok.body).toMatchObject({ outcome: 'applied' })
    // 没落的那一次也留了记录（rejected）；落了的这一次带理由
    const owns = (await decisions()).filter(d => d.action === 'own')
    expect(owns.map(d => d.result.outcome)).toEqual(['rejected', 'applied'])
    expect(owns[1]).toMatchObject({ actor: { kind: 'human', via: 'ui' }, reason: '已核对' })
  })
})
