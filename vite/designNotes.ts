/**
 * 设计说明与编号表的读写（DA-10、CI-2；DL-3、DL-10）：都在设计目录下、AI / 页面拥有、不登记指纹（人拥有指纹门禁不含它们，04 §1）。
 * 读在 readModelDir（草图版本的载荷带上编号表与设计说明）。
 * - 设计说明 `designs/<设计>/notes/<名>.md`：好的对话回答「存为设计说明」，头部几行写标题、模块、状态「目标态 · 未实现」与时间；随设计归档后原样可开。
 * - 编号表 `designs/<设计>/changes.json`：页面维护（保存草图时一并写），号撤回留空不复用。
 * - 设计里的图解 `designs/<设计>/explainers/<目标>.html`（R1，ADR-0069）：页面判别图解块、按设计的索引盖好依据（EX-15）后写过来，
 *   这里只校验目标名与大小（DL-81）；上下文包的图解材料（DL-82）也在这里读。归档复制（EX-16）在 writeModel 的 archiveDesign。
 */
import fs from 'node:fs'
import path from 'node:path'
import { isMap } from 'yaml'
import {
  DESIGN_NOTES_FILE,
  EXPLAINER_BLOCK_LIMIT,
  applyNoteOps,
  designExplainerFile,
  explainTargetOf,
  isArchived,
  isDesignExplainerTarget,
  isNoteOp,
  parseChangeTable,
  parseDesignNotes,
  removeNote,
  serializeNotes,
  updateNote,
  type AgentBlock,
  type Anchor,
  type DesignNotes,
  type ExplainContext,
  type RecordOutcome,
} from '../src/model'
import { DESIGNS_DIR, isProjectId, readDesignExplainers, readDesignInfo } from './readModelDir'
import { WriteError, openDoc, projectDir, save, type WriteResult } from './writeModel'

export const NOTES_DIR = 'notes'
export const CHANGES_FILE = 'changes.json'

const designDir = (modelRoot: string, project: string, design: string) => {
  if (!isProjectId(design)) throw new WriteError(`设计名不合法：${design}`)
  const dir = path.join(projectDir(modelRoot, project), DESIGNS_DIR, design)
  if (!fs.existsSync(path.join(dir, 'design.yaml'))) throw new WriteError(`设计不存在：${design}`)
  return dir
}

/** 文件名：标题里能用的字母数字与汉字，其余成 -；同名时加序号 */
function noteName(dir: string, title: string): string {
  const base =
    title
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'note'
  for (let i = 1; ; i++) {
    const name = `${i === 1 ? base : `${base}-${i}`}.md`
    if (!fs.existsSync(path.join(dir, name))) return name
  }
}

/** DL-10：存为设计说明 */
export function saveNote(
  modelRoot: string,
  project: string,
  design: string,
  input: { title?: unknown; text?: unknown; module?: unknown },
): { ok: true; file: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (!title || !text) throw new WriteError('设计说明要有标题与正文')
  // 正文可带机制图（DL-43，每张 ≤ 64 KB）
  if (text.length > 256 * 1024) throw new WriteError('设计说明太长（上限 256 KB）')
  const module = typeof input.module === 'string' && /^[\w.:-]+$/.test(input.module) ? input.module : undefined
  const dir = path.join(designDir(modelRoot, project, design), NOTES_DIR)
  fs.mkdirSync(dir, { recursive: true })
  const name = noteName(dir, title)
  const head = [`# ${title}`, '', `> 目标态 · 未实现${module ? ` · 模块 ${module}` : ''} · ${new Date().toISOString()}`, '']
  fs.writeFileSync(path.join(dir, name), `${head.join('\n')}\n${text}\n`)
  return { ok: true, file: `${NOTES_DIR}/${name}` }
}

/** DL-3：写编号表（保存草图时一并写） */
export function writeChangeTable(modelRoot: string, project: string, design: string, table: unknown): void {
  const file = path.join(designDir(modelRoot, project, design), CHANGES_FILE)
  fs.writeFileSync(file, `${JSON.stringify(parseChangeTable(table), null, 2)}\n`)
}

/**
 * DL-66–DL-68：设计记录 `designs/<设计>/notes.yaml`（AI 拥有、不登记指纹）的读写。
 * AI 的记录操作在一轮收尾时由 agentTurn 调 applyRecordOps 写（推送「说完」之前，下一轮读盘一定读到）；人在设计面板上的改与删经 editRecord。
 */
export const recordFile = (modelRoot: string, project: string, design: string) => path.join(designDir(modelRoot, project, design), DESIGN_NOTES_FILE)

/** DL-69：设计记录全文（上下文包每轮带上）；没有文件时为 null */
export function readDesignRecord(modelRoot: string, project: string, design: string): string | null {
  try {
    const file = recordFile(modelRoot, project, design)
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  } catch {
    return null
  }
}

const readRecord = (file: string): DesignNotes => parseDesignNotes(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').notes

/** DL-67：一轮里各改动块的记录操作按序写进 notes.yaml；没有记录操作时不碰文件、返回 null */
export function applyRecordOps(
  modelRoot: string,
  project: string,
  design: string,
  blocks: readonly AgentBlock[],
  at = new Date().toISOString(),
): RecordOutcome | null {
  const edits = blocks.filter(b => b.kind === 'edit')
  if (!edits.some(b => b.ops.some(isNoteOp))) return null
  const file = recordFile(modelRoot, project, design)
  let notes = readRecord(file)
  const outcome: RecordOutcome = { written: [], skipped: [] }
  edits.forEach((b, k) => {
    const r = applyNoteOps(notes, b.ops, at)
    notes = r.notes
    outcome.written.push(...r.outcome.written)
    outcome.skipped.push(...r.outcome.skipped.map(x => (edits.length > 1 ? `第 ${k + 1} 块${x}` : x)))
  })
  if (outcome.written.length) fs.writeFileSync(file, serializeNotes(notes))
  return outcome
}

/** DL-68：人在设计面板上改一条（{update:{id, patch}}）或删一条（{remove:id}）；设计已实现 / 已放弃时只看 */
export function editRecord(modelRoot: string, project: string, design: string, body: unknown): { ok: true; text: string } {
  const info = readDesignInfo(designDir(modelRoot, project, design), design)
  if (info && isArchived(info.status)) throw new WriteError('设计已结束，设计记录只看')
  const file = recordFile(modelRoot, project, design)
  const b = (body ?? {}) as { update?: { id?: unknown; patch?: unknown }; remove?: unknown }
  const notes = readRecord(file)
  const r =
    typeof b.remove === 'string'
      ? removeNote(notes, b.remove)
      : b.update && typeof b.update.id === 'string' && b.update.patch && typeof b.update.patch === 'object' && !Array.isArray(b.update.patch)
        ? updateNote(notes, b.update.id, b.update.patch as Record<string, unknown>, new Date().toISOString())
        : ({ ok: false, reason: '要给 update {id, patch} 或 remove' } as const)
  if (!r.ok) throw new WriteError(r.reason)
  const text = serializeNotes(r.notes)
  fs.writeFileSync(file, text)
  return { ok: true, text }
}

/** DL-70：采纳 AI 给的目标草稿——写 design.yaml 的 goal 并登记指纹（页面写人拥有文件的正常登记，X6）；只在起草中 */
export function setDesignGoal(modelRoot: string, project: string, design: string, body: unknown, root: string): WriteResult {
  const goal = typeof (body as { goal?: unknown })?.goal === 'string' ? (body as { goal: string }).goal.trim() : ''
  if (!goal) throw new WriteError('目标不能为空')
  if (goal.length > 16 * 1024) throw new WriteError('目标太长（上限 16 KB）')
  const dir = designDir(modelRoot, project, design)
  const info = readDesignInfo(designDir(modelRoot, project, design), design)
  if (info && info.status !== 'draft' && info.status !== 'reviewing') throw new WriteError('只有起草中的设计能改目标')
  const file = path.join(dir, 'design.yaml')
  const doc = openDoc(file, '')
  if (!isMap(doc.get('design'))) throw new WriteError('design.yaml 缺少顶层键 design')
  doc.setIn(['design', 'goal'], `${goal}\n`)
  return save(file, doc, root, modelRoot, project)
}

// ── 设计里的图解（R1，ADR-0069）──

/** 设计记录（R5，03 §2.1；A 线定义，这里只读原文） */
export const DESIGN_RECORD_FILE = 'notes.yaml'

/** DL-81：写一份设计里的图解（页面已判别并盖好依据） */
export function saveDesignExplainer(
  modelRoot: string,
  project: string,
  design: string,
  input: { target?: unknown; html?: unknown },
): { ok: true; file: string } {
  const dir = designDir(modelRoot, project, design)
  if (!isDesignExplainerTarget(input.target)) throw new WriteError(`图解的目标不合法：${String(input.target)}`)
  const html = typeof input.html === 'string' ? input.html : ''
  if (!/<(html|body)[\s>]/i.test(html)) throw new WriteError('图解 HTML 不完整（没有 <html> 或 <body>）')
  if (html.length > EXPLAINER_BLOCK_LIMIT) throw new WriteError(`图解 HTML 超过 ${EXPLAINER_BLOCK_LIMIT / 1024} KB`)
  const rel = designExplainerFile(input.target)
  fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), html.endsWith('\n') ? html : `${html}\n`)
  return { ok: true, file: rel }
}

/** DL-82：一轮对话的图解材料（设计里每轮都带） */
export function readExplainContext(designDir: string, design: string, anchor: Anchor, rootId: string): ExplainContext {
  const files = readDesignExplainers(designDir)
  const target = explainTargetOf(anchor, rootId)
  const notesFile = path.join(designDir, DESIGN_RECORD_FILE)
  const notes = fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8') : ''
  return {
    design,
    target,
    existing: Object.keys(files),
    ...(files[target] !== undefined ? { html: files[target] } : {}),
    ...(notes.trim() ? { notes } : {}),
  }
}
