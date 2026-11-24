/**
 * I1（ADR-0094）：按提交取一份源码——在活的源码仓库旁边克隆一份停在指定提交的检出，供「在某个提交上取代码事实」。
 * 一个借活仓库对象库的克隆（--shared，不复制对象），稀疏检出源码根那一层（源码根是仓库子目录时），停在那个提交；
 * 放在系统临时目录、按缓存名与提交缓存，跨进程原子落盘（先写 .part-*，再改名）。只读活仓库：不改它的工作树、分支与引用。
 *
 * 冻结夹具（L54，tests/fixtures/frozen.ts）与 arch gate（X3）共用。这里只用 Node 与 git，不引模型层
 * （E2E 的 playwright.config 经冻结夹具也用这个文件，Playwright 的加载器读不了模型层引的 JSON Schema）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export class CheckoutError extends Error {}

const git = (cwd: string, args: string[]) => execFileSync('git', args, { cwd, maxBuffer: 1024 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
const gitText = (cwd: string, args: string[]) => git(cwd, args).toString('utf8').trim()

/** 源码根所在的仓库：仓库顶层与源码根相对顶层的前缀（源码根就是顶层时为空串）；不是 git 工作树时抛 CheckoutError */
export function repoOf(root: string): { top: string; prefix: string } {
  try {
    return { top: gitText(root, ['rev-parse', '--show-toplevel']), prefix: gitText(root, ['rev-parse', '--show-prefix']).replace(/\/$/, '') }
  } catch (e) {
    throw new CheckoutError(`${root} 不是 git 工作树（${firstLine(e)}）`)
  }
}

/** 在源码根所在的仓库里把 ref（分支、标签、短号、origin/main…）解析成完整提交号；解析不了抛 CheckoutError */
export function resolveCommit(root: string, ref: string): string {
  try {
    return gitText(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
  } catch {
    throw new CheckoutError(`源码仓库 ${root} 里解析不到提交「${ref}」`)
  }
}

/** 克隆到 dest 并停在 commit；失败时删掉 dest 再抛 CheckoutError */
export function checkoutAt(top: string, prefix: string, commit: string, dest: string, label = top): void {
  try {
    git(path.dirname(dest), ['clone', '--quiet', '--shared', '--no-checkout', top, dest])
    if (prefix) git(dest, ['sparse-checkout', 'set', prefix])
    git(dest, ['checkout', '--quiet', '--detach', commit])
  } catch (e) {
    fs.rmSync(dest, { recursive: true, force: true })
    throw new CheckoutError(`${label}：仓库 ${top} 里取不到提交 ${commit}（${firstLine(e)}）`)
  }
  if (!fs.existsSync(prefix ? path.join(dest, prefix) : dest)) {
    fs.rmSync(dest, { recursive: true, force: true })
    throw new CheckoutError(`${label}：提交 ${commit} 里没有 ${prefix || '根目录'}`)
  }
}

export interface CachedCheckout {
  /** 活的源码根（任一 git 工作树里的目录） */
  liveRoot: string
  /** 完整提交号 */
  commit: string
  /** 缓存目录名的前缀（如项目 ID） */
  name: string
  /** 缓存所在的子目录（系统临时目录下），缺省 h5p-arch-desk-checkout */
  cache?: string
  /** 出错时报给人的称呼，缺省为 name */
  label?: string
}

/**
 * 某个提交上的源码根：缓存在系统临时目录 <cache>/<name>-<提交前 12 位>-git，已有就直接用（提交号定了内容就定了）；
 * 返回检出里与活源码根同一相对位置的目录
 */
export function cachedCheckout({ liveRoot, commit, name, cache = 'h5p-arch-desk-checkout', label = name }: CachedCheckout): string {
  const { top, prefix } = repoOf(liveRoot)
  const dir = path.join(fs.realpathSync(os.tmpdir()), cache, `${name}-${commit.slice(0, 12)}-git`)
  const at = (d: string) => (prefix ? path.join(d, prefix) : d)
  if (fs.existsSync(dir)) return at(dir)
  fs.mkdirSync(path.dirname(dir), { recursive: true })
  const tmp = fs.mkdtempSync(`${dir}.part-`)
  checkoutAt(top, prefix, commit, tmp, label)
  try {
    fs.renameSync(tmp, dir)
  } catch {
    // 并行的另一个进程先落盘了
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return at(dir)
}

/** 检出（或任一工作树）的 HEAD 提交；读不到为 null */
export function headCommit(root: string): string | null {
  try {
    return gitText(root, ['rev-parse', 'HEAD']) || null
  } catch {
    return null
  }
}

/** 目录是不是 git 工作树 */
export function isWorkTree(root: string): boolean {
  try {
    return gitText(root, ['rev-parse', '--is-inside-work-tree']) === 'true'
  } catch {
    return false
  }
}

const firstLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0]
