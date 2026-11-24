/**
 * 履历查询的路径（A6，契约 X7 §7.4）：模块换算成路径后交给 GIX。路径多于上限、或拼进查询串太长时，
 * 把整个目录都归这个模块的文件收成 `<目录>/**`（取最高的那一级）；收完仍超出只发前面的、标 truncated。
 */

export const HISTORY_MAX_PATHS = 500
/** 查询串里 paths 的上限（字符）：GIX 与开发服务器都是 Node，请求头缺省 16 KB，留出余量 */
export const HISTORY_MAX_CHARS = 6000

export interface HistoryPaths {
  paths: string[]
  /** 收成了目录 glob */
  collapsed: boolean
  /** 收完仍超出，只发了前面的 */
  truncated: boolean
  /** 模块的文件数 */
  files: number
}

const dirsOf = (file: string) => {
  const parts = file.split('/')
  const out: string[] = []
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join('/'))
  return out
}

const fits = (paths: readonly string[], max: number, chars: number) => paths.length <= max && encodeURIComponent(paths.join(',')).length <= chars

/**
 * @param files 模块（子树）的文件，源码根相对
 * @param all 源码里的全部文件（判断一个目录是不是整个归这个模块）
 */
export function historyPaths(files: readonly string[], all: Iterable<string>, max = HISTORY_MAX_PATHS, chars = HISTORY_MAX_CHARS): HistoryPaths {
  const mine = [...new Set(files)].sort()
  if (fits(mine, max, chars)) return { paths: mine, collapsed: false, truncated: false, files: mine.length }
  const own = new Set(mine)
  const total = new Map<string, number>()
  const owned = new Map<string, number>()
  for (const f of all) for (const d of dirsOf(f)) total.set(d, (total.get(d) ?? 0) + 1)
  for (const f of own) for (const d of dirsOf(f)) owned.set(d, (owned.get(d) ?? 0) + 1)
  const out = new Set<string>()
  for (const f of mine) {
    const whole = dirsOf(f).find(d => (owned.get(d) ?? 0) === (total.get(d) ?? -1))
    out.add(whole ? `${whole}/**` : f)
  }
  const paths = [...out].sort()
  if (fits(paths, max, chars)) return { paths, collapsed: true, truncated: false, files: mine.length }
  const kept: string[] = []
  for (const p of paths) {
    if (!fits([...kept, p], max, chars)) break
    kept.push(p)
  }
  return { paths: kept, collapsed: true, truncated: true, files: mine.length }
}
