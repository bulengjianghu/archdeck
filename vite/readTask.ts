/**
 * 任务视角的源码读取（TV-1、TV-4，ADR-0094 I1；契约 X5）：被描述项目在某个提交上的源码清单、base..head 改到的文件、base 上的代码事实、约定的草图原文。
 * 在某个提交上取源码复用 I1 的检出（scripts/checkout.ts：借活仓库对象库的克隆、按提交缓存在系统临时目录、只读活仓库）；
 * 检出目录经 ARCH_SOURCE_ROOT_<项目> 交给 readSourceTree，与当前版本同一条读取路径。描述一律用架构台这份（I1：模块归属用 head 的描述）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { CheckoutError, cachedCheckout, resolveCommit } from '../scripts/checkout'
import { readSourceTree, sourceRootEnvKey, workspaceRoot } from './readSource'
import type { CodeDeps, PackageEntry, SourcePayload, TaskChangedFile, TaskSourcePayload } from '../src/model'

export { CheckoutError }

/** 活的源码清单在本地、能解析 ref 时：检出目录与完整提交号 */
function checkoutOf(
  modelRoot: string,
  project: string,
  projectRoot: string,
  ref: string,
  env: NodeJS.ProcessEnv,
): { root: string; liveRoot: string; commit: string } | null {
  const live = readSourceTree(modelRoot, project, projectRoot, env)
  if (!live) return null
  if (live.status !== 'local') throw new CheckoutError(live.reason)
  const commit = resolveCommit(live.root, ref)
  return { root: cachedCheckout({ liveRoot: live.root, commit, name: project }), liveRoot: live.root, commit }
}

/**
 * TV-1：项目在提交 ref 上的源码清单（同 /source/<项目>.json，root 指向检出目录）；项目不存在为 null，ref 解析不了或检出失败抛 CheckoutError。
 * 结果附 commit（完整提交号）
 */
export function readSourceTreeAt(
  modelRoot: string,
  project: string,
  projectRoot: string,
  ref: string,
  env: NodeJS.ProcessEnv = process.env,
): (SourcePayload & { commit?: string }) | null {
  const at = checkoutOf(modelRoot, project, projectRoot, ref, env)
  if (!at) return null
  const tree = readSourceTree(modelRoot, project, projectRoot, { ...env, [sourceRootEnvKey(project)]: at.root })
  return tree ? { ...tree, commit: at.commit } : null
}

const STATUS: Record<string, TaskChangedFile['status']> = { A: 'added', M: 'modified', D: 'removed', R: 'renamed', C: 'added', T: 'modified' }

/** TV-4：base..head 改到的文件，路径相对源码根（源码根是仓库子目录时只算子目录里的）；改名记新路径 */
export function changedFiles(liveRoot: string, base: string, head: string): TaskChangedFile[] {
  // -z：路径原样（不转义中文），字段以 NUL 分隔；改名 / 复制后面跟两个路径
  const out = execFileSync('git', ['diff', '--name-status', '-z', '-M', '--relative', base, head, '--', '.'], {
    cwd: liveRoot,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString('utf8')
  const parts = out.split('\0').filter(Boolean)
  const files: TaskChangedFile[] = []
  for (let i = 0; i < parts.length;) {
    const code = parts[i++]
    const two = code[0] === 'R' || code[0] === 'C'
    const file = two ? parts[(i += 2) - 1] : parts[i++]
    files.push({ path: file, status: STATUS[code[0]] ?? 'modified' })
  }
  return files
}

/** TV-1、TV-4：任务视角的源码载荷——base 的清单与代码事实（head 的走 /source/<项目>…?at=head），改到的文件 */
export function readTaskSource(
  modelRoot: string,
  project: string,
  projectRoot: string,
  refs: { base: string; head: string },
  /** base 上的依赖提取（依赖提取已依赖源码读取，由开发服务器注入 readCodeDeps，不在这里引，免得成环） */
  readDeps: (root: string, files: readonly string[], packages: Record<string, PackageEntry>) => CodeDeps,
  env: NodeJS.ProcessEnv = process.env,
): TaskSourcePayload | null {
  const base = readSourceTreeAt(modelRoot, project, projectRoot, refs.base, env)
  if (!base) return null
  if (base.status !== 'local') throw new CheckoutError(base.reason)
  const head = checkoutOf(modelRoot, project, projectRoot, refs.head, env)!
  return {
    base: { ref: refs.base, commit: base.commit!, files: base.files, packages: base.packages, deps: readDeps(base.root, base.files, base.packages) },
    head: { ref: refs.head, commit: head.commit },
    changed: changedFiles(head.liveRoot, base.commit!, head.commit),
  }
}

/**
 * TV-9：深链带的草图文件路径——只读工作区根目录下的 .yaml / .yml（开发服务器不读工作区外的文件）；相对路径按工作区根目录解析。
 * 读不到或不在范围内抛 CheckoutError（端点回 4xx）
 */
export function readSketchFile(projectRoot: string, file: string, env: NodeJS.ProcessEnv = process.env): { path: string; yaml: string } {
  const ws = fs.realpathSync(workspaceRoot(projectRoot, env))
  const target = path.resolve(ws, file)
  if (!/\.ya?ml$/i.test(target)) throw new CheckoutError(`草图文件只收 .yaml / .yml：${file}`)
  if (!fs.existsSync(target)) throw new CheckoutError(`草图文件不存在：${file}`)
  const real = fs.realpathSync(target)
  const rel = path.relative(ws, real)
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new CheckoutError(`草图文件不在工作区根目录 ${ws} 下：${file}`)
  return { path: rel.split(path.sep).join('/'), yaml: fs.readFileSync(real, 'utf8') }
}
