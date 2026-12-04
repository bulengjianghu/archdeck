/**
 * L54（ADR-0077）：冻结的描述与源码——测试读这里，不读正在变化的 model/。
 *
 * 描述：tests/fixtures/frozen/<日期>/<项目>/ 是某个时刻的描述副本（archdeck 含设计与图解，供 E2E；其余项目只有当前版本，供 L30）。
 * 源码：按副本里 system.source.commit 从活的源码仓库克隆（--shared 借对象库、稀疏检出、停在那个提交），放在系统临时目录（按项目与提交缓存，跨进程原子落盘），
 *   所以代码事实也是冻结的——工具代码变了才会改变测试结果，被描述系统（包括架构台自己）变了不会。
 * 换快照：复制新的描述到新的日期目录、改 FROZEN_DATE；源码随副本的 source.commit 自动跟上。
 */
import fs from 'node:fs'
import path from 'node:path'
import { cachedCheckout, checkoutAt, headCommit, repoOf } from '../../scripts/checkout'
import { parse } from 'yaml'
import type { SystemDef } from '../../src/model'

export const FROZEN_DATE = '2026-11-20'
/** 冻结的模型根目录（其下每个子目录是一个项目） */
export const FROZEN_MODEL_ROOT = path.resolve(import.meta.dirname, 'frozen', FROZEN_DATE)
export const SELF = 'archdeck'
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '../..')

/** 第二十九轮 F7：第二十八轮收尾（cae63871）的自描述——只供 L30 / L54 量线的清晰度，不含设计与图解 */
export const R28_MODEL_ROOT = path.resolve(import.meta.dirname, 'frozen', '2026-12-02-r28')

function frozenSystem(project: string, root: string): SystemDef {
  const doc = parse(fs.readFileSync(path.join(root, project, 'system.yaml'), 'utf8')) as { system: SystemDef }
  return doc.system
}

/**
 * 活的源码根（G1、G22 的同一口径，与 vite/readSource 的 resolveSourceRoot 一致，单测对照）。
 * 这里不引 vite/readSource：E2E 的 playwright.config 也用这个文件，Playwright 的加载器读不了模型层引的 JSON Schema
 */
export const sourceRootEnvKey = (project: string) => `ARCH_SOURCE_ROOT_${project.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`
export function liveSourceRoot(project: string, system: SystemDef, env: NodeJS.ProcessEnv = process.env): string | null {
  const repo = system.source?.repo
  const override = env[sourceRootEnvKey(project)]
  if (!override && !repo) return null
  const workspace = path.resolve(PACKAGE_ROOT, env.ARCH_WORKSPACE_ROOT ?? '../../..')
  const self = !override && path.basename(repo!) === path.basename(PACKAGE_ROOT)
  const target = self ? PACKAGE_ROOT : path.resolve(workspace, override ?? repo!)
  return fs.existsSync(target) && fs.statSync(target).isDirectory() ? target : null
}

/**
 * 某个冻结项目的源码目录：活的源码根（按 G1、G22 解析，worktree 里由 ARCH_SOURCE_ROOT_* 指到这份代码）所在仓库里
 * system.source.commit 的那棵树。仓库或提交不在时抛错（环境问题，不是用例问题）。
 * 克隆与缓存的做法在 scripts/checkout.ts（I1，与 arch gate 共用）：借对象库、稀疏检出源码那一层、停在 source.commit，
 * 代码事实与演化事实（git 历史，J 系列）都冻结在那个提交
 */
export function frozenSourceRoot(project: string, env: NodeJS.ProcessEnv = process.env, modelRoot: string = FROZEN_MODEL_ROOT): string {
  const system = frozenSystem(project, modelRoot)
  const commit = system.source?.commit
  if (!commit) throw new Error(`冻结的 ${project} 没有 system.source.commit`)
  // 自项目的活源码根：环境变量没设时按 G22 取本包目录
  const root = liveSourceRoot(project, system, env)
  if (!root) throw new Error(`冻结的 ${project}：找不到活的源码仓库（检查 ARCH_WORKSPACE_ROOT 与 ${sourceRootEnvKey(project)}）`)
  return cachedCheckout({ liveRoot: root, commit, name: project, cache: 'archdeck-frozen', label: `冻结的 ${project}` })
}

/**
 * 冻结源码的一份私有副本（放在 dest，返回源码根）：要往源码里写的场合（E2E 模拟「代码已改到位」）用它，不写共享的缓存。
 * 从缓存的克隆再克隆（同样借对象库），停在同一个提交
 */
export function frozenSourceCopy(project: string, dest: string, env: NodeJS.ProcessEnv = process.env): string {
  const cached = frozenSourceRoot(project, env)
  const { top, prefix } = repoOf(cached)
  checkoutAt(top, prefix, headCommit(cached)!, dest, `冻结的 ${project}`)
  return prefix ? path.join(dest, prefix) : dest
}

/** 读冻结项目时用的环境：各项目的源码根指到冻结的源码 */
export function frozenEnv(projects: readonly string[], env: NodeJS.ProcessEnv = process.env, root: string = FROZEN_MODEL_ROOT): NodeJS.ProcessEnv {
  const out = { ...env }
  for (const p of projects) out[sourceRootEnvKey(p)] = frozenSourceRoot(p, env, root)
  return out
}

/** 复制一个冻结项目到 dir/<项目>（测试要写的场合，不写夹具本身） */
export function copyFrozenProject(project: string, modelRoot: string, filter?: (src: string) => boolean): string {
  const to = path.join(modelRoot, project)
  fs.cpSync(path.join(FROZEN_MODEL_ROOT, project), to, { recursive: true, ...(filter ? { filter } : {}) })
  return to
}

/** 单测读描述的根目录：本项目读冻结的副本，其他项目经项目注册表定位（model/ 本地副本或被描述仓库，ADR-0106） */
export const LIVE_MODEL_ROOT = path.join(PACKAGE_ROOT, 'model')
export const modelRootFor = (project: string) => (project === SELF ? FROZEN_MODEL_ROOT : LIVE_MODEL_ROOT)
