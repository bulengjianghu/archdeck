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
  /** 缓存目录的绝对路径（ARCH_CHECKOUT_CACHE，契约 W1 收尾 A-1）；给了就不用 cache */
  cacheDir?: string
  /** 出错时报给人的称呼，缺省为 name */
  label?: string
}

/**
 * 某个提交上的源码根：缓存在系统临时目录 <cache>/<name>-<提交前 12 位>-git，已有就直接用（提交号定了内容就定了）；
 * 返回检出里与活源码根同一相对位置的目录
 */
export function cachedCheckout({ liveRoot, commit, name, cache = 'h5p-arch-desk-checkout', cacheDir, label = name }: CachedCheckout): string {
  const { top, prefix } = repoOf(liveRoot)
  const dir = path.join(cacheDir ?? path.join(fs.realpathSync(os.tmpdir()), cache), `${name}-${commit.slice(0, 12)}-git`)
  const at = (d: string) => (prefix ? path.join(d, prefix) : d)
  if (fs.existsSync(dir)) {
    // 最近使用时间（LRU 清理按它，pruneCheckouts）
    touch(dir)
    return at(dir)
  }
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

const touch = (dir: string) => {
  try {
    const now = new Date()
    fs.utimesSync(dir, now, now)
  } catch {
    /* 并行的清理刚删掉它：下一次重建 */
  }
}

// ── 检出缓存的位置与清理（融合 W2 · W1 收尾 A-1）──

/** 执行机可用这个环境变量把 arch gate / diff / slice 的检出缓存放到自己管的目录 */
export const CHECKOUT_CACHE_ENV = 'ARCH_CHECKOUT_CACHE'

/** arch gate / diff / slice 的检出缓存目录：ARCH_CHECKOUT_CACHE（相对路径按进程工作目录）或系统临时目录下的 h5p-arch-desk-checkout */
export function checkoutCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  const own = env[CHECKOUT_CACHE_ENV]
  return own ? path.resolve(own) : path.join(fs.realpathSync(os.tmpdir()), 'h5p-arch-desk-checkout')
}

export interface PruneOptions {
  /** 超过这么久没用过的检出删掉，缺省 7 天 */
  maxAgeMs?: number
  /** 最多留这么多份（按最近使用排序，多的删掉），缺省 24 */
  maxEntries?: number
  /** 这么久之内用过的一律不删（并行的另一个进程可能正在读），缺省 1 小时 */
  graceMs?: number
  now?: number
}

export const PRUNE_DEFAULTS = { maxAgeMs: 7 * 24 * 3600_000, maxEntries: 24, graceMs: 3600_000 } as const

/**
 * 清理检出缓存（A-1）：`*-git` 目录按最近使用时间（目录的修改时间，复用时更新）——超过 maxAgeMs 的删，超过 maxEntries 份时删最旧的；
 * graceMs 之内用过的不删。落盘中途留下的 `.part-*` 超过 graceMs 也删。只删缓存目录里的直接子目录；返回删掉的名字。
 */
export function pruneCheckouts(cacheDir: string, opts: PruneOptions = {}): string[] {
  const { maxAgeMs, maxEntries, graceMs } = { ...PRUNE_DEFAULTS, ...opts }
  const now = opts.now ?? Date.now()
  let names: string[]
  try {
    names = fs.readdirSync(cacheDir)
  } catch {
    return []
  }
  const entries = names.flatMap(name => {
    try {
      const st = fs.statSync(path.join(cacheDir, name))
      return st.isDirectory() ? [{ name, used: st.mtimeMs }] : []
    } catch {
      return []
    }
  })
  const removed: string[] = []
  const rm = (name: string) => {
    fs.rmSync(path.join(cacheDir, name), { recursive: true, force: true })
    removed.push(name)
  }
  for (const e of entries) if (/\.part-/.test(e.name) && now - e.used > graceMs) rm(e.name)
  const live = entries.filter(e => /-git$/.test(e.name)).sort((a, b) => b.used - a.used || (a.name < b.name ? -1 : 1))
  live.forEach((e, i) => {
    if (now - e.used <= graceMs) return
    if (now - e.used > maxAgeMs || i >= maxEntries) rm(e.name)
  })
  return removed.sort()
}

const firstLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0]

/** 两个提交之间改到的文件（arch diff 与任务视角共用，GD-1、TV-4、D8）：源码根相对路径，git diff --numstat --no-renames --relative（改名算一删一加）；
 * head 为 null 时比工作树。取不到抛 CheckoutError */
export function changedBetween(liveRoot: string, base: string, head: string | null): { file: string; added: number; removed: number }[] {
  let out: string
  try {
    out = execFileSync('git', ['diff', '--numstat', '--no-renames', '--relative', '-z', base, ...(head ? [head] : []), '--'], {
      cwd: liveRoot,
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString('utf8')
  } catch (e) {
    throw new CheckoutError(`取不到 ${base.slice(0, 8)} 与 ${head?.slice(0, 8) ?? '工作树'} 之间的改动（${(e as Error).message.split('\n')[0]}）`)
  }
  return out
    .split('\0')
    .filter(Boolean)
    .map(rec => {
      const [a, r, ...rest] = rec.split('\t')
      return { file: rest.join('\t'), added: Number(a) || 0, removed: Number(r) || 0 }
    })
    .filter(c => c.file)
    .sort((x, y) => (x.file < y.file ? -1 : 1))
}
