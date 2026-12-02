/**
 * 冷启动的磁盘缓存（第二十九轮 r29-perf，O17）：开发服务器重启后，代码事实的语法解析与 git 历史不再从零算。
 * - 只缓存「同样输入必得同样结果」的东西：按文件绝对路径 + 修改时间 + 大小缓存的导入摘要（readDeps K1）、按仓库 + HEAD + 窗口缓存的 git 历史（readHistory J1）；
 *   键里带缓存格式版本（解析代码与 TypeScript 版本的指纹），解析代码一改旧缓存整份作废。结果与不带缓存时逐字节相同，只省时间。
 * - 位置：ARCH_CACHE_DIR，缺省为本包的 node_modules/.cache/h5p-arch-desk（每个 worktree 各一份，随 node_modules 一起清掉）；
 *   ARCH_CACHE_DIR=off 关闭。单测（VITEST）缺省关闭，免得测试之间经磁盘互相影响；要测缓存本身时显式传目录。
 * - 读坏了、写不进去都当没有缓存，不报错：缓存只影响快慢，不影响结果。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 缓存目录；关闭时为 null */
export function cacheDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = env.ARCH_CACHE_DIR
  if (v === 'off') return null
  if (v) return path.resolve(v)
  if (env.VITEST) return null
  return path.join(PKG_ROOT, 'node_modules', '.cache', 'h5p-arch-desk')
}

/** 内容指纹（短）：缓存格式版本、键的文件名都用它 */
export function fingerprint(...parts: string[]): string {
  const h = crypto.createHash('sha1')
  for (const p of parts) h.update(p).update('\0')
  return h.digest('hex').slice(0, 16)
}

/** 本包里某个源码文件的内容指纹（解析代码改了缓存就换一份）；读不到时退回文件名 */
export function sourceFingerprint(rel: string): string {
  try {
    return fingerprint(fs.readFileSync(path.join(PKG_ROOT, rel), 'utf8'))
  } catch {
    return fingerprint(rel)
  }
}

export function readCache<T>(dir: string | null, name: string): T | null {
  if (!dir) return null
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as T
  } catch {
    return null
  }
}

/** 先写临时文件再改名：并发的另一个进程只会读到完整的旧文件或新文件 */
export function writeCache(dir: string | null, name: string, data: unknown): void {
  if (!dir) return
  const file = path.join(dir, name)
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify(data))
    fs.renameSync(tmp, file)
  } catch {
    try {
      fs.rmSync(tmp, { force: true })
    } catch {
      /* 忽略 */
    }
  }
}
