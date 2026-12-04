/**
 * 治理存储（Node 侧，docs/architecture/governance.md §3）：项目下 governance/ 的基线与拦截记录。
 * 不属于描述：readModelDir 跳过这个目录（ADR-0015）。基线只由命令行生成（U7）；拦截记录只追加（Q4）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { SKETCHES_DIR, compareOwned, isOwnedFile, type Issue, type Baseline, type ClarityCounts, type LedgerEntry, type OwnedRecord } from '../../src/model'
import { DESIGNS_DIR, GOVERNANCE_DIR, isModelFile } from '../readModelDir'
import { resolveProjectDir } from '../modelProjects'
import { ensureGovernanceIgnore } from './ignore'

export { GOVERNANCE_DIR }
export const BASELINE_FILE = 'baseline.json'
const LEDGER_FILE = 'ledger.jsonl'
/** X6：人拥有文件的指纹 */
export const OWNED_FILE = 'owned.json'
/** 页面只取最近这么多行拦截记录 */
export const LEDGER_PAGE_LIMIT = 2000

/** 项目的描述目录；注册表定位不到时退回主模型根下的旧路径（读侧找不到、写侧由上层先校验项目存在） */
export const projectPath = (modelRoot: string, project: string, env: NodeJS.ProcessEnv = process.env) =>
  resolveProjectDir(modelRoot, project, env) ?? path.join(modelRoot, project)

export const governanceDir = (modelRoot: string, project: string, env: NodeJS.ProcessEnv = process.env) =>
  path.join(projectPath(modelRoot, project, env), GOVERNANCE_DIR)

export function readBaseline(dir: string): Baseline | null {
  try {
    const b = JSON.parse(fs.readFileSync(path.join(dir, BASELINE_FILE), 'utf8')) as Baseline
    return Array.isArray(b.violations) && b.cyclicity ? b : null
  } catch {
    return null
  }
}

/** U7：键排序、缩进两格，便于评审差异 */
export function writeBaseline(dir: string, baseline: Baseline): string {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, BASELINE_FILE)
  fs.writeFileSync(file, `${JSON.stringify({ ...baseline, violations: [...baseline.violations].sort() }, null, 2)}\n`)
  return file
}

/** L53：量具进程输出里结果那一行的前缀 */
export const CLARITY_MARK = 'CLARITY_JSON'
/** L53：量具（测试工具，tests/layout/clarity/measure-cli.ts）的位置，相对包目录 */
export const CLARITY_PROBE = 'tests/layout/clarity/measure-cli.ts'

/**
 * L53（ADR-0077）：量一个项目当前描述的线的清晰度（L30 的三组计数）。量具要跑整条布局，属测试工具、不在被描述的系统里，
 * 所以起一个进程调用它（同调用 git），接入层不引布局代码。量具不在（发布产物）或失败时抛错，由调用方决定怎么报
 */
export function measureClarityProcess(root: string, modelRoot: string, project: string, env: NodeJS.ProcessEnv = process.env): ClarityCounts {
  const probe = path.join(root, CLARITY_PROBE)
  if (!fs.existsSync(probe)) throw new Error(`量具不在：${CLARITY_PROBE}`)
  const out = execFileSync(path.join(root, 'node_modules', '.bin', 'vite-node'), [probe, '--', modelRoot, project], {
    cwd: root,
    env,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString('utf8')
  const line = out
    .split('\n')
    .reverse()
    .find(l => l.startsWith(`${CLARITY_MARK} `))
  if (!line) throw new Error('量具没有给出结果')
  return JSON.parse(line.slice(CLARITY_MARK.length + 1)) as ClarityCounts
}

/**
 * LG-1（ADR-0094「ledger」）：智能体的写前判定与重新扫描（check_dependency、rescan）记在哪——本机开发写 git 不跟踪的 ledger.local.jsonl
 * （包的 .gitignore 忽略），不把记录写进提交；执行机（GIX runner 的环境给 ARCH_LEDGER=tracked）照旧写入库的 ledger.jsonl。
 * 页面写入（确认、草图、提前生效、归档）的记录不受影响，仍写 ledger.jsonl
 */
export const LEDGER_LOCAL_FILE = 'ledger.local.jsonl'
export const ledgerFileFor = (env: NodeJS.ProcessEnv = process.env) => (env.ARCH_LEDGER === 'tracked' ? LEDGER_FILE : LEDGER_LOCAL_FILE)

function readLines(file: string): LedgerEntry[] {
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const out: LedgerEntry[] = []
  for (const l of text.split('\n').filter(Boolean)) {
    try {
      out.push(JSON.parse(l) as LedgerEntry)
    } catch {
      /* 坏行跳过 */
    }
  }
  return out
}

/** Q4：最近 limit 行（入库的与本机的两份合起来，按时间排）；坏行跳过 */
export function readLedger(dir: string, limit?: number): LedgerEntry[] {
  const local = readLines(path.join(dir, LEDGER_LOCAL_FILE))
  const all = readLines(path.join(dir, LEDGER_FILE))
  if (local.length) all.push(...local)
  // 同一时间的保持原序（稳定排序）
  if (local.length) all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  return limit ? all.slice(-limit) : all
}

export function appendLedger(dir: string, entry: LedgerEntry, file: string = LEDGER_FILE): void {
  fs.mkdirSync(dir, { recursive: true })
  if (file === LEDGER_LOCAL_FILE) ensureGovernanceIgnore(dir)
  fs.appendFileSync(path.join(dir, file), `${JSON.stringify(entry)}\n`)
}

// ── X6：人拥有文件的指纹 ──

export function readOwned(dir: string): OwnedRecord | null {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(dir, OWNED_FILE), 'utf8')) as OwnedRecord
    return r && typeof r.files === 'object' && r.files ? r : null
  } catch {
    return null
  }
}

/** 键排序、缩进两格，便于评审差异 */
export function writeOwned(dir: string, record: OwnedRecord): string {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, OWNED_FILE)
  const files = Object.fromEntries(Object.entries(record.files).sort(([a], [b]) => a.localeCompare(b)))
  fs.writeFileSync(file, `${JSON.stringify({ updatedAt: record.updatedAt, files }, null, 2)}\n`)
  return file
}

export const ownedFingerprint = (text: string): string => createHash('sha1').update(text).digest('hex')

/** 项目下人拥有的文件（isOwnedFile，含 designs/<设计>/ 下的草图与元信息）及其指纹：路径相对项目描述目录 */
export function ownedHashes(projectDir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const add = (rel: string) => {
    if (isOwnedFile(rel)) out[rel] = ownedFingerprint(fs.readFileSync(path.join(projectDir, rel), 'utf8'))
  }
  if (!fs.existsSync(projectDir)) return out
  for (const ent of fs.readdirSync(projectDir, { withFileTypes: true })) {
    if (ent.isFile() && isModelFile(ent.name)) add(ent.name)
    else if (ent.isDirectory() && ent.name === 'intent') for (const f of fs.readdirSync(path.join(projectDir, 'intent'))) add(`intent/${f}`)
    // M34：原则目录 principles/{goals,principles}.yaml 与 principles/conclusions/*.yaml
    else if (ent.isDirectory() && ent.name === 'principles')
      for (const f of fs.readdirSync(path.join(projectDir, 'principles'), { withFileTypes: true })) {
        if (f.isFile()) add(`principles/${f.name}`)
        else if (f.isDirectory() && f.name === 'conclusions')
          for (const g of fs.readdirSync(path.join(projectDir, 'principles', 'conclusions'))) add(`principles/conclusions/${g}`)
      }
    else if (ent.isDirectory() && ent.name === DESIGNS_DIR)
      for (const d of fs.readdirSync(path.join(projectDir, DESIGNS_DIR), { withFileTypes: true })) {
        if (!d.isDirectory()) continue
        for (const f of fs.readdirSync(path.join(projectDir, DESIGNS_DIR, d.name), { withFileTypes: true })) {
          if (f.isFile()) add(`${DESIGNS_DIR}/${d.name}/${f.name}`)
          // X9：设计的草图 designs/<设计>/sketches/<mount>.yaml
          else if (f.isDirectory() && f.name === SKETCHES_DIR)
            for (const g of fs.readdirSync(path.join(projectDir, DESIGNS_DIR, d.name, SKETCHES_DIR))) add(`${DESIGNS_DIR}/${d.name}/${SKETCHES_DIR}/${g}`)
        }
      }
  }
  return out
}

/** G0-1 c：起草中（draft / reviewing）设计的草图目录前缀——不登记指纹、不比对 */
export function draftSketchPrefixes(projectDir: string): string[] {
  const root = path.join(projectDir, DESIGNS_DIR)
  if (!fs.existsSync(root)) return []
  const out: string[] = []
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    let status = 'draft'
    try {
      const m = /^\s*status:\s*['"]?([a-z]+)/m.exec(fs.readFileSync(path.join(root, d.name, 'design.yaml'), 'utf8'))
      if (m) status = m[1]
    } catch {
      continue
    }
    if (status === 'draft' || status === 'reviewing') out.push(`${DESIGNS_DIR}/${d.name}/${SKETCHES_DIR}/`)
  }
  return out
}

/** X6 + G0-1 c：项目的指纹比对（lint:model、agent 接口、页面同一口径） */
export function ownedIssues(modelRoot: string, project: string): Issue[] {
  const dir = projectPath(modelRoot, project)
  return compareOwned(readOwned(governanceDir(modelRoot, project)), ownedHashes(dir), draftSketchPrefixes(dir))
}

/** `arch own --files` 的一条路径不能登记（不是人拥有的文件、越出描述目录） */
export class OwnedFilesError extends Error {}

/**
 * 命令行 arch own：把全部人拥有文件的指纹写进 owned.json（执行条件见 ADR-0094：人，或 GIX 卡上有人的决定后的执行机）。
 * OW-1（契约 X6 §6.5，56 §6-1）：给了 only（`--files`，路径相对描述目录）时只登记这些文件——其余条目原样保留；
 * 文件已删的去掉它的条目；不是人拥有的文件（isOwnedFile）、绝对路径、带 `..` 的整条拒绝，什么都不写
 */
export function registerOwned(
  modelRoot: string,
  project: string,
  at = new Date().toISOString(),
  only?: readonly string[],
): { file: string; files: string[]; removed: string[] } {
  const dir = projectPath(modelRoot, project)
  if (!only) {
    const drafts = draftSketchPrefixes(dir)
    const files = Object.fromEntries(Object.entries(ownedHashes(dir)).filter(([f]) => !drafts.some(p => f.startsWith(p))))
    const file = writeOwned(governanceDir(modelRoot, project), { updatedAt: at, files })
    return { file, files: Object.keys(files).sort(), removed: [] }
  }
  const wanted = [...new Set(only.map(f => f.trim().replace(/^\.\//, '')).filter(Boolean))]
  if (!wanted.length) throw new OwnedFilesError('--files 没给文件：写成逗号分隔、相对描述目录的路径，如 intent/strata.yaml,rules.yaml')
  for (const rel of wanted) {
    if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..'))
      throw new OwnedFilesError(`「${rel}」要写相对描述目录的路径，不能越出它`)
    if (!isOwnedFile(rel)) throw new OwnedFilesError(`「${rel}」不是人拥有的文件（04 §3）：arch own 只登记草图、规则、忽略清单等人拥有的文件`)
  }
  const prev = readOwned(governanceDir(modelRoot, project))
  const files = { ...(prev?.files ?? {}) }
  const removed: string[] = []
  for (const rel of wanted) {
    const full = path.join(dir, rel)
    if (fs.existsSync(full)) files[rel] = ownedFingerprint(fs.readFileSync(full, 'utf8'))
    else if (rel in files) {
      delete files[rel]
      removed.push(rel)
    } else throw new OwnedFilesError(`「${rel}」不存在，也没登记过`)
  }
  const file = writeOwned(governanceDir(modelRoot, project), { updatedAt: at, files })
  return { file, files: wanted.filter(f => !removed.includes(f)).sort(), removed }
}

/** 写入端点写完一个人拥有的文件后更新它的指纹；没有 owned.json 时新建、只含这一项（其余待人登记） */
export function touchOwned(modelRoot: string, project: string, rel: string, at = new Date().toISOString()): void {
  if (!isOwnedFile(rel)) return
  const dir = governanceDir(modelRoot, project)
  const prev = readOwned(dir)
  const full = path.join(projectPath(modelRoot, project), rel)
  const files = { ...(prev?.files ?? {}) }
  if (fs.existsSync(full)) files[rel] = ownedFingerprint(fs.readFileSync(full, 'utf8'))
  else delete files[rel]
  writeOwned(dir, { updatedAt: at, files })
}

/** U7：源码根目录的 git 提交；不是 git 仓库时为 undefined */
export function sourceCommit(root: string): string | undefined {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return undefined
  }
}
