/**
 * agent 子进程管理（T1.1，DA-11，DL-18）：一律用假 agent 替身——正常一轮、超时视同停止、停止后无残留进程、崩溃出错误事件、坏块只丢自己（DA-12）；
 * 外加 claude stream-json 的适配与「不传密钥」。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  agentConfigFromEnv,
  agentSettings,
  claudeLines,
  createAgentRunner,
  profileArgs,
  safeEnv,
  type AgentConfig,
  type DialogueEvent,
} from '../../vite/agentProcess'

const ROOT = path.resolve(import.meta.dirname, '../..')
const FAKE = path.join(ROOT, 'scripts/agent/fake-agent.mjs')
const script = (name: string) => path.join(ROOT, 'scripts/agent/scripts', `${name}.json`)

const config = (name: string, timeoutMs = 10_000): AgentConfig => ({
  command: process.execPath,
  args: [FAKE, '--script', script(name)],
  protocol: 'thin',
  input: 'json',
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
  it('缺省 claude 命令行：流式 JSON、只读工具集（读文件三件 + 只读查询）、add-dir 架构台；ARCH_AGENT_COMMAND 换成假 agent', () => {
    const c = agentConfigFromEnv({}, ROOT)
    expect(c.command).toBe('claude')
    expect(c.args).toEqual(
      expect.arrayContaining(['-p', '--output-format', 'stream-json', '--tools', 'Read,Grep,Glob', '--strict-mcp-config', '--add-dir', ROOT]),
    )
    const allowed = c.args[c.args.indexOf('--allowedTools') + 1]
    expect(allowed).toContain('mcp__arch__impact')
    expect(allowed).not.toMatch(/rescan|sketch_archive|check_dependency|Bash|Edit|Write/)
    const fake = agentConfigFromEnv({ ARCH_AGENT_COMMAND: JSON.stringify(['node', 'scripts/agent/fake-agent.mjs']), ARCH_AGENT_TIMEOUT_MS: '500' }, ROOT)
    expect(fake).toMatchObject({ command: 'node', args: [FAKE], protocol: 'thin', input: 'json', timeoutMs: 500 })
  })

  it('不传密钥：像密钥、令牌、口令的环境变量都去掉，PATH 与 HOME 留着', () => {
    const env = safeEnv({ PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'x', GITHUB_TOKEN: 'y', DB_PASSWORD: 'z', AWS_SECRET_ACCESS_KEY: 'w' })
    expect(Object.keys(env).sort()).toEqual(['HOME', 'PATH'])
  })

  it('claude stream-json 适配：assistant 文本里的 JSON 行即薄协议，散文成文本片段，围栏丢掉；result 收尾', () => {
    const msg = {
      type: 'assistant',
      message: { content: [{ type: 'text', text: '先看看\n```json\n{"type":"block","block":{"kind":"answer","parts":[{"text":"x"}]}}\n```' }] },
    }
    const { lines } = claudeLines(JSON.stringify(msg))
    expect(lines).toEqual([JSON.stringify({ type: 'text', text: '先看看\n' }), '{"type":"block","block":{"kind":"answer","parts":[{"text":"x"}]}}'])
    expect(claudeLines(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok' })).result).toEqual({ error: false, text: 'ok' })
    expect(claudeLines(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true })).result?.error).toBe(true)
  })

  it('claude 出错的 result：原因取 result 文本，没有就取 errors 数组，再没有退到子类型 / 终止原因（不再只说「未知原因」）', () => {
    const r = (o: object) => claudeLines(JSON.stringify({ type: 'result', ...o })).result
    expect(r({ subtype: 'success', is_error: true, result: 'Failed to authenticate. API Error: 403 Request not allowed' })).toEqual({
      error: true,
      text: 'Failed to authenticate. API Error: 403 Request not allowed',
    })
    expect(r({ subtype: 'error_max_turns', is_error: true, errors: ['Reached maximum number of turns (1)'], terminal_reason: 'max_turns' })).toEqual({
      error: true,
      text: 'Reached maximum number of turns (1)',
    })
    expect(r({ subtype: 'error_during_execution', is_error: true, errors: [] })).toEqual({ error: true, text: 'error_during_execution' })
  })

  it('MCP 用 npm --prefix 钉在架构台目录：claude 不认 MCP 配置的 cwd，子进程落在被描述项目的源码根', () => {
    const c = agentConfigFromEnv({}, ROOT)
    const mcp = JSON.parse(c.args[c.args.indexOf('--mcp-config') + 1]) as { mcpServers: { arch: { command: string; args: string[] } } }
    expect(mcp.mcpServers.arch).toMatchObject({ command: 'npm', args: ['--prefix', ROOT, 'run', '--silent', 'arch:mcp'] })
  })
})

describe('DL-59 按模式配置模型与推理强度', () => {
  it('环境变量：全部模式的缺省 + 单个模式覆盖；强度不在表里的忽略；假 agent 也带上配置', () => {
    const cfg = agentConfigFromEnv(
      {
        ARCH_AGENT_MODEL: 'opus',
        ARCH_AGENT_EFFORT: 'medium',
        ARCH_AGENT_MODEL_EDIT: 'claude-fable-5-2',
        ARCH_AGENT_EFFORT_ASK: 'turbo',
        ARCH_AGENT_EFFORT_RENARRATE: 'high',
      },
      ROOT,
    )
    expect(cfg.profiles).toEqual({
      ask: { model: 'opus', effort: 'medium' },
      edit: { model: 'claude-fable-5-2', effort: 'medium' },
      renarrate: { model: 'opus', effort: 'high' },
      say: { model: 'opus', effort: 'medium' },
    })
    expect(agentConfigFromEnv({}, ROOT).profiles).toEqual({ ask: {}, edit: {}, renarrate: {}, say: {} })
    expect(agentConfigFromEnv({ ARCH_AGENT_COMMAND: '["node","x"]', ARCH_AGENT_EFFORT: 'low' }, ROOT).profiles?.ask).toEqual({ effort: 'low' })
    expect(profileArgs({ model: 'opus', effort: 'high' })).toEqual(['--model', 'opus', '--effort', 'high'])
    expect(profileArgs({})).toEqual([])
  })

  it('claude 子进程按这一轮的模式加 --model / --effort；「说完」报实际用的模型（init 报的）与配置的强度', async () => {
    // 冒充 claude：先报 init，再把收到的命令行参数写进一张问答卡
    const fake = [
      "const argv = process.argv.slice(1).join(' ');",
      "console.log(JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-opus-5-5' }));",
      "const card = JSON.stringify({ type: 'block', block: { kind: 'answer', parts: [{ text: argv }] } });",
      "console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: card }] } }));",
      "console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok' }));",
    ].join('\n')
    const cfg: AgentConfig = {
      command: process.execPath,
      args: ['-e', fake, '--'],
      protocol: 'claude',
      input: 'prompt',
      timeoutMs: 10_000,
      profiles: { ask: {}, edit: { model: 'fable', effort: 'high' }, renarrate: {}, say: {} },
    }
    const done = (mode: 'ask' | 'edit') =>
      new Promise<DialogueEvent>(resolve => {
        const runner = createAgentRunner(cfg, (_p, e) => e.type !== 'text' && resolve(e))
        runner.start({ project: 'p', session: mode, turn: `t-${mode}`, mode, pack: {}, promptText: '?', cwd: ROOT })
      })
    const edit = await done('edit')
    expect(edit.type === 'done' && edit.blocks[0].kind === 'answer' && edit.blocks[0].parts[0].text).toContain('--model fable --effort high')
    expect(edit.type === 'done' && edit.agent).toEqual({ model: 'claude-opus-5-5', effort: 'high' })
    const ask = await done('ask')
    expect(ask.type === 'done' && ask.blocks[0].kind === 'answer' && ask.blocks[0].parts[0].text).not.toContain('--model')
    expect(ask.type === 'done' && ask.agent).toEqual({ model: 'claude-opus-5-5' })
  })

  it('页面显示用的设置：各模式的配置 + 本机设置里的 model 与 effortLevel（只取这两项；读不到为空）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-claude-'))
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ effortLevel: 'medium', model: 'opus', permissions: { allow: ['x'] } }))
    const cfg = agentConfigFromEnv({ ARCH_AGENT_EFFORT_EDIT: 'max' }, ROOT)
    expect(agentSettings(cfg, { CLAUDE_CONFIG_DIR: dir })).toEqual({
      modes: { ask: {}, edit: { effort: 'max' }, renarrate: {}, say: {} },
      local: { model: 'opus', effort: 'medium' },
    })
    expect(agentSettings(cfg, { CLAUDE_CONFIG_DIR: path.join(dir, 'none') }).local).toEqual({})
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
