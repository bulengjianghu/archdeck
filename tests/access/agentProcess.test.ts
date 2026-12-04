/**
 * agent 子进程管理（T1.1，DA-11，DL-18；ADR-0105 后端改 GLM）：一律用假 agent 替身——正常一轮、超时视同停止、停止后无残留进程、崩溃出错误事件、坏块只丢自己（DA-12）；
 * 外加缺省后端（GLM 包装进程）的形状、「不传密钥」与按模式的配置。
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentConfigFromEnv, agentSettings, createAgentRunner, safeEnv, type AgentConfig, type DialogueEvent } from '../../vite/agentProcess'

const ROOT = path.resolve(import.meta.dirname, '../..')
const FAKE = path.join(ROOT, 'scripts/agent/fake-agent.mjs')
const GLM = path.join(ROOT, 'scripts/agent/glm-agent.mjs')
const script = (name: string) => path.join(ROOT, 'scripts/agent/scripts', `${name}.json`)

const config = (name: string, timeoutMs = 10_000): AgentConfig => ({
  command: process.execPath,
  args: [FAKE, '--script', script(name)],
  timeoutMs,
})

function runTurn(cfg: AgentConfig, opts: { stopAfter?: number } = {}) {
  const events: DialogueEvent[] = []
  let pid: number | null = null
  return new Promise<{ events: DialogueEvent[]; pid: number | null }>(resolve => {
    const runner = createAgentRunner(cfg, (_p, e) => {
      events.push(e)
      if (e.type !== 'text') setTimeout(() => resolve({ events, pid }), 50)
    })
    const r = runner.start({
      project: 'p',
      session: 's',
      turn: 't1',
      pack: { anchor: { kind: 'module', module: 'm' }, request: { mode: 'ask', text: '?' } },
      promptText: '',
      cwd: ROOT,
    })
    expect(r.ok).toBe(true)
    pid = runner.pid('p')
    if (opts.stopAfter) setTimeout(() => runner.stop('p', 't1'), opts.stopAfter)
  })
}

const alive = (pid: number | null) => {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('子进程一轮（假 agent）', () => {
  it('正常一轮：文本片段随到随推，结构化块攒到 done 一次交出', async () => {
    const { events } = await runTurn(config('normal'))
    expect(events.map(e => e.type)).toEqual(['text', 'done'])
    const done = events[1]
    expect(done.type === 'done' && done.blocks.map(b => b.kind)).toEqual(['answer'])
  })

  it('超时视同停止：推 stopped（timeout），子进程被终止', async () => {
    const { events, pid } = await runTurn(config('timeout', 300))
    expect(events.at(-1)).toEqual({ turn: 't1', type: 'stopped', reason: 'timeout' })
    await new Promise(r => setTimeout(r, 100))
    expect(alive(pid)).toBe(false)
  })

  it('停止后无残留进程：推 stopped（stopped），这一轮没有 done、没有块', async () => {
    const { events, pid } = await runTurn(config('timeout'), { stopAfter: 300 })
    expect(events.map(e => e.type)).toEqual(['text', 'stopped'])
    expect(events.at(-1)).toMatchObject({ reason: 'stopped' })
    await new Promise(r => setTimeout(r, 100))
    expect(alive(pid)).toBe(false)
  })

  it('崩溃出错误事件：非零退出码与 stderr 最后一行进消息', async () => {
    const { events } = await runTurn(config('crash'))
    const e = events.at(-1)!
    expect(e.type).toBe('error')
    expect(e.type === 'error' && e.message).toMatch(/退出码 3.*崩溃/)
  })

  it('DA-12：坏块只丢自己——不合法的块换成 invalid（原因 + 原文），说完照常交出', async () => {
    const { events } = await runTurn(config('invalid'))
    const done = events.at(-1)!
    expect(done.type).toBe('done')
    expect(done.type === 'done' && done.blocks).toEqual([
      { kind: 'invalid', of: 'answer', error: expect.stringContaining('text'), raw: expect.stringContaining('"answer"') },
    ])
  })

  it('DA-12、DL-53：一轮里合法的问答卡、转义写错的图（兜底修好）、原样 SVG 段的图照常；坏的梳理卡与不是协议的行各记一块 invalid', async () => {
    const { events } = await runTurn(config('partial'))
    const done = events.at(-1)!
    expect(done.type).toBe('done')
    const blocks = done.type === 'done' ? done.blocks : []
    expect(blocks.map(b => (b.kind === 'invalid' ? `invalid:${b.of ?? '-'}` : b.kind))).toEqual(['answer', 'diagram', 'diagram', 'invalid:digest', 'invalid:-'])
    // 不在表里的引用字段不收，abstraction 收
    expect(blocks[0].kind === 'answer' && blocks[0].parts[0].cites?.map(c => c.field)).toEqual(['abstraction'])
    expect(blocks[1].kind === 'diagram' && blocks[1].svg).toContain('y1="80"')
    expect(blocks[2].kind === 'diagram' && blocks[2].svg).toMatch(/^<svg[\s\S]*<rect[\s\S]*<\/svg>$/)
    // 原样 SVG 段不当文本片段推给页面
    expect(events.filter(e => e.type === 'text').map(e => e.type === 'text' && e.text)).toEqual(['一块坏不丢整轮……'])
  })

  it('一个对话会话同时只有一轮，不同会话（页面）互不阻塞；停止只停给定的那一轮', async () => {
    const runner = createAgentRunner(config('timeout'), () => {})
    const base = { project: 'p', pack: {}, promptText: '', cwd: ROOT }
    expect(runner.start({ ...base, session: 'a', turn: 'a-1' }).ok).toBe(true)
    expect(runner.start({ ...base, session: 'a', turn: 'a-2' })).toMatchObject({ ok: false })
    expect(runner.start({ ...base, session: 'b', turn: 'b-1' }).ok).toBe(true)
    expect(runner.stop('p', 'nope')).toBe(false)
    expect(runner.running('p').sort()).toEqual(['a-1', 'b-1'])
    expect(runner.stop('p', 'a-1')).toBe(true)
    expect(runner.running('p')).toEqual(['b-1'])
    runner.stopAll()
    expect(runner.running('p')).toEqual([])
  })

  it('停止先于这一轮起子进程到达（服务端还在读描述）：这一轮来起时按「已停止」结束、不起子进程，同一会话的下一轮照常', async () => {
    const events: DialogueEvent[] = []
    const settled: DialogueEvent[] = []
    const runner = createAgentRunner(config('timeout'), (_p, e) => events.push(e))
    const base = { project: 'p', session: 'a', pack: {}, promptText: '', cwd: ROOT }
    expect(runner.stop('p', 'a-1')).toBe(false)
    expect(runner.start({ ...base, turn: 'a-1', settled: e => settled.push(e) }).ok).toBe(true)
    expect(events).toEqual([{ turn: 'a-1', type: 'stopped', reason: 'stopped' }])
    expect(settled).toEqual(events)
    expect(runner.running('p')).toEqual([])
    expect(runner.pid('p')).toBeNull()
    // 先到的停止只作用一次
    expect(runner.start({ ...base, turn: 'a-2' }).ok).toBe(true)
    expect(runner.running('p')).toEqual(['a-2'])
    runner.stopAll()
  })
})

describe('配置与边界', () => {
  it('缺省后端 = GLM 包装进程（scripts/agent/glm-agent.mjs，node 直起）；ARCH_AGENT_COMMAND 换成别的命令', () => {
    const c = agentConfigFromEnv({}, ROOT)
    expect(c.command).toBe('node')
    expect(c.args).toEqual([GLM])
    expect(c.timeoutMs).toBe(180_000)
    const fake = agentConfigFromEnv({ ARCH_AGENT_COMMAND: JSON.stringify(['node', 'scripts/agent/fake-agent.mjs']), ARCH_AGENT_TIMEOUT_MS: '500' }, ROOT)
    expect(fake).toMatchObject({ command: 'node', args: [FAKE], timeoutMs: 500 })
  })

  it('不传密钥：像密钥、令牌、口令的环境变量都去掉，PATH 与 HOME 留着（GLM 的密钥由包装进程从本机文件读）', () => {
    const env = safeEnv({ PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'x', GITHUB_TOKEN: 'y', DB_PASSWORD: 'z', AWS_SECRET_ACCESS_KEY: 'w' })
    expect(Object.keys(env).sort()).toEqual(['HOME', 'PATH'])
  })
})

describe('DL-59 按模式配置模型与推理强度', () => {
  it('环境变量：全部模式的缺省 + 单个模式覆盖；强度不在表里的忽略；缺省档为空（继承本机 GLM 缺省）', () => {
    const cfg = agentConfigFromEnv(
      {
        ARCH_AGENT_MODEL: 'glm-5.3',
        ARCH_AGENT_EFFORT: 'medium',
        ARCH_AGENT_MODEL_EDIT: 'glm-5.3-flash',
        ARCH_AGENT_EFFORT_ASK: 'turbo',
        ARCH_AGENT_EFFORT_RENARRATE: 'high',
      },
      ROOT,
    )
    expect(cfg.profiles).toEqual({
      ask: { model: 'glm-5.3', effort: 'medium' },
      edit: { model: 'glm-5.3-flash', effort: 'medium' },
      renarrate: { model: 'glm-5.3', effort: 'high' },
      say: { model: 'glm-5.3', effort: 'medium' },
    })
    expect(agentConfigFromEnv({}, ROOT).profiles).toEqual({ ask: {}, edit: {}, renarrate: {}, say: {} })
    expect(agentConfigFromEnv({ ARCH_AGENT_COMMAND: '["node","x"]', ARCH_AGENT_EFFORT: 'low' }, ROOT).profiles?.ask).toEqual({ effort: 'low' })
  })

  it('「说完」报这一轮配置的模型与强度；没配的为空（薄协议不回报模型）', async () => {
    const done = (mode: 'ask' | 'edit') =>
      new Promise<DialogueEvent>(resolve => {
        const cfg: AgentConfig = {
          command: process.execPath,
          args: [FAKE, '--script', script('normal')],
          timeoutMs: 10_000,
          profiles: { ask: {}, edit: { model: 'glm-5.3', effort: 'high' }, renarrate: {}, say: {} },
        }
        const runner = createAgentRunner(cfg, (_p, e) => e.type !== 'text' && resolve(e))
        runner.start({ project: 'p', session: mode, turn: `t-${mode}`, mode, pack: {}, promptText: '?', cwd: ROOT })
      })
    const edit = await done('edit')
    expect(edit.type === 'done' && edit.agent).toEqual({ model: 'glm-5.3', effort: 'high' })
    const ask = await done('ask')
    expect(ask.type === 'done' && ask.agent).toBeUndefined()
  })

  it('页面显示用的设置：各模式的配置 + 本机 GLM 缺省档（env 全局配了用配置的，没配 glm-5.3-flash · high）', () => {
    const cfg = agentConfigFromEnv({ ARCH_AGENT_EFFORT_EDIT: 'max' }, ROOT)
    expect(agentSettings(cfg, {})).toEqual({
      modes: { ask: {}, edit: { effort: 'max' }, renarrate: {}, say: {} },
      local: { model: 'glm-5.3-flash', effort: 'high' },
    })
    expect(agentSettings(cfg, { ARCH_AGENT_MODEL: 'glm-5.3', ARCH_AGENT_EFFORT: 'medium' }).local).toEqual({ model: 'glm-5.3', effort: 'medium' })
  })
})
