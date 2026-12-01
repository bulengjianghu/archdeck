/**
 * AP-41（T6 N13，议）：描述仓库里写入层的本机文件不进提交——写锁（.write.lock 与接管时挪走的 .write.lock.stale-*）、本机的写前判定记录
 * （ledger.local.jsonl，LG-1）。在 governance/ 下放一份 .gitignore：取锁、记本机记录时补上（新项目第一次写就带上，已有的缺哪行补哪行）。
 */
import fs from 'node:fs'
import path from 'node:path'

export const GOVERNANCE_IGNORE = ['.write.lock*', 'ledger.local.jsonl'] as const
const HEAD = '# 架构台写入层的本机文件：写锁与本机的写前判定记录不进提交（AP-41）'

/** governance/.gitignore 缺的行补上；写不了不拦写动作 */
export function ensureGovernanceIgnore(govDir: string): void {
  const file = path.join(govDir, '.gitignore')
  try {
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    const have = new Set(text.split(/\r?\n/).map(l => l.trim()))
    const miss = GOVERNANCE_IGNORE.filter(l => !have.has(l))
    if (!miss.length) return
    fs.mkdirSync(govDir, { recursive: true })
    const prefix = text ? (text.endsWith('\n') ? '' : '\n') : `${HEAD}\n`
    fs.appendFileSync(file, `${prefix}${miss.join('\n')}\n`)
  } catch {
    /* 只读目录等：忽略 */
  }
}
