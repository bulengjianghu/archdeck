/**
 * O14（第二十八轮 1a，00-field K1）：arch baseline / own 找不到源码根时非 0 退出、写明要补的变量，什么都不写；
 * 在 git worktree 里没设 ARCH_WORKSPACE_ROOT 时自动推导（主检出所在目录）。临时描述目录，不读真实源码。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { deriveWorkspaceRoot, type GitRun } from '../../scripts/workspace'

const pkg = path.resolve(import.meta.dirname, '../..')
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-baseline-env-')))
const modelRoot = path.join(ws, 'model')
const P = path.join(modelRoot, 'p')
afterAll(() => fs.rmSync(ws, { recursive: true, force: true }))
fs.mkdirSync(P, { recursive: true })
fs.writeFileSync(path.join(P, 'system.yaml'), 'system: { id: p, name: P, source: { repo: no-such-repo } }')
fs.writeFileSync(path.join(P, 'modules.yaml'), 'modules:\n  - { id: a, name: 甲, responsibility: 甲的职责 }\n')

const cli = (...args: string[]) =>
  spawnSync(path.join(pkg, 'node_modules/.bin/vite-node'), ['scripts/arch.ts', '--', ...args, '--project', 'p'], {
    cwd: pkg,
    env: { ...process.env, ARCH_MODEL_ROOT: modelRoot, ARCH_WORKSPACE_ROOT: ws },
    encoding: 'utf8',
  })

describe('O14 baseline、own 找不到源码根', () => {
  it('baseline：非 0 退出，写明源码根与要补的变量，不写 baseline.json', () => {
    const r = cli('baseline')
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('读不到源码')
    expect(r.stderr).toContain('ARCH_SOURCE_ROOT_P')
    expect(r.stderr).toContain('ARCH_WORKSPACE_ROOT')
    expect(fs.existsSync(path.join(P, 'governance', 'baseline.json'))).toBe(false)
  })
})

describe('O14 worktree 里推导工作区根目录', () => {
  const fake =
    (top: string, common: string): GitRun =>
    args =>
      args.includes('--show-toplevel') ? top : common
  const pkgIn = (top: string) => path.join(top, 'packages', 'h5p-arch-desk')

  it('链接的 worktree：取主检出所在的目录', () => {
    const top = '/w/work4/wt/r28-1a'
    expect(deriveWorkspaceRoot(pkgIn(top), {}, fake(top, '/w/work4/h5player-demo/.git'))).toBe('/w/work4')
  })

  it('主检出（与缺省相同）、已设环境变量、不在 git 里：不推导', () => {
    const main = '/w/work4/h5player-demo'
    expect(deriveWorkspaceRoot(pkgIn(main), {}, fake(main, `${main}/.git`))).toBeNull()
    expect(deriveWorkspaceRoot(pkgIn('/w/work4/wt/x'), { ARCH_WORKSPACE_ROOT: '/elsewhere' }, fake('/w/work4/wt/x', '/w/work4/h5player-demo/.git'))).toBeNull()
    const boom: GitRun = () => {
      throw new Error('not a git repository')
    }
    expect(deriveWorkspaceRoot('/tmp/x', {}, boom)).toBeNull()
  })

  it('真实环境：本包所在检出推得出来时，推出的目录里有主检出', () => {
    const d = deriveWorkspaceRoot(pkg, {})
    if (d) expect(fs.readdirSync(d).length).toBeGreaterThan(0)
    else expect(d).toBeNull()
  })
})
