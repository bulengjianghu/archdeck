/**
 * RV-1（57 C-1，59 §3；契约 X6 after: review）：arch review --modules——按当前描述算 hash 写进 reviewed.yaml，口径同页面的 desk.review.confirm；
 * 只给命令行，MCP 不暴露。临时描述目录，不读源码。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { createService } from '../../scripts/agent/service'
import { REVIEW_SOURCE_MANUAL, loadModel, reviewEntries, reviewStates } from '../../src/model'
import { readProject } from '../../vite/readModelDir'
import { governanceDir, ownedHashes, readOwned } from '../../vite/governanceStore'

const pkg = path.resolve(import.meta.dirname, '../..')
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-review-')))
const modelRoot = path.join(ws, 'model')
const P = path.join(modelRoot, 'p')
afterAll(() => fs.rmSync(ws, { recursive: true, force: true }))

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}
write('system.yaml', 'system: { id: p, name: P, source: { repo: p } }')
write(
  'modules.yaml',
  'modules:\n  - { id: a, name: 甲, responsibility: 甲的职责 }\n  - { id: b, name: 乙, responsibility: 乙的职责 }\nrelations:\n  - { id: r.a-b, from: a, to: b, type: commands, description: 甲调乙 }\n',
)
const env = { ARCH_MODEL_ROOT: modelRoot, ARCH_WORKSPACE_ROOT: ws }
const svc = () => createService({ root: pkg, client: 'cli', env } as Parameters<typeof createService>[0])
const index = () => loadModel(readProject(modelRoot, 'p', pkg)!.files).index

describe('RV-1 arch review --modules', () => {
  it('写进 reviewed.yaml 的记录与页面「确认」同一口径（reviewEntries、来源 manual）；之后这些模块为已确认', () => {
    const r = svc().review('p', ['a', ' b ', 'a'], 'GIX-Card: K-7')
    expect(r).toMatchObject({ modules: ['a', 'b'], added: ['a', 'b'], updated: [] })
    const list = parse(fs.readFileSync(path.join(P, 'reviewed.yaml'), 'utf8')).reviewed as { module: string; hash: string; source: string; note?: string }[]
    const want = reviewEntries(index(), ['a', 'b'], { source: REVIEW_SOURCE_MANUAL, note: 'GIX-Card: K-7' })
    expect(list.map(e => [e.module, e.hash, e.source, e.note])).toEqual(want.map(e => [e.module, e.hash, e.source, e.note]))
    const states = reviewStates(index())
    expect(states.get('a')?.status).toBe('reviewed')
    expect(states.get('b')?.status).toBe('reviewed')
    // reviewed.yaml 是人拥有的文件：写入端点同口径，写后指纹跟上（不报 owned.changed）
    expect(readOwned(governanceDir(modelRoot, 'p'))?.files['reviewed.yaml']).toBe(ownedHashes(P)['reviewed.yaml'])
  })

  it('描述改了以后再跑：按新的描述更新这一条（需复核 → 已确认）', () => {
    write(
      'modules.yaml',
      'modules:\n  - { id: a, name: 甲, responsibility: 甲的新职责 }\n  - { id: b, name: 乙, responsibility: 乙的职责 }\nrelations:\n  - { id: r.a-b, from: a, to: b, type: commands, description: 甲调乙 }\n',
    )
    expect(reviewStates(index()).get('a')?.status).toBe('stale')
    const r = svc().review('p', ['a'])
    expect(r).toMatchObject({ updated: ['a'], added: [] })
    expect(reviewStates(index()).get('a')?.status).toBe('reviewed')
  })

  it('没给模块、模块不存在：报错，什么都不写', () => {
    const before = fs.readFileSync(path.join(P, 'reviewed.yaml'), 'utf8')
    expect(() => svc().review('p', [])).toThrow(/用法/)
    expect(() => svc().review('p', ['a', 'nope'])).toThrow(/模块不存在：nope/)
    expect(fs.readFileSync(path.join(P, 'reviewed.yaml'), 'utf8')).toBe(before)
  })

  it('命令行：--modules 逗号分隔，--json 给结果，模块不存在退出 2；MCP 不注册 review / own / baseline', () => {
    const cli = (...args: string[]) =>
      spawnSync(path.join(pkg, 'node_modules/.bin/vite-node'), ['scripts/arch.ts', '--', 'review', '--project', 'p', ...args], {
        cwd: pkg,
        env: { ...process.env, ...env },
        encoding: 'utf8',
      })
    const ok = cli('--modules', 'a,b', '--json')
    expect(ok.status).toBe(0)
    expect(JSON.parse(ok.stdout)).toMatchObject({ kind: 'arch.review', modules: ['a', 'b'] })
    expect(cli('--modules', 'nope').status).toBe(2)
    const mcp = fs.readFileSync(path.join(pkg, 'scripts/arch-mcp.ts'), 'utf8')
    for (const name of ['review', 'own', 'baseline']) expect(mcp).not.toMatch(new RegExp(`registerTool\\(\\s*'${name}'`))
  }, 60_000)

  it('OW-1 命令行：own --files 带值（只登记这些），--json 给结果；不是人拥有的文件退出 2、owned.json 不变', () => {
    const own = (...args: string[]) =>
      spawnSync(path.join(pkg, 'node_modules/.bin/vite-node'), ['scripts/arch.ts', '--', 'own', '--project', 'p', ...args], {
        cwd: pkg,
        env: { ...process.env, ...env },
        encoding: 'utf8',
      })
    write('rules.yaml', 'rules:\n  allow: []\n')
    const ok = own('--files', 'rules.yaml', '--json')
    expect(ok.status).toBe(0)
    expect(JSON.parse(ok.stdout)).toMatchObject({ kind: 'arch.own', files: ['rules.yaml'], partial: true })
    const owned = path.join(governanceDir(modelRoot, 'p'), 'owned.json')
    const before = fs.readFileSync(owned, 'utf8')
    expect(own('--files', 'modules.yaml').status).toBe(2)
    expect(fs.readFileSync(owned, 'utf8')).toBe(before)
  }, 60_000)
})
