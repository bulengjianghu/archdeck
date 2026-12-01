/**
 * AP-1、AP-51、AP-52（规格 docs/architecture/agent-interface.md §0.1、§0.3，C3）：补进 MCP 的 7 个只读工具
 * （gate、diff、slice、summary、turn_check、stale、sketch_validate）与命令行 `--json` 同一份结果（generatedAt 除外）；
 * 没跑成时 MCP 标 isError、内容与命令行退出 2 时 stdout 的错误文档相同。
 * 起真实的命令行与 MCP 子进程；一个临时 git 仓库当被描述系统（三层：界面 → 核心 → 地基）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { CHECKOUT_CACHE_ENV } from '../../scripts/checkout'

const pkg = path.resolve(import.meta.dirname, '../..')
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-mcp-')))
const repo = path.join(ws, 'app')
const modelRoot = path.join(ws, 'model')
const commits: Record<string, string> = {}

const write = (base: string, rel: string, text: string) => {
  const full = path.join(base, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text)
}
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] })
    .toString('utf8')
    .trim()
const commit = (name: string) => {
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', name)
  commits[name] = git('rev-parse', 'HEAD')
}

const MODULES = `
modules:
  - { id: ui, name: 界面, responsibility: 页面, codeRefs: [src/ui/**] }
  - id: core
    name: 核心
    responsibility: 业务规则
    children:
      - { id: core.x, name: 甲, responsibility: 甲, entry: src/core/x.ts, codeRefs: [src/core/x.ts] }
      - { id: core.y, name: 乙, responsibility: 乙, codeRefs: [src/core/y.ts] }
  - { id: base, name: 地基, responsibility: 共用, codeRefs: [src/base/**] }
relations:
  - { id: r.ui-core, from: ui, to: core.x, type: commands, description: 界面调甲 }
  - { id: r.x-base, from: core.x, to: base, type: commands, description: 甲调地基 }
  - { id: r.x-y, from: core.x, to: core.y, type: commands, description: 甲调乙 }
`
const STRATA = `
strata:
  root:
    - { id: ui, name: 界面层, order: 1, asks: 人看到什么？, admits: 它只管呈现吗？, mayDependOn: [core, base], members: [ui] }
    - { id: core, name: 核心层, order: 2, asks: 规则是什么？, admits: 换掉界面仍然成立吗？, mayDependOn: [base], members: [core] }
    - { id: base, name: 地基层, order: 3, asks: 共用什么？, admits: 它不认识任何业务吗？, mayDependOn: [], members: [base] }
`
const SKETCH = `
sketch:
  id: task-mcp
  mount: core
  modules:
    - { id: core.x, name: 甲 }
    - { id: core.w, name: 丁, responsibility: 新加的 }
  relations:
    - { id: r.s-base, from: core.x, to: base, type: commands }
    - { id: r.s-w, from: core.x, to: core.w, type: commands }
`

const env = {
  ...process.env,
  ARCH_MODEL_ROOT: modelRoot,
  ARCH_SOURCE_ROOT_APP: repo,
  ARCH_WORKSPACE_ROOT: ws,
  [CHECKOUT_CACHE_ENV]: path.join(ws, 'checkouts'),
  // 相对路径按调用方的工作目录解析：命令行经 npm 时是 INIT_CWD，这里两边都钉到 ws
  INIT_CWD: ws,
} as Record<string, string>

let client: Client

/** 异步起子进程（不用 spawnSync：长串同步子进程会卡住 vitest 工作线程的事件循环，报 onTaskUpdate 超时） */
function runAsync(cmd: string, args: string[], o: { cwd?: string; env?: Record<string, string | undefined>; input?: string }) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>(resolve => {
    const p = spawn(cmd, args, { cwd: o.cwd, env: o.env as NodeJS.ProcessEnv })
    let stdout = ''
    let stderr = ''
    p.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')))
    p.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')))
    p.on('close', status => resolve({ status, stdout, stderr }))
    p.stdin.end(o.input ?? '')
  })
}

beforeAll(async () => {
  write(modelRoot, 'app/system.yaml', 'system: { id: app, name: App, source: { repo: app } }')
  write(modelRoot, 'app/modules.yaml', MODULES)
  write(modelRoot, 'app/intent/strata.yaml', STRATA)
  write(ws, 'sketch.yaml', SKETCH)
  write(ws, 'bad.yaml', 'sketch:\n  id: bad\n  mount: core\n  relations:\n    - { id: r.bad, from: ui, to: base, type: queries }\n')
  fs.mkdirSync(repo, { recursive: true })
  git('init', '-q', '-b', 'main')
  write(repo, 'src/base/c.ts', 'export function c() { return 1 }\n')
  write(repo, 'src/core/y.ts', 'export function y() { return 2 }\n')
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nimport { y } from './y'\nexport function x() { return c() + y() }\n")
  write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nexport function a() { return x() }\n")
  commit('c0')
  // c1：地基引界面（越层、成环、没描述）
  write(repo, 'src/base/c.ts', "import { a } from '../ui/a'\nexport function c() { return 1 }\nexport const late = () => a()\n")
  commit('c1')
  // 工作树：乙引地基（还没提交，turn-check 看得到）
  write(repo, 'src/core/y.ts', "import { c } from '../base/c'\nexport function y() { return c() }\n")
  client = new Client({ name: 'mcp-contract-test', version: '0' })
  await client.connect(
    new StdioClientTransport({ command: path.join(pkg, 'node_modules/.bin/vite-node'), args: ['scripts/arch-mcp.ts'], cwd: pkg, env, stderr: 'ignore' }),
  )
}, 60_000)

afterAll(async () => {
  await client?.close()
  fs.rmSync(ws, { recursive: true, force: true })
})

/** 命令行：stdout 与退出码 */
const cli = (...args: string[]) =>
  runAsync(path.join(pkg, 'node_modules/.bin/vite-node'), ['scripts/arch.ts', '--', ...args, '--project', 'app', '--json'], { cwd: pkg, env })
const mcp = async (name: string, args: Record<string, unknown>) => {
  const r = (await client.callTool({ name, arguments: { ...args, project: 'app' } })) as { isError?: boolean; content: { text: string }[] }
  return { isError: !!r.isError, text: r.content[0].text }
}
/** 去掉产出时间后逐字比较（AP-1：除 generatedAt 外逐字节相同） */
const strip = (text: string) => text.replace(/"generatedAt": "[^"]*"/g, '"generatedAt": "-"').trimEnd()

const CASES: { tool: string; args: Record<string, unknown>; cli: () => string[]; exit: number }[] = [
  {
    tool: 'gate',
    args: { base: 'c0-ref', head: 'c1-ref', sketch: 'sketch.yaml' },
    cli: () => ['gate', '--base', commits.c0, '--head', commits.c1, '--sketch', 'sketch.yaml'],
    exit: 1,
  },
  {
    tool: 'diff',
    args: { base: 'c0-ref', head: 'c1-ref', sketch: 'sketch.yaml' },
    cli: () => ['diff', '--base', commits.c0, '--head', commits.c1, '--sketch', 'sketch.yaml'],
    exit: 0,
  },
  { tool: 'slice', args: { modules: ['core.x', 'base'] }, cli: () => ['slice', '--modules', 'core.x,base'], exit: 0 },
  { tool: 'summary', args: { ids: ['core.x', 'nope'] }, cli: () => ['summary', '--ids', 'core.x,nope'], exit: 0 },
  { tool: 'turn_check', args: { sketch: 'sketch.yaml' }, cli: () => ['turn-check', '--sketch', 'sketch.yaml'], exit: 0 },
  { tool: 'stale', args: { base: 'c0-ref', head: 'c1-ref' }, cli: () => ['stale', '--base', commits.c0, '--head', commits.c1], exit: 0 },
  { tool: 'sketch_validate', args: { sketch: 'sketch.yaml' }, cli: () => ['sketch', 'validate', '--sketch', 'sketch.yaml'], exit: 0 },
  { tool: 'sketch_validate', args: { sketch: 'bad.yaml' }, cli: () => ['sketch', 'validate', '--sketch', 'bad.yaml'], exit: 1 },
]
/** 用例表在 beforeAll 之前定义，提交号到运行时才有：MCP 参数里的「c0-ref」换成真提交号 */
const real = (args: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(args).map(([k, v]) => [k, v === 'c0-ref' ? commits.c0 : v === 'c1-ref' ? commits.c1 : v]))

describe('AP-51 C3：补进 MCP 的工具与命令行 --json 同一份结果', () => {
  it('注册了 7 个工具；own、baseline、review 仍不进 MCP（AP-2）', async () => {
    const names = (await client.listTools()).tools.map(t => t.name)
    for (const n of ['gate', 'diff', 'slice', 'summary', 'turn_check', 'stale', 'sketch_validate']) expect(names).toContain(n)
    for (const n of ['own', 'baseline', 'review']) expect(names).not.toContain(n)
  })

  it.each(CASES.map((c, i) => [`${c.tool} #${i}`, c] as const))(
    '%s',
    async (_name, c) => {
      const m = await mcp(c.tool, real(c.args))
      const r = await cli(...c.cli())
      expect(r.status).toBe(c.exit)
      // 判红 / 校验不过不是没跑成：文档照常返回
      expect(m.isError).toBe(false)
      expect(strip(m.text)).toBe(strip(r.stdout))
    },
    120_000,
  )

  it('turn_check format: text 与 --text 同一份（干净时为空串）', async () => {
    const m = await mcp('turn_check', { format: 'text' })
    const r = await runAsync(path.join(pkg, 'node_modules/.bin/vite-node'), ['scripts/arch.ts', '--', 'turn-check', '--project', 'app', '--text'], {
      cwd: pkg,
      env,
    })
    expect(m.isError).toBe(false)
    expect(m.text).not.toBe('')
    expect(m.text).toBe(r.stdout.trimEnd())
  }, 60_000)
})

describe('AP-52 没跑成：MCP 标 isError，内容与命令行退出 2 的错误文档相同', () => {
  it.each([
    ['gate', { base: 'no-such-ref' }, ['gate', '--base', 'no-such-ref']],
    ['stale', { base: 'no-such-ref', head: 'HEAD' }, ['stale', '--base', 'no-such-ref', '--head', 'HEAD']],
    ['sketch_validate', { sketch: 'none.yaml' }, ['sketch', 'validate', '--sketch', 'none.yaml']],
    ['slice', {}, ['slice']],
  ] as const)(
    '%s',
    async (tool, args, argv) => {
      const m = await mcp(tool, args)
      const r = await cli(...argv)
      expect(r.status).toBe(2)
      expect(m.isError).toBe(true)
      const doc = JSON.parse(m.text) as { kind: string; error: { code: string; message: string } }
      const want = JSON.parse(r.stdout) as typeof doc
      // 参数错（usage）的说明按外壳写（命令行写 --modules，MCP 写 modules），只比 kind 与 code；其余逐字相同
      if (want.error.code === 'usage') expect({ kind: doc.kind, code: doc.error.code }).toEqual({ kind: want.kind, code: 'usage' })
      else expect(doc).toEqual(want)
    },
    60_000,
  )
})
