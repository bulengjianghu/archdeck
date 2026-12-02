/**
 * 任务单的出口（DL-37，TK-4）：命令行 `arch tasks` 的快照（Markdown 与 --json），MCP 工具 tasks 与命令行同一份结果。
 * 用临时的模型根目录（ARCH_MODEL_ROOT）起真实的命令行与 MCP 子进程。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createService, tasksOutput } from '../../scripts/agent/service'
import { readSketchVersion } from '../../vite/readModelDir'
import { createDeskState } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import { runArch } from './runAsync'

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-tasks-'))
const modelRoot = path.join(root, 'model')
const P = path.join(modelRoot, 'p')
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}

beforeAll(() => {
  write('system.yaml', 'system: { id: p, name: P }')
  write(
    'intent/skeleton.yaml',
    'sketch:\n  id: skeleton\n  mount: root\n  lifetime: persistent\n  closed: [core]\n  modules:\n    - id: core\n      name: Core\n      kind: layer\n      children:\n        - { id: core.a, name: A }\n',
  )
  write(
    'modules/all.yaml',
    'modules:\n  - { id: core.a.x, name: X, parent: core.a }\n  - { id: core.a.y, name: Y, parent: core.a }\nrelations:\n  - { id: rel.x-y, from: core.a.x, to: core.a.y, type: commands }\n',
  )
  write('designs/d/design.yaml', "design:\n  name: 拆出 Z\n  status: accepted\n  approval: { at: '2026-11-05', sketches: {} }\n")
  write(
    'designs/d/sketches/core.a.yaml',
    'sketch:\n  id: d\n  mount: core.a\n  modules:\n    - { id: core.a.x, name: X }\n    - { id: core.a.y, name: Y }\n    - { id: core.a.z, name: Z }\n  relations:\n    - { id: rel.x-y, from: core.a.x, to: core.a.y, type: commands }\n',
  )
  write(
    'designs/d/changes.json',
    JSON.stringify({ nextNumber: 2, items: [{ n: 1, key: 'added:module:core.a.z', kind: 'added', summary: '新增 Z', round: 1, by: 'ai' }] }),
  )
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const src = path.join(root, 'src')
fs.mkdirSync(src, { recursive: true })
const env = { ...process.env, ARCH_MODEL_ROOT: modelRoot, ARCH_SOURCE_ROOT_P: src }
/** 异步起命令行（68 §3.1）；非 0 退出抛错，带上 stderr 与 stdout */
const cli = async (...args: string[]) => {
  const r = await runArch(pkg, args, env)
  if (r.status !== 0) throw new Error(`命令行失败：${r.stderr}${r.stdout}`)
  return r.stdout
}

describe('DL-37 命令行 arch tasks', () => {
  it('Markdown 快照：任务单头、语义、每项号 · 状态 · 怎样算做到 · 还差', async () => {
    expect((await cli('tasks', '--design', 'd', '--project', 'p')).trimEnd()).toMatchInlineSnapshot(`
      "# 任务单：设计「拆出 Z」（d）

      > 有效：认可于 2026-11-05
      >
      > 这是任务单，不是问题清单：每一项是「代码现在是这样、草图要它变成那样」的一条差别。把代码改到位、重新生成当前描述后，架构台按核验自动重算——偏差消失即 ✓，还在即「待做」；不要手工勾选，也不要改草图、规则与确认记录。做法与禁止项见文末「实施约定」。

      进度：✓ 0 · 待做 1 · 不核验 0
      落点：改代码 1 · 改说明 0 · 人来做 0

      ## 一、改代码（1）

      ### #1 待做 · 新增 Z

      - 挂在：草图「core.a」· 模块 core.a.z · 第 1 轮 · AI
      - 怎样算做到：当前版本里有模块 core.a.z（Z）（核验 sketch.missing-module）
      - 需要人看或测试证明：调用时机与控制流对不对：现有单测与 E2E 全绿，或人看
      - 还差：草图的模块「core.a.z」（Z）在版本里不存在：AI 必须沿用草图的 ID，重命名或移动只能经草图（sketch.missing-module）

      ## 实施约定

      ### 三组各怎么做

      - **改代码**：改代码，让这处差别在代码里真实出现：本项新增或改指的关系要在代码事实里「已证实」（最低门槛，不是充分证明——另要现有单测与 E2E 全绿）；按下面的搬移关系搬代码，不另写一份；改完重新生成当前描述，重跑任务单看 ✓。只改描述凑出来的 ✓ 不算：归档第二关会查代码事实。
      - **改说明**：代码已满足或只是文字：只改 AI 拥有的描述（重新生成当前描述），文字字段以草图原文开头——可以在后面补充，不改写。
      - **人来做**：人的架构意图（分层、角色、骨架里的名称）：落在人拥有的意图文件里，归档时由人确认写入并登记；不要自己改这些文件。实施中如果先要它生效（如测试依赖新分层），先问人，人同意后带人的原话执行 \`arch sketch early --apply --said "<原话>"\`（ADR-0098）。

      ### 搬移关系（设计记录的血缘：搬代码，不另写）

      - 没有

      ### 讨论里定下的决定（照做）

      - 没有

      ### 图解（先读，讲为什么这样改）

      - 没有

      ### 工程约定

      - 先读项目的工作约定（包内 CLAUDE.md / AGENTS.md）；新增或修改领域规则先在规则清单登记编号、再实现，每条至少一个单测。
      - 进度看 \`npm run arch -- tasks d\`（与页面「任务单」同一份）；收尾跑项目的门禁（单测、类型检查、lint、\`lint:model\` 0 错误）。
      - 描述跟上代码：代码改完按描述格式重新生成当前描述（AI 拥有的部分），用 \`arch describe write\`（MCP describe_write）写入并更新 source.commit，不直接改文件。

      ### 不许碰

      - 草图与设计文件：\`designs/d/\` 下的 sketches/、design.yaml、notes.yaml、changes.json。
      - 人拥有的文件：intent/（分层、角色、骨架）、rules.yaml、reviewed.yaml；遇到 owned.changed 写进报告交给人，不自己登记。
      - 只由人执行的命令：\`arch own\`、\`arch baseline\`。归档（\`arch sketch archive\`）与提前生效（\`arch sketch early\`）是关口动作：人同意后由你带人的原话（\`--said\`）执行（ADR-0098）。"
    `)
  }, 60_000)
  it('--json 为结构化结果，与服务函数同一份', async () => {
    const json = JSON.parse(await cli('tasks', '--design', 'd', '--project', 'p', '--json'))
    const svc = createService({ root, modelRoot, client: 'cli', env } as Parameters<typeof createService>[0])
    expect(json).toEqual(JSON.parse(JSON.stringify(svc.tasks('p', 'd').list)))
    expect(json).toMatchObject({ design: 'd', state: 'active', counts: { todo: 1 }, rows: [{ n: 1, state: 'todo', kind: 'added' }] })
  }, 60_000)
})

describe('DL-37 MCP 工具 tasks 与命令行同一份结果', () => {
  it('markdown 与 json 两种都与命令行逐字相同', async () => {
    const client = new Client({ name: 'tasks-test', version: '0' })
    await client.connect(
      new StdioClientTransport({
        command: path.join(pkg, 'node_modules/.bin/vite-node'),
        args: ['scripts/arch-mcp.ts'],
        cwd: pkg,
        env: env as Record<string, string>,
        stderr: 'ignore',
      }),
    )
    try {
      const text = async (format: 'markdown' | 'json') => {
        const r = (await client.callTool({ name: 'tasks', arguments: { design: 'd', project: 'p', format } })) as { content: { text: string }[] }
        return r.content[0].text
      }
      // 命令行 console.log 只多一个换行
      expect(`${await text('markdown')}\n`).toBe(await cli('tasks', '--design', 'd', '--project', 'p'))
      expect(`${await text('json')}\n`).toBe(await cli('tasks', '--design', 'd', '--project', 'p', '--json'))
      const svc = createService({ root, modelRoot, client: 'cli', env } as Parameters<typeof createService>[0])
      expect(await text('json')).toBe(tasksOutput(svc.tasks('p', 'd'), 'json'))
    } finally {
      await client.close()
    }
  }, 60_000)
})

describe('LY-20（第二十四轮 R4）页面「改动」标签的任务单导出与命令行逐字一致', () => {
  it('同一份设计：页面 approval.markdown() 与 arch tasks 的 Markdown 相同（共享 designTaskList）', async () => {
    const payload = readSketchVersion(modelRoot, 'p', 'd', src)!
    expect(payload).toBeTruthy()
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer: NO_WRITER, project: 'p' })
    desk.attachRouter(router)
    await desk.init()
    const svc = createService({ root, modelRoot, client: 'cli', env } as Parameters<typeof createService>[0])
    const md = desk.edit.approval.markdown()
    expect(md).toContain('# 任务单：设计「拆出 Z」（d）')
    expect(md).toBe(tasksOutput(svc.tasks('p', 'd'), 'markdown'))
    expect(`${md}\n`).toBe(await cli('tasks', '--design', 'd', '--project', 'p'))
  }, 60_000)
})

describe('R-09（SY-7、SY-8）页面任务单带最近一次认可的待定，与命令行同一口径', () => {
  it('认可记录 refs.say.pending 里的改动在页面与 arch tasks 都标「待定」，Markdown 逐字相同', async () => {
    const rec = {
      id: 'D-20261202T120000Z-0a0b0d',
      at: '2026-12-02T12:00:00Z',
      actor: { kind: 'human', via: 'ui' },
      action: 'design.accept',
      design: 'd',
      result: { outcome: 'applied', summary: '状态 起草中 → 已认可' },
      refs: { say: { final: '拆出 Z', rounds: 1, gaps: [], pending: ['added:module:core.a.z'] } },
    }
    write('governance/decisions.jsonl', `${JSON.stringify(rec)}\n`)
    const payload = readSketchVersion(modelRoot, 'p', 'd', src)!
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const writer = { ...NO_WRITER, decisions: async () => ({ ok: true as const, records: [rec], warnings: [] }) } as unknown as typeof NO_WRITER
    const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer, project: 'p' })
    desk.attachRouter(router)
    await desk.init()
    await desk.decisions.refresh()
    const md = desk.edit.approval.markdown()
    expect(md).toContain('待定')
    expect(`${md}\n`).toBe(await cli('tasks', '--design', 'd', '--project', 'p'))
  }, 60_000)
})
