/** L54：冻结的夹具——源码根与 G1、G22 同一口径；冻结的源码是 source.commit 那棵树 */
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { resolveSourceRoot, workspaceRoot } from '../../vite/readSource'
import type { SystemDef } from '../../src/model'
import { FROZEN_MODEL_ROOT, SELF, frozenSourceRoot, liveSourceRoot } from './frozen'

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '../..')
const systemOf = (p: string) => (parse(fs.readFileSync(path.join(FROZEN_MODEL_ROOT, p, 'system.yaml'), 'utf8')) as { system: SystemDef }).system

describe('L54 冻结的描述与源码', () => {
  it('活的源码根与 resolveSourceRoot 同一口径（有无环境变量）', () => {
    for (const p of fs.readdirSync(FROZEN_MODEL_ROOT)) {
      const sys = systemOf(p)
      for (const env of [process.env, { ...process.env, [`ARCH_SOURCE_ROOT_${p.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`]: undefined }]) {
        const r = resolveSourceRoot(p, sys, workspaceRoot(PACKAGE_ROOT, env), env, PACKAGE_ROOT)
        expect(liveSourceRoot(p, sys, env)).toBe(r.status === 'local' ? r.root : null)
      }
    }
  })

  it('本项目冻结的源码是快照 source.commit 那一版的包目录，带 git 历史（演化事实可读）、HEAD 就是那个提交', () => {
    const dir = frozenSourceRoot(SELF)
    expect(fs.existsSync(path.join(dir, 'package.json'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'src', 'model'))).toBe(true)
    // 检出的是包目录那一层：独立仓库的包在仓库根（无子目录前缀，整树检出），上游布局的包在 packages/ 子目录
    expect(path.basename(dir)).toMatch(new RegExp(`^(${SELF}(-[0-9a-f]{12}-git)?)$`))
    expect(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir }).toString().trim()).toBe(systemOf(SELF).source!.commit)
  })
})
