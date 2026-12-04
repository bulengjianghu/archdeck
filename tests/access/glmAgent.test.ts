/**
 * GLM 对话后端（ADR-0105）：包装进程 scripts/agent/glm-agent.mjs 的契约——本地 http 桩冒充 BigModel 的 Anthropic 兼容端点（SSE），
 * 验证：模型文本里 { 开头的行原样透传为薄协议、散文行包成文本片段、thinking 增量跳过、流结束给 done、
 * 请求体带模型与 thinking 预算（强度映射）、密钥从文件读、缺密钥中文报错、带图请求在端点拒收时去图重试。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const GLM = path.resolve(import.meta.dirname, '../../scripts/agent/glm-agent.mjs')

/** SSE 桩：收到请求记下请求体，按剧本回放事件；剧本（steps）为 [{thinking?}, {text}, {stop?}, {error?}] */
interface Captured {
  body: Record<string, unknown>
  auth: string | null
  count: number
}
const startStub = (steps: string[], onBody?: (body: Record<string, unknown>) => void) => {
  const captured: Captured = { body: {}, auth: null, count: 0 }
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c: Buffer) => (raw += c))
    req.on('end', () => {
      captured.count++
      captured.auth = req.headers.authorization ?? null
      captured.body = JSON.parse(raw) as Record<string, unknown>
      onBody?.(captured.body)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const sse = (o: object) => `event: x\ndata: ${JSON.stringify(o)}\n\n`
      for (const s of steps) res.write(s === 'STOP' ? sse({ type: 'message_stop' }) : s === 'ERR' ? sse({ type: 'error', error: { message: 'boom' } }) : sse({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: s } }))
      res.end()
    })
  })
  return { server, captured, listen: async () => new Promise<number>(r => server.listen(0, '127.0.0.1', () => r((server.address() as { port: number }).port))), close: () => server.close() }
}

/** 起包装进程：喂上下文包，收 stdout 行与退出码 */
function run(env: NodeJS.ProcessEnv, pack: object) {
  const lines: string[] = []
  let stderr = ''
  let code: number | null = null
  return new Promise<{ lines: string[]; stderr: string; code: number | null }>(resolve => {
    const child = spawn(process.execPath, [GLM], { env, stdio: ['pipe', 'pipe', 'pipe'] })
    child.stdout!.setEncoding('utf8')
    child.stdout!.on('data', c => {
      for (const l of c.split('\n')) if (l.trim()) lines.push(l)
    })
    child.stderr!.setEncoding('utf8')
    child.stderr!.on('data', c => (stderr += c))
    child.on('close', c => {
      code = c
      resolve({ lines, stderr, code })
    })
    child.stdin!.end(JSON.stringify(pack))
  })
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-glm-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('glm-agent 包装进程（ADR-0105）', () => {
  it('模型文本按行翻译：{ 开头原样透传、散文包成文本片段、thinking 跳过、结尾 done；请求带模型与 thinking 预算、密钥经文件', async () => {
    const keyFile = path.join(tmp, 'k')
    fs.writeFileSync(keyFile, 'test-key-123')
    const stub = startStub(['第一行\n', '第二行{"type":"text","text":"x"}还有\n', '{"type":"block","block":{"kind":"answer","parts":[{"text":"y"}]}}\n', 'STOP'])
    const port = await stub.listen()
    const { lines, code } = await run(
      { ARCH_GLM_KEY_FILE: keyFile, ARCH_GLM_BASE_URL: `http://127.0.0.1:${port}`, ARCH_AGENT_MODEL: 'glm-5.3-flash', ARCH_AGENT_EFFORT: 'high' },
      { request: { mode: 'ask', text: '？' }, output: ['只输出 JSON 行'], boundaries: ['只读：不写任何文件'] },
    )
    stub.close()
    expect(code).toBe(0)
    // 第一行整行是散文（{ 在行中）→ 文本片段；JSON 行原样透传；done 收尾
    expect(lines[0]).toBe(JSON.stringify({ type: 'text', text: '第一行\n' }))
    expect(lines[1]).toBe(JSON.stringify({ type: 'text', text: '第二行{"type":"text","text":"x"}还有\n' }))
    expect(lines[2]).toBe('{"type":"block","block":{"kind":"answer","parts":[{"text":"y"}]}}')
    expect(lines.at(-1)).toBe('{"type":"done"}')
    expect(stub.captured.body).toMatchObject({ model: 'glm-5.3-flash', thinking: { type: 'enabled', budget_tokens: 16384 }, stream: true })
    expect(stub.captured.body.system).toContain('只读：不写任何文件')
    expect(stub.captured.auth).toBe('Bearer test-key-123')
  })

  it('强度映射：xhigh → 预算 32768；模式覆盖全局（ARCH_AGENT_EFFORT_SAY）', async () => {
    const keyFile = path.join(tmp, 'k2')
    fs.writeFileSync(keyFile, 'k')
    const stub = startStub(['ok', 'STOP'])
    const port = await stub.listen()
    await run(
      { ARCH_GLM_KEY_FILE: keyFile, ARCH_GLM_BASE_URL: `http://127.0.0.1:${port}`, ARCH_AGENT_EFFORT: 'low', ARCH_AGENT_EFFORT_SAY: 'xhigh' },
      { request: { mode: 'say', text: '？', purpose: 'r', round: 1 } },
    )
    stub.close()
    expect(stub.captured.body.thinking).toEqual({ type: 'enabled', budget_tokens: 32768 })
  })

  it('端点拒收 thinking 字段时去掉重试一次', async () => {
    const keyFile = path.join(tmp, 'k3')
    fs.writeFileSync(keyFile, 'k')
    const server = http.createServer((req, res) => {
      let raw = ''
      req.on('data', (c: Buffer) => (raw += c))
      req.on('end', () => {
        const body = JSON.parse(raw) as { thinking?: unknown }
        if (body.thinking) {
          res.writeHead(400, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'thinking is not supported' } }))
          return
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(`event: x\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '好' }})}\n\n`)
        res.write(`event: x\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`)
        res.end()
      })
    })
    const port = await new Promise<number>(r => server.listen(0, '127.0.0.1', () => r((server.address() as { port: number }).port)))
    const { lines, code } = await run({ ARCH_GLM_KEY_FILE: keyFile, ARCH_GLM_BASE_URL: `http://127.0.0.1:${port}` }, { request: { mode: 'ask', text: '？' } })
    server.close()
    expect(code).toBe(0)
    expect(lines[0]).toBe(JSON.stringify({ type: 'text', text: '好\n' }))
    expect(lines.at(-1)).toBe('{"type":"done"}')
  })

  it('带图请求被 400 且与 image 相关时去图重试，先说明一句', async () => {
    const keyFile = path.join(tmp, 'k4')
    fs.writeFileSync(keyFile, 'k')
    const image = path.join(tmp, 'p.png')
    fs.writeFileSync(image, 'png')
    const bodies: Record<string, unknown>[] = []
    const server = http.createServer((req, res) => {
      let raw = ''
      req.on('data', (c: Buffer) => (raw += c))
      req.on('end', () => {
        const body = JSON.parse(raw) as { messages?: { content?: unknown[] }[] }
        bodies.push(body)
        const hasImage = (body.messages?.[0]?.content ?? []).some((b: { type?: string }) => b.type === 'image')
        if (hasImage) {
          res.writeHead(400, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'image input not supported by this model' } }))
          return
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(`event: x\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '收到' }})}\n\n`)
        res.write(`event: x\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`)
        res.end()
      })
    })
    const port = await new Promise<number>(r => server.listen(0, '127.0.0.1', () => r((server.address() as { port: number }).port)))
    const { lines, code } = await run({ ARCH_GLM_KEY_FILE: keyFile, ARCH_GLM_BASE_URL: `http://127.0.0.1:${port}` }, { request: { mode: 'ask', text: '？' }, images: [{ name: 'p.png', path: image, mediaType: 'image/png' }] })
    server.close()
    expect(code).toBe(0)
    expect(bodies).toHaveLength(2)
    expect(bodies[1].messages && (bodies[1].messages as { content: unknown[] }[])[0].content.some((b: { type?: string }) => b.type === 'image')).toBe(false)
    expect(lines[0]).toContain('已忽略图片')
  })

  it('缺密钥：起请求前就中文报错、退出码 1（不起请求）；流里的 error 事件同样报错退出', async () => {
    // 缺密钥
    const stub = startStub(['x'])
    const port = await stub.listen()
    const noKey = await run({ ARCH_GLM_KEY_FILE: path.join(tmp, 'absent'), ARCH_GLM_BASE_URL: `http://127.0.0.1:${port}`, HOME: tmp }, { request: { mode: 'ask', text: '？' } })
    expect(noKey.code).toBe(1)
    expect(noKey.stderr).toContain('读不到 GLM 密钥')
    expect(stub.captured.count).toBe(0)
    // 流里 error 事件
    const errStub = startStub(['x', 'ERR'])
    const errPort = await errStub.listen()
    const keyFile = path.join(tmp, 'k5')
    fs.writeFileSync(keyFile, 'k')
    const errRun = await run({ ARCH_GLM_KEY_FILE: keyFile, ARCH_GLM_BASE_URL: `http://127.0.0.1:${errPort}` }, { request: { mode: 'ask', text: '？' } })
    errStub.close()
    expect(errRun.code).toBe(1)
    expect(errRun.stderr).toContain('GLM 流里报错')
    stub.close()
  })
})
