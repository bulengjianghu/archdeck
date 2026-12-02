/**
 * 写事务（WR-5，agent-interface §2）：一次写动作是一个事务，唯一提交点是日志状态写成 committed。
 * - 写锁 governance/.write.lock：O_EXCL 创建；只凭「本机且持有进程已不在」接管，不凭时间；接管先 rename 挪走再核 owner，不删别人的新锁；
 *   提交前重读锁确认仍是自己。
 * - 算：写入函数在项目描述目录的临时副本（overlay）上跑——拒绝都在这一步定，真目录一个字节都不碰；跑完把副本与真目录逐文件比，得出要换的文件。
 * - 准备 → 换上 → 追加决定记录 → 提交（committed）→ 清理；任何一步前中断由 recoverJournal 回滚（prepared）或前滚（committed）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { DECISIONS_FILE, type ErrorCode } from '../../src/model'
import { GOVERNANCE_DIR } from '../readModelDir'
import { ensureGovernanceIgnore } from './ignore'

/** 没跑成（退出 2）：什么都没写 */
/** 描述写不进去（解析失败、对象不存在）：调用方转成拒绝；model.ts 再导出 */
export class WriteError extends Error {}

export class WriteFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly hint?: string,
  ) {
    super(message)
  }
}

/** DR-5：关口动作缺人的原话（函数本身就拒，不只在命令行层校验） */
export class SaidRequired extends WriteFailure {
  constructor(message: string) {
    super('said-required', message, '原话只能填人在对话里说的话')
  }
}

export const LOCK_FILE = '.write.lock'
export const JOURNAL_FILE = '.write-journal.json'
/** 原话超长时的全文（DR-2） */
export const DECISION_TEXT_DIR = 'decisions'
const LOCK_WAIT_MS = 5000
const LOCK_RETRY_MS = 100

/** 不进副本、不参与比对的路径（相对项目描述目录）：决定记录与原话全文由事务另写；锁、日志、本机记录不归事务 */
export function isTxExcluded(rel: string): boolean {
  const g = `${GOVERNANCE_DIR}/`
  if (!rel.startsWith(g)) return /\.tx-[0-9a-f]+\.(tmp|bak)$/.test(rel)
  const name = rel.slice(g.length)
  return (
    name === DECISIONS_FILE ||
    name.startsWith(`${DECISION_TEXT_DIR}/`) ||
    name.startsWith(LOCK_FILE) ||
    name === JOURNAL_FILE ||
    name === 'ledger.local.jsonl' ||
    /\.tx-[0-9a-f]+\.(tmp|bak)$/.test(name)
  )
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

interface LockBody {
  owner: string
  pid: number
  host: string
  startedAt: string
}

const readLock = (file: string): LockBody | null => {
  try {
    const b = JSON.parse(fs.readFileSync(file, 'utf8')) as LockBody
    return typeof b.owner === 'string' && typeof b.pid === 'number' && typeof b.host === 'string' ? b : null
  } catch {
    return null
  }
}

/** 持有者已死：本机、pid 不在（kill 0 报 ESRCH） */
function holderDead(b: LockBody): boolean {
  if (b.host !== os.hostname()) return false
  try {
    process.kill(b.pid, 0)
    return false
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ESRCH'
  }
}

export interface Lock {
  file: string
  owner: string
}

/** 取锁（WR-5 第 1 步）；拿不到退出 2、io */
export function acquireLock(govDir: string, opts: { waitMs?: number } = {}): Lock {
  fs.mkdirSync(govDir, { recursive: true })
  ensureGovernanceIgnore(govDir)
  const file = path.join(govDir, LOCK_FILE)
  const owner = randomBytes(16).toString('hex')
  const body: LockBody = { owner, pid: process.pid, host: os.hostname(), startedAt: new Date().toISOString() }
  const deadline = Date.now() + (opts.waitMs ?? LOCK_WAIT_MS)
  for (;;) {
    try {
      const fd = fs.openSync(file, 'wx')
      fs.writeSync(fd, JSON.stringify(body))
      fs.closeSync(fd)
      return { file, owner }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw new WriteFailure('io', `写锁建不了：${(e as Error).message}`)
    }
    const held = readLock(file)
    if (held && held.host !== os.hostname())
      throw new WriteFailure('io', `写锁由另一台机器（${held.host}）持有：确认那边没有在写后，由人删掉 ${path.relative(process.cwd(), file)}`)
    if (held && holderDead(held)) takeOver(file, held, owner)
    else {
      if (Date.now() > deadline) throw new WriteFailure('io', `等写锁超时（${(opts.waitMs ?? LOCK_WAIT_MS) / 1000} s）：另一个写动作还在进行`)
      sleep(LOCK_RETRY_MS)
    }
  }
}

/** 接管死锁：rename 挪走再核 owner；挪走的不是判为失效的那一份（别人刚建的新锁）就放回去 */
function takeOver(file: string, dead: LockBody, me: string): void {
  const moved = `${file}.stale-${me}`
  try {
    fs.renameSync(file, moved)
  } catch {
    return // 别人先挪走了：回去重新排队
  }
  const got = readLock(moved)
  if (got?.owner === dead.owner) {
    fs.rmSync(moved, { force: true })
    return
  }
  try {
    fs.linkSync(moved, file)
    fs.rmSync(moved, { force: true })
  } catch {
    // 原名又被占：挪走的这把只在持有者确实已死时才删
    if (got && !holderDead(got)) throw new WriteFailure('io', '接管写锁时撞上了另一个写动作，什么都没写，请重试')
    fs.rmSync(moved, { force: true })
  }
}

export function releaseLock(lock: Lock): void {
  if (readLock(lock.file)?.owner === lock.owner) fs.rmSync(lock.file, { force: true })
}

const stillMine = (lock: Lock) => readLock(lock.file)?.owner === lock.owner

// ── 副本与比对 ──

/** 项目描述目录的临时副本（不含 isTxExcluded 的路径）；返回副本的 model 根 */
export function makeOverlay(projectDir: string, project: string): { root: string; dir: string; dispose: () => void } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-write-'))
  const dir = path.join(root, project)
  fs.cpSync(projectDir, dir, {
    recursive: true,
    filter: src => {
      const rel = path.relative(projectDir, src).split(path.sep).join('/')
      return !rel || !isTxExcluded(rel)
    },
  })
  return { root, dir, dispose: () => fs.rmSync(root, { recursive: true, force: true }) }
}

function walk(dir: string, rel = '', out = new Map<string, string>()): Map<string, string> {
  if (!fs.existsSync(dir)) return out
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${ent.name}` : ent.name
    if (isTxExcluded(r)) continue
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) walk(full, r, out)
    else if (ent.isFile()) out.set(r, full)
  }
  return out
}

/** 副本相对真目录改了哪些文件：内容（新建或改）或 null（删） */
export function diffOverlay(realDir: string, overlayDir: string): Map<string, string | null> {
  const real = walk(realDir)
  const next = walk(overlayDir)
  const out = new Map<string, string | null>()
  for (const [rel, full] of next) {
    const after = fs.readFileSync(full)
    const was = real.get(rel)
    if (!was || !fs.readFileSync(was).equals(after)) out.set(rel, after.toString('utf8'))
  }
  for (const rel of real.keys()) if (!next.has(rel)) out.set(rel, null)
  return out
}

// ── 提交与恢复 ──

interface JournalEntry {
  path: string
  tmp: string | null
  backup: string | null
}
interface Journal {
  state: 'prepared' | 'committed'
  owner: string
  files: JournalEntry[]
  decisionsSize: number
  line: string
}

function writeJson(file: string, value: unknown): void {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value))
  fs.renameSync(tmp, file)
}

/** 第 0 步恢复：prepared 回滚（文件改回备份、新建的删掉、记录截断回原长度），committed 前滚（只清理） */
export function recoverJournal(projectDir: string): 'none' | 'rolled-back' | 'rolled-forward' {
  const gov = path.join(projectDir, GOVERNANCE_DIR)
  const jf = path.join(gov, JOURNAL_FILE)
  if (!fs.existsSync(jf)) return 'none'
  let j: Journal
  try {
    j = JSON.parse(fs.readFileSync(jf, 'utf8')) as Journal
  } catch {
    throw new WriteFailure('io', `写日志 ${GOVERNANCE_DIR}/${JOURNAL_FILE} 损坏：由人核对后删掉`)
  }
  const abs = (rel: string) => path.join(projectDir, rel)
  if (j.state === 'committed') {
    for (const f of j.files) if (f.backup) fs.rmSync(abs(f.backup), { force: true })
    fs.rmSync(jf, { force: true })
    return 'rolled-forward'
  }
  for (const f of [...j.files].reverse()) {
    if (f.tmp) fs.rmSync(abs(f.tmp), { force: true })
    if (f.backup && fs.existsSync(abs(f.backup))) fs.renameSync(abs(f.backup), abs(f.path))
    else if (!f.backup) fs.rmSync(abs(f.path), { force: true })
  }
  const df = path.join(gov, DECISIONS_FILE)
  if (fs.existsSync(df) && fs.statSync(df).size > j.decisionsSize) fs.truncateSync(df, j.decisionsSize)
  fs.rmSync(jf, { force: true })
  return 'rolled-back'
}

/** 测试注入：在第几步之后模拟中断（抛出），用来验收恢复 */
export type CrashPoint = 'prepared' | 'swapped' | 'appended' | 'committed'

/**
 * WR-5 第 3–7 步：files 为相对项目描述目录的路径 → 新内容（null = 删）；line 为决定记录那一行（不含换行）。
 * 失败（磁盘满、权限、锁被误接管）当场回滚，抛 WriteFailure（io）。
 */
export function commitTx(projectDir: string, lock: Lock, files: ReadonlyMap<string, string | null>, line: string, crash?: CrashPoint): void {
  const gov = path.join(projectDir, GOVERNANCE_DIR)
  fs.mkdirSync(gov, { recursive: true })
  const jf = path.join(gov, JOURNAL_FILE)
  const df = path.join(gov, DECISIONS_FILE)
  const abs = (rel: string) => path.join(projectDir, rel)
  const tag = lock.owner.slice(0, 12)
  const entries: JournalEntry[] = [...files].map(([rel, content]) => ({
    path: rel,
    tmp: content === null ? null : `${rel}.tx-${tag}.tmp`,
    backup: fs.existsSync(abs(rel)) ? `${rel}.tx-${tag}.bak` : null,
  }))
  const journal: Journal = { state: 'prepared', owner: lock.owner, files: entries, decisionsSize: fs.existsSync(df) ? fs.statSync(df).size : 0, line }
  try {
    // 3. 准备：临时文件与日志
    for (const e of entries) {
      if (!e.tmp) continue
      fs.mkdirSync(path.dirname(abs(e.tmp)), { recursive: true })
      fs.writeFileSync(abs(e.tmp), files.get(e.path) as string)
    }
    writeJson(jf, journal)
    if (crash === 'prepared') throw new Error('crash:prepared')
    // 4. 换上
    for (const e of entries) {
      if (e.backup) fs.renameSync(abs(e.path), abs(e.backup))
      if (e.tmp) fs.renameSync(abs(e.tmp), abs(e.path))
    }
    if (crash === 'swapped') throw new Error('crash:swapped')
    // 5. 追加记录（单次写入一行）
    fs.appendFileSync(df, `${line}\n`)
    if (crash === 'appended') throw new Error('crash:appended')
    // 持有者自检
    if (!stillMine(lock)) throw new WriteFailure('io', '写锁在写入途中被别的进程接管，已撤回，什么都没写')
    // 6. 提交
    writeJson(jf, { ...journal, state: 'committed' })
    if (crash === 'committed') throw new Error('crash:committed')
  } catch (e) {
    if (crash && e instanceof Error && e.message.startsWith('crash:')) throw e
    recoverJournal(projectDir)
    if (e instanceof WriteFailure) throw e
    throw new WriteFailure('io', `写盘失败，已撤回、什么都没写：${(e as Error).message}`)
  }
  // 7. 清理（之后中断由恢复前滚）
  recoverJournal(projectDir)
  // 删掉的文件留下的空目录（如删掉的最后一张草图）不清——与旧写法一致
}
