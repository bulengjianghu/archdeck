/**
 * 智能体接口契约（agent-interface §0–§9，AP-1、AP-3、AP-4）：样例 tests/fixtures/agent-interface/samples.json 与真实输出同一套形状；
 * CLI --json 与 MCP 工具同一个出口，generatedAt（与每次新生成的决定记录 ID）之外逐字节相同。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { isChecklist, isDecisionRecord, isDocHead, isEvidenceDoc, isWriteResult } from '../../src/model/contracts/agentInterface'
import { createService } from '../../scripts/agent/service'
import { runWriteCommand } from '../../scripts/agent/write'
import { designLinkOut, designStatusOut } from '../../scripts/agent/design'

const pkg = path.resolve(__dirname, '../..')
const samples = JSON.parse(fs.readFileSync(path.join(pkg, 'tests/fixtures/agent-interface/samples.json'), 'utf8')) as Record<
  string,
  Record<string, unknown> & unknown[]
>
const project = 'media-web-player'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-contract-'))
const copy = (name: string) => {
  const root = path.join(tmp, name)
  fs.cpSync(path.join(pkg, 'tests/fixtures/frozen/2026-12-01', project), path.join(root, project), { recursive: true })
  return root
}
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

const keys = (x: unknown) => Object.keys(x as object).filter(k => k !== '$comment')

describe('样例（契约的形状）', () => {
  it('写入结果：文档头 + WriteResult', () => {
    for (const k of ['writeApplied', 'writePartial', 'writeRejectedFingerprint']) {
      expect(isDocHead(samples[k]), k).toBe(true)
      expect(isWriteResult(samples[k]), k).toBe(true)
    }
  })
  it('没跑成：schemaVersion、kind、error { code, message }', () => {
    expect(samples.errorSaidRequired).toMatchObject({ schemaVersion: 1, kind: 'arch.design.withdraw', error: { code: 'said-required' } })
  })
  it('决定记录、检查单、依据', () => {
    expect((samples.decisionRecords as unknown[]).every(isDecisionRecord)).toBe(true)
    expect(isChecklist(samples.designStatus.checklist)).toBe(true)
    expect(isChecklist(samples.designLink.checklist)).toBe(true)
    expect(isEvidenceDoc(samples.evidence)).toBe(true)
  })
  it('任务单：每行 stage、stageTitle、stageOverride；顶层 stages、stageFilter、deferred', () => {
    for (const k of ['tasksWithStages', 'tasksStage2']) {
      const t = samples[k] as unknown as { rows: Record<string, unknown>[]; stages: unknown[]; stageFilter: unknown }
      expect(t.rows.every(r => typeof r.stage === 'number' && typeof r.stageTitle === 'string' && typeof r.stageOverride === 'boolean')).toBe(true)
      expect(Array.isArray(t.stages)).toBe(true)
    }
    expect(samples.tasksStage2.stageFilter).toBe(2)
  })
})

describe('真实输出覆盖样例的字段', () => {
  let svc: ReturnType<typeof createService>
  beforeAll(() => {
    svc = createService({ root: pkg, client: 'cli', env: { ...process.env, ARCH_MODEL_ROOT: copy('shape') } })
  })
  it('design new、sketch write（写入结果）与 design status、design link', async () => {
    const created = await runWriteCommand(svc, 'design.new', { project, id: 'split-pull', name: '拆出拉流门控', mount: 'pipeline.latency' }, 'cli')
    expect(created.exit).toBe(0)
    expect(isWriteResult(created.doc)).toBe(true)
    for (const k of keys(samples.writeApplied)) expect(created.doc, k).toHaveProperty(k)
    const w = await runWriteCommand(
      svc,
      'sketch.write',
      {
        project,
        design: 'split-pull',
        ops: [{ op: 'edit', sketch: 'pipeline.latency', edit: { op: 'addModule', parent: 'pipeline.latency', name: '门控', id: 'gate' } }],
      },
      'cli',
    )
    expect(w.exit).toBe(0)
    expect(w.doc).toHaveProperty('hints.undescribed')
    const st = designStatusOut(svc, { project, design: 'split-pull' })
    expect(st.exit).toBe(0)
    for (const k of keys(samples.designStatus).filter(k => k !== 'tasks')) expect(st.doc, k).toHaveProperty(k)
    expect(isChecklist(st.doc.checklist)).toBe(true)
    expect((st.doc.decisions as unknown[]).every(isDecisionRecord)).toBe(true)
    expect(st.doc.writes).toMatchObject({ version: 2 })
    const ln = designLinkOut(svc, { project, design: 'split-pull', sketch: 'pipeline.latency', select: 'm:pipeline.latency.gate' })
    for (const k of keys(samples.designLink)) expect(ln.doc, k).toHaveProperty(k)
    expect(ln.doc.path).toBe(`/#/p/${project}/d/split-pull/sketch?level=pipeline.latency&sel=m:pipeline.latency.gate`)
  }, 60_000)
  it('缺原话：退出 2、error.code said-required、什么都不写', async () => {
    const o = await runWriteCommand(svc, 'design.withdraw', { project, design: 'split-pull' }, 'mcp')
    expect(o.exit).toBe(2)
    expect(keys(o.doc).sort()).toEqual(keys(samples.errorSaidRequired).sort())
    expect(o.doc).toMatchObject({ kind: 'arch.design.withdraw', error: { code: 'said-required' } })
  })
})

describe('AP-1 CLI 与 MCP 同一份结果', () => {
  const strip = (text: string) =>
    text
      .replace(/"generatedAt": "[^"]+"/g, '"generatedAt": "*"')
      .replace(/D-\d{8}T\d{6}Z-[0-9a-f]{6}/g, 'D-*')
      .replace(/"at": "[^"]+"/g, '"at": "*"')
      .replace(/"sha1": "[0-9a-f]{40}"/g, '"sha1": "*"')
      // 两边各自写的那条决定记录：执行通道本来就不同
      .replace(/"via": "(cli|mcp)"/g, '"via": "*"')

  it('design new 与 design status：CLI --json 与 MCP 文本逐字节相同（generatedAt、新记录的 ID 与时间除外）', async () => {
    const cliRoot = copy('cli')
    const mcpRoot = copy('mcp')
    const cli = (args: string[]) =>
      spawnSync(path.join(pkg, 'node_modules', '.bin', 'vite-node'), ['scripts/arch.ts', '--', ...args, '--json'], {
        cwd: pkg,
        env: { ...process.env, ARCH_MODEL_ROOT: cliRoot },
        encoding: 'utf8',
      })
    const created = cli(['design', 'new', '--project', project, '--id', 'p1', '--name', '一', '--mount', 'pipeline.latency'])
    expect(created.status).toBe(0)
    const status = cli(['design', 'status', '--project', project, '--design', 'p1'])
    expect(status.status).toBe(0)
    const transport = new StdioClientTransport({
      command: path.join(pkg, 'node_modules', '.bin', 'vite-node'),
      args: ['scripts/arch-mcp.ts'],
      cwd: pkg,
      env: { ...(process.env as Record<string, string>), ARCH_MODEL_ROOT: mcpRoot },
      stderr: 'ignore',
    })
    const client = new Client({ name: 'contract-test', version: '0' })
    await client.connect(transport)
    try {
      const text = (r: unknown) => (r as { content: { text: string }[] }).content[0].text
      const mNew = await client.callTool({ name: 'design_new', arguments: { project, id: 'p1', name: '一', mount: 'pipeline.latency' } })
      const mStatus = await client.callTool({ name: 'design_status', arguments: { project, design: 'p1' } })
      expect(strip(text(mNew))).toBe(strip(created.stdout.trim()))
      expect(strip(text(mStatus))).toBe(strip(status.stdout.trim()))
      const bad = await client.callTool({ name: 'design_withdraw', arguments: { project, design: 'p1' } })
      expect(bad.isError).toBe(true)
      expect(JSON.parse(text(bad))).toMatchObject({ error: { code: 'said-required' } })
      // T6 N9（AP-42）：lint_model 与 `lint:model --project P --json` 同一份（同一个副本上读，generatedAt 除外）
      // 全量 lint 读代码事实，负载下会超过 MCP 请求缺省的 60 秒
      const mLint = await client.callTool({ name: 'lint_model', arguments: { project } }, undefined, { timeout: 150_000 })
      // 异步起子进程：spawnSync 会把 worker 卡住几十秒（vitest 的 RPC 超时）
      const lint = await new Promise<{ stdout: string }>((resolve, reject) => {
        const p = spawn(path.join(pkg, 'node_modules', '.bin', 'vite-node'), ['scripts/lint-model.ts', '--', '--project', project, '--json'], {
          cwd: pkg,
          env: { ...process.env, ARCH_MODEL_ROOT: mcpRoot },
        })
        let stdout = ''
        p.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d))
        p.on('error', reject)
        p.on('close', () => resolve({ stdout }))
      })
      expect(strip(text(mLint))).toBe(strip(lint.stdout.trim()))
      expect(JSON.parse(lint.stdout)).toMatchObject({ kind: 'arch.lint.model', project })
    } finally {
      await client.close()
    }
  }, 300_000)
})
