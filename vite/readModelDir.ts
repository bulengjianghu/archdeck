/**
 * 读取架构描述（Node 侧，供 Vite 插件与命令行校验共用）。
 *
 * 目录约定：主模型根目录（默认 model/，ADR-0001）下每个子目录是一个项目，子目录里有 system.yaml 才算项目；
 * 被描述项目也可以把描述放进自己仓库根的 archdeck/ 目录，由项目注册表（vite/modelProjects.ts）按工作区扫描发现。
 *   model/archdeck/ → 项目 archdeck
 * 项目目录下的 designs/<设计 ID>/ 是设计版本（ADR-0002）：design.yaml 为人拥有的元信息，r1/、r2/… 为每轮完整快照，
 * 轮次从目录发现、每轮说明在 r<N>/revision.yaml（E8，ADR-0024）；读取当前版本时跳过 designs/。
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { isProjectId, projectDirs, resolveProjectDir } from './modelProjects'
import {
  CHANGE_KIND_LABELS,
  DESIGN_STATUSES,
  REVISION_FILE,
  ROOT_MOUNT,
  SKETCHES_DIR,
  SKETCH_REVISION,
  changeSummary,
  checkSketches,
  compareDesign,
  diffModels,
  flattenSketch,
  isArchived,
  isExplainerFile,
  EXPLAINERS_DIR,
  designExplainerTargetOf,
  isTranscriptProposal,
  isSketchFile,
  load,
  loadModel,
  parseDesignSketches,
  revisionNumber,
  sketchLineage,
  versionLabel,
} from '../src/model'
import type {
  AcceptedDeviation,
  DesignInfo,
  DesignApproval,
  DesignEstimate,
  DesignStatus,
  Issue,
  ModelCommit,
  ModelIndex,
  ProjectHealth,
  ProjectSummary,
  RawFile,
  RevisionInfo,
  TranscriptRecord,
  VersionRef,
} from '../src/model'

export type { ProjectSummary }

export const DESIGNS_DIR = 'designs'
/** 设计的草图目录（X9）：designs/<设计>/sketches/<mount>.yaml */
export { SKETCHES_DIR }
/** 基线与拦截记录（ADR-0015），不属于描述 */
export const GOVERNANCE_DIR = 'governance'

/** 一份可对比的描述：当前版本，或设计的某一轮 */
export interface CompareSource {
  label: string
  dir: string
  files: RawFile[]
}

export interface ModelPayload {
  /** 项目 ID（即子目录名） */
  project: string
  /** 模型目录，相对项目根，仅用于显示 */
  dir: string
  files: RawFile[]
  /** 本项目的全部设计版本，供版本切换 */
  designs?: DesignInfo[]
  /** 改动过本项目描述的最近提交，供版本切换（E5，开发服务器附上） */
  commits?: ModelCommit[]
  /** 打开的是设计版本时给出 */
  version?: VersionRef
  /** 设计版本的对比基线：当前版本、上一轮（若有）、设计的基线（草图版本给出 base.commit 那一版时，05 裁决 3） */
  compare?: { current: CompareSource; previous?: CompareSource; baseline?: CompareSource }
  /** X4：对本版本有约束力的设计草图——当前版本：已定稿、未归档的设计的；设计某一轮：本设计的 */
  sketches?: { design: string; file: RawFile }[]
  /** DV-10：草图版本的「交给 AI」指令 */
  sketchPrompt?: string
  /** X6：当前版本上人拥有文件的指纹比对（owned.changed / owned.unregistered / owned.none），与 lint:model 同口径；核对卡据此出「人拥有的文件改了」并经 R1 交 GIX（联调 64 A-2） */
  ownedIssues?: Issue[]
  /**
   * X7i：草图版本（设计的草图、持久草图）里可编辑的那张草图（相对项目描述目录）、它在载荷里的路径与读取时的指纹，编辑保存时带回比对；
   * 设计有多张草图时为主草图（根挂载的那张，没有时为第一张）
   */
  sketch?: SketchFileRef
  /** X9、X20：设计的全部草图（按挂载点）与各自读取时的指纹——设计级会话与按设计写回用 */
  sketchFiles?: SketchFileRef[]
  /** DL-3：草图版本里设计的改动项编号表（changes.json） */
  changes?: unknown
  /** DL-10：设计说明（notes/） */
  notes?: { file: string; title: string; module?: string; at?: string; text: string }[]
  /** DL-51：设计里落盘的对话（各轮，贴图为 data URL） */
  transcript?: TranscriptRecord[]
  /** DL-66、DL-68：设计记录 notes.yaml 的全文（设计面板读） */
  record?: string
  /** EX-11（R1）：设计里的图解 designs/<设计>/explainers/<目标>.html——目标 → HTML */
  designExplainers?: Record<string, string>
}

/** 一张草图文件：挂载点、相对项目描述目录的路径、在载荷里的路径、读取时的指纹 */
export interface SketchFileRef {
  mount?: string
  file: string
  path?: string
  hash: string
}

/** X7i：草图文件的指纹——与 owned.json 同一算法（SHA-1）；不引治理存储，避免读取 ↔ 治理存储成环 */
export const sketchHash = (text: string): string => createHash('sha1').update(text).digest('hex')

export function isModelFile(file: string): boolean {
  return /\.(ya?ml|json)$/i.test(file)
}

/** 描述目录里随描述载入的文件：YAML / JSON，以及图解 explainers/*.html（EX-1）；rel 为相对项目描述目录的路径 */
export const isDescriptionFile = (rel: string): boolean => isModelFile(rel) || isExplainerFile(rel)

export function readModelDir(dir: string, projectRoot: string): Pick<ModelPayload, 'dir' | 'files'> {
  const files: RawFile[] = []
  const walk = (cur: string) => {
    if (!fs.existsSync(cur)) return
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name)
      // 设计版本不属于当前版本；governance/ 不属于描述；一轮的说明 revision.yaml 不属于描述（E8）
      if (ent.isDirectory() && cur === dir && (ent.name === DESIGNS_DIR || ent.name === GOVERNANCE_DIR)) continue
      if (!ent.isDirectory() && cur === dir && ent.name === REVISION_FILE) continue
      if (ent.isDirectory()) walk(full)
      else {
        const rel = path.relative(dir, full).split(path.sep).join('/')
        if (isDescriptionFile(rel)) files.push({ path: rel, text: fs.readFileSync(full, 'utf8') })
      }
    }
  }
  walk(dir)
  files.sort((a, b) => a.path.localeCompare(b.path))
  return { dir: path.relative(projectRoot, dir) || '.', files }
}

/** 模型根、项目 ID、主根扫描的基础定义在 vite/modelProjects.ts（依赖叶子），这里再导出给既有调用方 */
export { isProjectId, listProjectIds, resolveModelRoot } from './modelProjects'

/** W4（55 §0）：被描述项目的仓库名 system.source.repo（GIX 项目 key 的缺省）；读不到为 null */
export function readSourceRepo(modelRoot: string, id: string): string | null {
  if (!isProjectId(id)) return null
  const dir = resolveProjectDir(modelRoot, id)
  if (!dir) return null
  try {
    const sys = parseYaml(fs.readFileSync(path.join(dir, 'system.yaml'), 'utf8')) as { system?: { source?: { repo?: unknown } } } | null
    const repo = sys?.system?.source?.repo
    return typeof repo === 'string' && repo.trim() ? repo.trim() : null
  } catch {
    return null
  }
}

export function readProject(modelRoot: string, id: string, projectRoot: string): ModelPayload | null {
  const dir = resolveProjectDir(modelRoot, id)
  return dir ? readProjectAt(dir, id, projectRoot) : null
}

/** 读已知描述目录里的项目（不经注册表定位；listProjects 等已拿到目录的调用用） */
export function readProjectAt(dir: string, id: string, projectRoot: string): ModelPayload | null {
  if (!isProjectId(id) || !fs.existsSync(path.join(dir, 'system.yaml'))) return null
  const designs = listDesigns(dir)
  // X3、X4：已定稿、未归档的设计的草图约束当前版本
  const sketches = designs.filter(d => d.sketch && d.status === 'accepted').flatMap(d => designSketches(dir, d.id))
  return { project: id, ...readModelDir(dir, projectRoot), designs, ...(sketches.length ? { sketches } : {}) }
}

/** X9：设计的全部草图文件 designs/<设计>/sketches/*.yaml（按挂载点排序，根挂载在前）；没有时为空 */
export function designSketches(projectDir: string, design: string): { design: string; file: RawFile }[] {
  const dir = path.join(projectDir, DESIGNS_DIR, design, SKETCHES_DIR)
  if (!isProjectId(design) || !fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter(f => /\.ya?ml$/.test(f))
    .sort((a, b) => Number(b.startsWith(`${ROOT_MOUNT}.`)) - Number(a.startsWith(`${ROOT_MOUNT}.`)) || a.localeCompare(b))
    .map(f => ({ design, file: { path: `${DESIGNS_DIR}/${design}/${SKETCHES_DIR}/${f}`, text: fs.readFileSync(path.join(dir, f), 'utf8') } }))
}

/** X9：设计的草图清单（设计面板列出、按设计写回用）：挂载点、路径、指纹 */
export function designSketchFiles(projectDir: string, design: string): SketchFileRef[] {
  return designSketches(projectDir, design).map(({ file }) => {
    const parsed = load([file]).model.sketches[0]
    return {
      ...(parsed ? { mount: parsed.def.mount } : {}),
      file: file.path,
      path: `${SKETCHES_DIR}/${path.basename(file.path)}`,
      hash: sketchHash(file.text),
    }
  })
}

// ── 设计版本 ──

/** 列出项目的设计版本（有 design.yaml 的 designs/<ID>/），按 ID 排序 */
export function listDesigns(projectDir: string): DesignInfo[] {
  const root = path.join(projectDir, DESIGNS_DIR)
  if (!fs.existsSync(root)) return []
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter(e => e.isDirectory() && isProjectId(e.name) && fs.existsSync(path.join(root, e.name, 'design.yaml')))
    .map(e => readDesignInfo(path.join(root, e.name), e.name))
    .sort((a, b) => a.id.localeCompare(b.id))
}

/** 读 design.yaml；格式问题记入 problems，不抛错 */
export function readDesignInfo(designDir: string, id: string): DesignInfo {
  const problems: string[] = []
  let raw: Record<string, unknown> = {}
  try {
    const doc = parseYaml(fs.readFileSync(path.join(designDir, 'design.yaml'), 'utf8')) as { design?: unknown } | null
    if (doc?.design && typeof doc.design === 'object') raw = doc.design as Record<string, unknown>
    else problems.push('design.yaml 缺少顶层键 design')
  } catch (e) {
    problems.push(`design.yaml 解析失败：${e instanceof Error ? e.message.split('\n')[0] : String(e)}`)
  }
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
  if (raw.id !== undefined && raw.id !== id) problems.push(`design.id「${String(raw.id)}」与目录名「${id}」不一致，以目录名为准`)
  let status = raw.status as DesignStatus
  if (!DESIGN_STATUSES.includes(status)) {
    if (raw.status !== undefined) problems.push(`status 取值必须是 ${DESIGN_STATUSES.join(' / ')} 之一`)
    status = 'draft'
  }
  // E8：轮次从目录发现（按 N 的数字排序），说明读该轮的 revision.yaml；design.yaml 的 revisions[] 只按 id 对上 feedback（旧设计的说明照常合并）
  const listed = new Map<string, Record<string, unknown>>()
  for (const r of Array.isArray(raw.revisions) ? (raw.revisions as Record<string, unknown>[]) : []) {
    const rid = str(r?.id)
    if (!rid || !isProjectId(rid)) problems.push(`revisions 中有轮次缺少合法的 id`)
    else listed.set(rid, r)
  }
  const dirs = listRevisionDirs(designDir)
  for (const rid of listed.keys()) if (!dirs.includes(rid)) problems.push(`轮次 ${rid} 缺少快照目录 ${rid}/system.yaml，已忽略`)
  const date = (v: unknown) => str(v) ?? (v instanceof Date ? v.toISOString().slice(0, 10) : undefined)
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((q): q is string => typeof q === 'string') : undefined)
  const revisions: RevisionInfo[] = dirs.map(rid => {
    const r = listed.get(rid) ?? {}
    const note = readRevisionNote(designDir, rid)
    problems.push(...note.problems)
    const both = (['date', 'summary', 'questions'] as const).filter(k => r[k] !== undefined && note[k] !== undefined)
    if (both.length)
      problems.push(
        `轮次 ${rid} 的 ${both.join('、')} 在 design.yaml 与 ${rid}/${REVISION_FILE} 两处都写了，以 ${REVISION_FILE} 为准；design.yaml 只留 feedback（E8）`,
      )
    return {
      id: rid,
      date: note.date ?? date(r.date),
      summary: note.summary ?? str(r.summary),
      questions: note.questions ?? strings(r.questions),
      feedback: str(r.feedback),
    }
  })
  const base = raw.base && typeof raw.base === 'object' ? (raw.base as DesignInfo['base']) : undefined
  // DV-9：adr 为一个或多个路径
  const adrRaw = typeof raw.adr === 'string' ? [raw.adr] : Array.isArray(raw.adr) ? raw.adr : []
  const adr = adrRaw.filter((a): a is string => typeof a === 'string' && !!a.trim())
  if (raw.adr !== undefined && (!adr.length || adr.length !== adrRaw.length)) problems.push('adr 必须是路径字符串或路径列表')
  // X4：认可的偏差
  const accepted: AcceptedDeviation[] = []
  for (const a of Array.isArray(raw.accepted) ? (raw.accepted as Record<string, unknown>[]) : []) {
    const deviation = str(a?.deviation)
    const reason = str(a?.reason)
    if (deviation && reason) accepted.push({ deviation, reason, at: str(a.at) ?? (a.at instanceof Date ? a.at.toISOString().slice(0, 10) : undefined) })
    else problems.push('accepted 中有条目缺少 deviation 或 reason')
  }
  // DL-109、W4-2：写理由放行（kind: inbound）；形状不对的丢掉（与 design status 同口径）
  const waivers = (Array.isArray(raw.waivers) ? (raw.waivers as Record<string, unknown>[]) : [])
    .filter(w => w && w.kind === 'inbound' && typeof w.module === 'string')
    .map(w => ({ kind: 'inbound' as const, module: w.module as string, ...(typeof w.reason === 'string' ? { reason: w.reason } : {}) }))
  // DL-33：认可记录 approval（at、sketches 指纹、withdrawnAt）
  let approval: DesignApproval | undefined
  if (raw.approval !== undefined) {
    const a = raw.approval && typeof raw.approval === 'object' && !Array.isArray(raw.approval) ? (raw.approval as Record<string, unknown>) : null
    if (!a) problems.push('approval 必须是映射（at、sketches、withdrawnAt）')
    else {
      const sk = a.sketches && typeof a.sketches === 'object' && !Array.isArray(a.sketches) ? (a.sketches as Record<string, unknown>) : undefined
      if (a.sketches !== undefined && (!sk || Object.values(sk).some(v => typeof v !== 'string')))
        problems.push('approval.sketches 必须是「草图路径: 指纹」的映射')
      approval = {
        ...(date(a.at) ? { at: date(a.at) } : {}),
        ...(sk ? { sketches: Object.fromEntries(Object.entries(sk).filter((e): e is [string, string] => typeof e[1] === 'string')) } : {}),
        ...(date(a.withdrawnAt) ? { withdrawnAt: date(a.withdrawnAt) } : {}),
      }
    }
  }
  const estimate = readEstimate(designDir, problems)
  const files = designSketchFiles(path.dirname(path.dirname(designDir)), id)
  const sketch = files.length > 0
  const mounts = files.map(f => f.mount ?? '').filter(Boolean)
  const mount = designMount(designDir, str(raw.mount), mounts)
  return {
    id,
    name: str(raw.name) ?? id,
    status,
    ...(mount ? { mount } : {}),
    ...(date(raw.createdAt) ? { createdAt: date(raw.createdAt) } : {}),
    goal: str(raw.goal),
    base,
    ...(adr.length ? { adr } : {}),
    revisions,
    ...(sketch ? { sketch, sketches: files.map(f => ({ mount: f.mount ?? '', file: f.file, hash: f.hash })) } : {}),
    ...(accepted.length ? { accepted } : {}),
    ...(waivers.length ? { waivers } : {}),
    ...(approval ? { approval } : {}),
    ...(estimate ? { estimate } : {}),
    problems,
  }
}

/**
 * 设计的挂载点（第二十八轮波 3 G，议）：design.yaml 的 mount（design new 写入）→ 与 design.yaml 同一次提交加入的草图恰好一张时取它 → 只有一张草图时取它。
 * git 结果按（目录、草图集合）缓存：草图集合不变，建设计时的那张不会变
 */
const mountCache = new Map<string, string | null>()
function designMount(designDir: string, declared: string | undefined, mounts: readonly string[]): string | undefined {
  if (declared && (!mounts.length || mounts.includes(declared))) return declared
  if (!mounts.length) return undefined
  const key = `${designDir}\0${[...mounts].sort().join(',')}`
  if (!mountCache.has(key)) mountCache.set(key, firstAddedSketch(designDir, mounts))
  return mountCache.get(key) ?? (mounts.length === 1 ? mounts[0] : undefined)
}
function firstAddedSketch(designDir: string, mounts: readonly string[]): string | null {
  try {
    const out = execFileSync('git', ['log', '--diff-filter=A', '--reverse', '--format=@%H', '--name-only', '--', 'design.yaml', SKETCHES_DIR], {
      cwd: designDir,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString('utf8')
    // 最早加入草图的那次提交（design new 把 design.yaml 与底稿一起写；design.yaml 先单独提交时也取第一批草图）
    const added =
      out
        .split('@')
        .map(b =>
          b
            .split('\n')
            .slice(1)
            .map(l => /\/sketches\/([^/]+)\.yaml$/.exec(l.trim())?.[1])
            .filter((m): m is string => !!m && mounts.includes(m)),
        )
        .find(b => b.length) ?? []
    return added.length === 1 ? added[0] : null
  } catch {
    return null
  }
}

/** DL-49：认可时的估算记录 designs/<设计>/estimate.json（页面维护、不登记指纹）；坏的记入 problems 并忽略 */
export const ESTIMATE_FILE = 'estimate.json'
function readEstimate(designDir: string, problems: string[]): DesignEstimate | undefined {
  const file = path.join(designDir, ESTIMATE_FILE)
  if (!fs.existsSync(file)) return undefined
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
    const modules = Array.isArray(raw.modules) ? raw.modules.filter((x): x is string => typeof x === 'string') : []
    const cur = raw.current && typeof raw.current === 'object' && !Array.isArray(raw.current) ? (raw.current as Record<string, unknown>) : {}
    const current = Object.fromEntries(Object.entries(cur).filter((e): e is [string, string] => typeof e[1] === 'string'))
    return { ...(typeof raw.at === 'string' ? { at: raw.at } : {}), modules, fresh: raw.fresh === true, current }
  } catch (e) {
    problems.push(`${ESTIMATE_FILE} 解析失败：${e instanceof Error ? e.message.split('\n')[0] : String(e)}`)
    return undefined
  }
}

/** E8：设计目录下的轮次——含 system.yaml 的 r<N>/，按 N 的数字排序（r10 在 r9 之后） */
export function listRevisionDirs(designDir: string): string[] {
  if (!fs.existsSync(designDir)) return []
  return fs
    .readdirSync(designDir, { withFileTypes: true })
    .filter(e => e.isDirectory() && revisionNumber(e.name) !== null && fs.existsSync(path.join(designDir, e.name, 'system.yaml')))
    .map(e => e.name)
    .sort((a, b) => revisionNumber(a)! - revisionNumber(b)!)
}

/** E8：一轮的说明 r<N>/revision.yaml（AI 拥有，顶层键 revision：date、summary、questions）；没有文件时为空 */
export function readRevisionNote(designDir: string, revision: string): { date?: string; summary?: string; questions?: string[]; problems: string[] } {
  const file = path.join(designDir, revision, REVISION_FILE)
  if (!fs.existsSync(file)) return { problems: [] }
  try {
    const doc = parseYaml(fs.readFileSync(file, 'utf8')) as { revision?: Record<string, unknown> } | null
    const r = doc?.revision
    if (!r || typeof r !== 'object') return { problems: [`${revision}/${REVISION_FILE} 缺少顶层键 revision`] }
    const extra = Object.keys(r).filter(k => !['date', 'summary', 'questions'].includes(k))
    return {
      ...(typeof r.date === 'string' ? { date: r.date } : r.date instanceof Date ? { date: r.date.toISOString().slice(0, 10) } : {}),
      ...(typeof r.summary === 'string' ? { summary: r.summary } : {}),
      ...(Array.isArray(r.questions) ? { questions: r.questions.filter((q): q is string => typeof q === 'string') } : {}),
      problems: extra.length ? [`${revision}/${REVISION_FILE} 不认识的字段：${extra.join('、')}`] : [],
    }
  } catch (e) {
    return { problems: [`${revision}/${REVISION_FILE} 解析失败：${e instanceof Error ? e.message.split('\n')[0] : String(e)}`] }
  }
}

/** 读设计版本的某一轮，附带对比基线（当前版本与上一轮）与本设计的草图；轮次为 sketch 时读草图版本（DV-10）；不存在返回 null */
export function readDesignRevision(
  modelRoot: string,
  project: string,
  design: string,
  revision: string,
  projectRoot: string,
  opts: SketchVersionOptions = {},
): ModelPayload | null {
  if (revision === SKETCH_REVISION) return readSketchVersion(modelRoot, project, design, projectRoot, projectRoot, opts)
  const current = readProject(modelRoot, project, projectRoot)
  if (!current || !isProjectId(design) || !isProjectId(revision)) return null
  const projectDir = resolveProjectDir(modelRoot, project)
  if (!projectDir) return null
  const info = current.designs?.find(d => d.id === design)
  const at = info?.revisions.findIndex(r => r.id === revision) ?? -1
  if (!info || at < 0) return null
  const designDir = path.join(projectDir, DESIGNS_DIR, design)
  const prev = info.revisions[at - 1]
  const sketches = designSketches(projectDir, design)
  // T2b 裁决 1：轮次也带基线（base.commit 那一版描述），基线漂移一律比两版描述的 source.commit；读不到时省略
  const base = baselineSource(projectDir, current.dir, info.base?.commit, opts)
  return {
    project,
    ...readModelDir(path.join(designDir, revision), projectRoot),
    designs: current.designs,
    version: { design, revision },
    compare: {
      current: { label: '当前版本', dir: current.dir, files: current.files },
      ...(prev ? { previous: { label: versionLabel(info, prev.id), ...readModelDir(path.join(designDir, prev.id), projectRoot) } } : {}),
      ...(base ? { baseline: base } : {}),
    },
    ...(sketches.length ? { sketches } : {}),
  }
}

/**
 * DV-10：草图作为版本——文件 = 当前版本的 system.yaml + 持久草图（intent/）+ 该设计的全部草图（载荷里为 sketches/<mount>.yaml），对比基线为当前版本；
 * 附「交给 AI」的指令（各张草图全文 + 相对基线的变更摘要 + 04 §5「按草图扩展」，docsRoot 缺省为本包根目录）。没有草图时返回 null。
 */
export interface SketchVersionOptions {
  /** L-2：草图文件在上一次提交时的内容（相对项目描述目录的路径 → 文本；没有提交过为 null），「交给 AI」据此附改动摘要；开发服务器经 git 读取 */
  committed?: (projectDir: string, rel: string) => string | null
  /** X17：设计的基线（base.commit 那一版描述的文件）；给了时「交给 AI」附相对基线的变更摘要（按血缘） */
  baseline?: (projectDir: string, commit: string) => RawFile[] | null
}

/** 05 裁决 3、T2b 裁决 1：设计的基线——base.commit 那一版描述（经 opts.baseline 读 git）；没有 base.commit 或读不到时为 null */
function baselineSource(
  projectDir: string,
  dir: string,
  commit: string | undefined,
  opts: SketchVersionOptions,
): { label: string; dir: string; files: RawFile[] } | null {
  const files = commit && opts.baseline ? opts.baseline(projectDir, commit) : null
  return files ? { label: `基线 ${commit!.slice(0, 8)}`, dir: `${dir}@${commit!.slice(0, 8)}`, files } : null
}

/** X46：设计基线的索引，按「目录@提交」缓存一次（同一提交的描述不会变） */
const baselineIndexCache = new Map<string, ModelIndex>()
export function baselineIndex(src: { dir: string; files: RawFile[] }): ModelIndex {
  const hit = baselineIndexCache.get(src.dir)
  if (hit) return hit
  const { index } = loadModel(src.files)
  baselineIndexCache.set(src.dir, index)
  return index
}

export function readSketchVersion(
  modelRoot: string,
  project: string,
  design: string,
  projectRoot: string,
  docsRoot = projectRoot,
  opts: SketchVersionOptions = {},
): ModelPayload | null {
  const current = readProject(modelRoot, project, projectRoot)
  const projectDir = resolveProjectDir(modelRoot, project)
  const sketches = current && projectDir ? designSketches(projectDir, design) : []
  if (!current || !projectDir || !sketches.length) return null
  const designDir = path.join(projectDir, DESIGNS_DIR, design)
  const base = current.files.filter(f => f.path === 'system.yaml' || isSketchFile(f.path))
  const refs = designSketchFiles(projectDir, design)
  const files = sketches.map(s => ({ path: `${SKETCHES_DIR}/${path.basename(s.file.path)}`, text: s.file.text }))
  const info = current.designs?.find(d => d.id === design)
  const baseSrc = baselineSource(projectDir, current.dir, info?.base?.commit, opts)
  const lineageNote = baseSrc ? baselineChanges(baseSrc.files, parseDesignSketches(sketches)) : ''
  const changes = opts.committed
    ? sketches
        .map(s => sketchChanges(base, s.file.path, opts.committed!(projectDir, s.file.path), s.file.text))
        .filter(Boolean)
        .join('\n')
    : ''
  const primary = refs.find(r => r.mount === ROOT_MOUNT) ?? refs[0]
  const stubs = referenceStubs(loadModel(current.files).index, [...base, ...files], baseSrc ? baselineIndex(baseSrc) : null)
  return {
    project,
    dir: path.relative(projectRoot, designDir) || '.',
    files: [...base, ...files, ...(stubs ? [stubs] : [])],
    designs: current.designs,
    version: { design, revision: SKETCH_REVISION },
    // 05 裁决 3：底稿与「相对基线」都读 base.commit 那一版；读不到时省略，相对基线退化为相对当前版本
    compare: {
      current: { label: '当前版本', dir: current.dir, files: current.files },
      ...(baseSrc ? { baseline: baseSrc } : {}),
    },
    sketchPrompt: sketchPrompt(
      design,
      sketches.map(s => ({ path: s.file.path, text: s.file.text })),
      docsRoot,
      changes,
      lineageNote,
    ),
    sketch: primary,
    sketchFiles: refs,
    ...designExtras(projectDir, design),
  }
}

/** DL-3、DL-10：设计目录下页面与 AI 拥有的两样——编号表与设计说明（不登记指纹） */
function designExtras(
  projectDir: string,
  design: string,
): Pick<ModelPayload, 'changes' | 'notes' | 'transcript' | 'record' | 'designExplainers'> {
  const dir = path.join(projectDir, DESIGNS_DIR, design)
  let changes: unknown
  try {
    changes = fs.existsSync(path.join(dir, 'changes.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'changes.json'), 'utf8')) : undefined
  } catch {
    changes = undefined
  }
  const notesDir = path.join(dir, 'notes')
  const notes = fs.existsSync(notesDir)
    ? fs
        .readdirSync(notesDir)
        .filter(f => f.endsWith('.md'))
        .sort()
        .map(f => {
          const text = fs.readFileSync(path.join(notesDir, f), 'utf8')
          const meta = /^>\s*(.+)$/m.exec(text)?.[1] ?? ''
          const module = /模块\s+([\w.:-]+)/.exec(meta)?.[1]
          return { file: `notes/${f}`, title: /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? f.replace(/\.md$/, ''), ...(module ? { module } : {}), text }
        })
    : []
  const transcript = readTranscript(dir)
  const recordPath = path.join(dir, 'notes.yaml')
  const record = fs.existsSync(recordPath) ? fs.readFileSync(recordPath, 'utf8') : undefined
  const explainers = readDesignExplainers(dir)
  return {
    ...(changes !== undefined ? { changes } : {}),
    ...(notes.length ? { notes } : {}),
    ...(transcript.length ? { transcript } : {}),
    ...(record !== undefined ? { record } : {}),
    ...(Object.keys(explainers).length ? { designExplainers: explainers } : {}),
  }
}

/** EX-11（R1）：设计目录下 explainers/ 里的图解（只认一层的 .html，目标 = 文件名）；目标 → HTML，按目标排序 */
export function readDesignExplainers(designDir: string): Record<string, string> {
  const dir = path.join(designDir, EXPLAINERS_DIR)
  const out: Record<string, string> = {}
  if (!fs.existsSync(dir)) return out
  for (const f of fs.readdirSync(dir).sort()) {
    const target = designExplainerTargetOf(f)
    if (target && fs.statSync(path.join(dir, f)).isFile()) out[target] = fs.readFileSync(path.join(dir, f), 'utf8')
  }
  return out
}

/** DL-51：设计里落盘的对话（dialogue/transcript.jsonl，一轮一行；补记的提议卡结果按轮次并进来）；贴图（设计目录里的路径）读成 data URL，超过 5 MB 或读不到的只留名字；坏行跳过 */
const PHOTO_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
function readTranscript(designDir: string): TranscriptRecord[] {
  const file = path.join(designDir, 'dialogue', 'transcript.jsonl')
  if (!fs.existsSync(file)) return []
  const out: TranscriptRecord[] = []
  // 收尾 S3：补记的提议卡结果（{ turn, outcome }，没有 request）按轮次并进那一轮
  const outcomes = new Map<string, NonNullable<TranscriptRecord['outcome']>>()
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line) as {
        at?: string
        turn?: string
        request?: { mode?: string; anchor?: unknown; text?: string; images?: unknown[] }
        result?: { type?: string }
        outcome?: unknown
      }
      if (r.turn && !r.request && isTranscriptProposal(r.outcome)) {
        outcomes.set(r.turn, r.outcome)
        continue
      }
      if (!r.turn || !r.request || !r.result || !['done', 'error', 'stopped'].includes(r.result.type ?? '')) continue
      const images = (r.request.images ?? [])
        .filter((x): x is string => typeof x === 'string')
        .map(rel => {
          const abs = path.resolve(designDir, rel)
          const type = PHOTO_TYPES[path.extname(abs).slice(1).toLowerCase()] ?? 'image/png'
          const ok = abs.startsWith(designDir + path.sep) && fs.existsSync(abs) && fs.statSync(abs).size <= 5 * 1024 * 1024
          return { name: path.basename(rel), type, dataUrl: ok ? `data:${type};base64,${fs.readFileSync(abs).toString('base64')}` : '' }
        })
      out.push({
        ...(r.at ? { at: r.at } : {}),
        turn: r.turn,
        request: { ...(r.request as TranscriptRecord['request']), images },
        result: r.result as TranscriptRecord['result'],
      })
    } catch {
      // 坏行跳过：转录是证据，不是描述，读不出的一行不拦整份
    }
  }
  return out.map(r => (outcomes.has(r.turn) ? { ...r, outcome: outcomes.get(r.turn)! } : r))
}

/** X19：草图版本里的引用文件——草图引用、但草图与持久草图都没有定义的模块（与它们缺的祖先）与参与者，取当前版本的名称与位置，让草图版本自成一份可加载的描述 */
export const REFERENCES_FILE = 'references.yaml'

export function referenceStubs(current: ModelIndex, files: readonly RawFile[], fallback?: ModelIndex | null): RawFile | null {
  const { index } = loadModel(files)
  const need = new Set<string>()
  for (const s of index.model.sketches) {
    for (const r of s.def.relations ?? []) for (const e of [r.from, r.to]) need.add(e)
    for (const x of s.def.interfaces ?? []) if (x.owner) need.add(x.owner)
    if (s.def.mount !== ROOT_MOUNT) need.add(s.def.mount)
  }
  // 草图自己定义了的模块不再从当前版本补（草图里的框挂在挂载点下，挂载点还没补进来时它不在索引里；补了会与草图写的字段重定义，X1）
  const own = new Set(index.model.sketches.flatMap(s => flattenSketch(s).map(m => m.id)))
  const modules: { id: string; name: string; parent?: string; kind?: string; responsibility?: string }[] = []
  const actors: { id: string; name: string; kind: string }[] = []
  const add = (id: string) => {
    if (index.modules.has(id) || own.has(id) || modules.some(m => m.id === id)) return
    // X46：当前版本里没有的再按设计的基线补
    const from = current.modules.has(id) ? current : fallback?.modules.has(id) ? fallback : null
    const m = from?.modules.get(id)
    if (!from || !m) return
    if (m.parentId !== from.rootId) add(m.parentId)
    modules.push({
      id,
      name: m.name,
      ...(m.parentId !== from.rootId ? { parent: m.parentId } : {}),
      ...(m.kind ? { kind: m.kind } : {}),
      ...(m.responsibility ? { responsibility: m.responsibility } : {}),
    })
  }
  for (const id of need) {
    const a = current.actors.get(id) ?? fallback?.actors.get(id)
    if (a && !index.actors.has(id)) actors.push({ id, name: a.name, kind: a.kind })
    else add(id)
  }
  if (!modules.length && !actors.length) return null
  const text = stringifyYaml({ ...(modules.length ? { modules } : {}), ...(actors.length ? { actors } : {}) }, { lineWidth: 0 })
  return { path: REFERENCES_FILE, text: `# 草图引用的外部模块（取自当前版本，只读，X19）\n${text}` }
}

/** X17：设计的各张草图相对基线的变更摘要（按血缘措辞）；没有变更时为空串 */
export function baselineChanges(baselineFiles: readonly RawFile[], sketches: Parameters<typeof compareDesign>[0]): string {
  const { index } = loadModel(baselineFiles)
  return changeSummary(compareDesign(sketches, index, 'baseline').sketches)
}

/**
 * F-52：持久草图交给 AI 时的改动摘要（按血缘）；没有改动时为空串。持久草图本身也进当前版本（X1），
 * 所以对象是去掉这张草图之后的当前版本（其余描述说的样子），否则草图总是和自己一致。它不是偏差（偏差相对完整的当前版本，同 sketchCheck，X17），页面「说明」里同一口径单列一节。
 */
export function intentChanges(currentFiles: readonly RawFile[], file: RawFile): string {
  const { index } = loadModel(currentFiles.filter(f => f.path !== file.path))
  return changeSummary(compareDesign(load([file]).model.sketches, index, 'current').sketches)
}

/** 持久草图版本（ADR-0024）：system.yaml + intent/**，对比基线为当前版本；附该草图文件的指纹（编辑骨架用）与「交给 AI」的指令（F-52） */
export function readIntentVersion(modelRoot: string, project: string, sketchId: string, projectRoot: string): ModelPayload | null {
  const current = readProject(modelRoot, project, projectRoot)
  const rel = `intent/${sketchId}.yaml`
  const file = current?.files.find(f => f.path === rel)
  if (!current || !isProjectId(sketchId) || !file) return null
  return {
    project,
    dir: current.dir,
    files: current.files.filter(f => f.path === 'system.yaml' || isSketchFile(f.path)),
    designs: current.designs,
    version: { intent: sketchId },
    compare: { current: { label: '当前版本', dir: current.dir, files: current.files } },
    sketch: { file: rel, path: rel, hash: sketchHash(file.text) },
    // F-52：持久草图也能交给 AI（草图全文 + 交给 AI 时的改动摘要）
    sketchPrompt: intentPrompt(sketchId, { path: rel, text: file.text }, projectRoot, intentChanges(current.files, file)),
  }
}

/** L-2：草图相对上一次提交的改动摘要（新增 / 修改 / 删除了哪些实体）；没有改动时为空串 */
export function sketchChanges(base: readonly RawFile[], path: string, before: string | null, after: string): string {
  const empty = 'sketch: { id: base, mount: root, modules: [] }\n'
  const at = (text: string) => loadModel([...base, { path, text }]).index
  const lineage = sketchLineage(load([{ path, text: after }]).model.sketches.map(s => s.def))
  const diff = diffModels(at(before ?? empty), at(after), { lineage })
  if (!diff.changes.length) return ''
  const KIND = CHANGE_KIND_LABELS
  const ENTITY: Record<string, string> = { module: '模块', relation: '关系', interface: '接口', dataStructure: '数据结构' }
  return diff.changes
    .map(
      c =>
        `- ${KIND[c.kind]}${ENTITY[c.entity] ?? c.entity}「${c.id}」${c.name && c.name !== c.id ? `（${c.name}）` : ''}${c.fields?.length ? `：${c.fields.join('、')}` : ''}`,
    )
    .join('\n')
}

/** 04 §5「按草图扩展」一节（从本包 docs 截取；读不到时为空串） */
function expandSection(docsRoot: string): string {
  try {
    const doc = fs.readFileSync(path.join(docsRoot, 'docs', '04-description-format.md'), 'utf8')
    const m = /^### 按草图扩展\n([\s\S]*?)(?=^#{1,3} |(?![\s\S]))/m.exec(doc)
    return m ? m[1].trim() : ''
  } catch {
    return ''
  }
}

function promptText(
  title: string,
  intro: string,
  sketches: readonly { path: string; text: string }[],
  sections: readonly [string, string][],
  docsRoot: string,
): string {
  const section = expandSection(docsRoot)
  return [
    title,
    '',
    intro,
    '',
    ...sketches.flatMap(s => [`## 草图（${s.path}）`, '', '```yaml', s.text.trimEnd(), '```', '']),
    ...sections.filter(([, body]) => body).flatMap(([head, body]) => [`## ${head}`, '', body, '']),
    '## 规范（docs/04-description-format.md §5「按草图扩展」）',
    '',
    section || '（读不到 docs/04-description-format.md，请按 04 §5「按草图扩展」一节执行）',
    '',
  ].join('\n')
}

/** DV-10、X20：「交给 AI」的指令——各张草图全文 + 相对基线的变更摘要（按血缘）+ 04 §5「按草图扩展」一节（从本包 docs 截取；读不到时只给草图） */
export function sketchPrompt(design: string, sketches: readonly { path: string; text: string }[], docsRoot: string, changes = '', lineage = ''): string {
  return promptText(
    `# 按草图扩展：设计「${design}」`,
    `请在当前版本上起草设计 \`${design}\` 的下一轮（没有轮次时为 r1）：把当前版本整份复制为新一轮，按下面的草图扩展，草图是约束、不是建议。`,
    sketches,
    [
      ['相对基线的变更（按血缘）', lineage],
      ['本次改动（草图相对上一次提交）', changes],
    ],
    docsRoot,
  )
}

/** F-52：持久草图的「交给 AI」指令——草图全文 + 交给 AI 时的改动摘要（与去掉这张草图后的当前版本比，按血缘；不是偏差，X17）+ 04 §5「按草图扩展」一节 */
export function intentPrompt(id: string, sketch: { path: string; text: string }, docsRoot: string, vsCurrent = ''): string {
  return promptText(
    `# 按草图扩展：持久草图「${id}」`,
    `持久草图 \`${sketch.path}\` 由人拥有，是当前版本的约束：请按它修正当前版本的描述（必要时连同代码），使下面「交给 AI 时的改动摘要」所列在其余描述里落实；草图是约束、不是建议。`,
    [sketch],
    [['交给 AI 时的改动摘要（与去掉这张草图后的当前版本比，按血缘）', vsCurrent]],
    docsRoot,
  )
}

/** X4：有草图的设计的偏差计数——未归档的对最新一轮核验（已定稿的对当前版本），卡片标「偏差 N」 */
function designDeviations(modelRoot: string, project: string, current: ModelIndex, d: DesignInfo, projectRoot: string): DesignInfo['deviations'] | undefined {
  const dir = resolveProjectDir(modelRoot, project)
  if (!dir) return undefined
  const sketches = d.sketch && !isArchived(d.status) ? designSketches(dir, d.id) : []
  if (!sketches.length) return undefined
  const last = d.revisions[d.revisions.length - 1]
  const target = d.status === 'accepted' || !last ? current : loadModel(readModelDir(path.join(dir, DESIGNS_DIR, d.id, last.id), projectRoot).files).index
  const checks = checkSketches(target, parseDesignSketches(sketches), new Map([[d.id, d.accepted ?? []]])).filter(c => c.design === d.id)
  return checks.length ? { errors: checks.reduce((n, c) => n + c.counts.error, 0), warnings: checks.reduce((n, c) => n + c.counts.warning, 0) } : undefined
}

/** 项目列表页用的摘要：直接跑一遍模型层，统计规模与问题数；健康度（Q10）由调用方另算后附上；有草图的设计附偏差计数（X4） */
export function summarizeProject(payload: ModelPayload, health?: ProjectHealth, ctx?: { modelRoot: string; projectRoot: string }): ProjectSummary {
  const { index, issues } = loadModel(payload.files)
  const sys = index.model.system
  const top = (index.childrenOf.get(index.rootId) ?? []).map(id => index.modules.get(id)!)
  return {
    id: payload.project,
    name: sys.name,
    description: sys.description,
    source: sys.source,
    dir: payload.dir,
    // ADR-0052：根声明了分层
    layered: !!index.strata.get(index.rootId)?.length,
    top: top.map(m => ({ id: m.id, name: m.name, abstraction: index.stratumOf.get(m.id)?.abstraction ?? m.abstraction })),
    counts: {
      modules: index.modules.size,
      relations: index.relations.size,
      interfaces: index.interfaces.size,
      dataStructures: index.dataStructures.size,
      actors: index.actors.size,
      scenarios: index.scenarios.size,
    },
    errors: issues.filter(i => i.severity === 'error').length,
    warnings: issues.filter(i => i.severity === 'warning').length,
    ...(health ? { health } : {}),
    designs: (payload.designs ?? []).map(d => {
      const deviations = ctx ? designDeviations(ctx.modelRoot, payload.project, index, d, ctx.projectRoot) : undefined
      return deviations ? { ...d, deviations } : d
    }),
  }
}

/** health：按项目算健康度（开发服务器传 readHealth；读源码与代码事实不属于描述读取）。项目按 ID 排序，与旧的单根扫描一致 */
export function listProjects(modelRoot: string, projectRoot: string, health?: (payload: ModelPayload) => ProjectHealth): ProjectSummary[] {
  return [...projectDirs(modelRoot).entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([id, dir]) => {
      const payload = readProjectAt(dir, id, projectRoot)
      return payload ? [summarizeProject(payload, health?.(payload), { modelRoot, projectRoot })] : []
    })
}
