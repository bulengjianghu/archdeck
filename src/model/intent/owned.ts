/**
 * 指纹门禁的比对（X6）：人拥有的文件（isOwnedFile）的内容指纹记在 governance/owned.json，由命令行登记、写入端点更新；
 * 这里只做比对——指纹怎么算、文件怎么读是接入层的事（治理存储）。
 */
import type { Issue } from '../types'
import { isOwnedFile, type OwnedRecord } from './types'

/**
 * 比对：已登记的文件内容不符或已不存在 → error owned.changed（说法中性，不猜是谁改的：联调 64 A-4）；人拥有的文件未登记 → warning owned.unregistered；
 * 没有记录 → warning owned.none。hashes 为项目下人拥有文件的当前指纹（路径 → 指纹）。
 */
export function compareOwned(record: OwnedRecord | null, hashes: Readonly<Record<string, string>>, drafts: readonly string[] = []): Issue[] {
  /** drafts：起草中设计的草图目录前缀（designs/<设计>/sketches/） */
  const draft = (f: string) => drafts.some(p => f.startsWith(p))
  // G0-1 c（第二十八轮）：起草中的设计草图由智能体经写入层代写，不登记指纹、不比对（认可时登记）
  const owned = Object.keys(hashes)
    .filter(f => isOwnedFile(f) && !draft(f))
    .sort()
  if (!record) {
    return owned.length
      ? [{ severity: 'warning', code: 'owned.none', message: `人拥有的文件（${owned.join('、')}）还没有登记指纹：人确认内容后运行 npm run arch -- own（X6）` }]
      : []
  }
  const issues: Issue[] = []
  for (const [file, hash] of Object.entries(record.files).sort(([a], [b]) => a.localeCompare(b))) {
    if (draft(file)) continue
    const now = hashes[file]
    if (now === undefined)
      issues.push({ severity: 'error', code: 'owned.changed', message: `人拥有的文件「${file}」已登记指纹但现在不存在：恢复它，或由人确认后运行 npm run arch -- own（X6）`, file })
    else if (now !== hash)
      issues.push({
        severity: 'error',
        code: 'owned.changed',
        message: `人拥有的文件「${file}」和登记时不一样了：由人核对后恢复，或确认改动后运行 npm run arch -- own（X6）`,
        file,
      })
  }
  for (const file of owned)
    if (!(file in record.files)) issues.push({ severity: 'warning', code: 'owned.unregistered', message: `人拥有的文件「${file}」还没有登记指纹：人确认内容后运行 npm run arch -- own（X6）`, file })
  return issues
}
