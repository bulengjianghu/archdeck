/**
 * 设计状态的写入（DL-32、DL-33，TK-1，ADR-0063 决策 2）：POST /write/<项目>/designs/<设计>/status，正文 `{ action, sketches? }`。
 * - 认可（accept）：正文带页面读取时的各张草图指纹，与磁盘逐张比且张数相同（= 已保存、认可的就是人看过的那一份），
 *   在磁盘草图上重跑校验（格式错误与语义提示都拦，X14）；通过后 status: accepted、approval: { at, sketches: 指纹 }。
 * - 回到起草（withdraw）：status: draft、approval 去掉指纹、记 withdrawnAt（任务单据此标「认可已撤回」）。
 * - 放弃（abandon）：status: abandoned，approval 不动。
 * 去向与拒绝原因只由模型层的迁移表（designTransition）给；design.yaml 用 YAML 文档模型改、写后更新指纹（X6，SK-3）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { isMap } from 'yaml'
import {
  changeItems,
  checksUnrooted,
  emptyNotes,
  parseDesignNotes,
  parseSay,
  rootingItems,
  uncoveredChanges,
  designTransition,
  isSketchFile,
  load,
  loadModel,
  reviewHashes,
  sketchLifetime,
  validateSketch,
  type DesignAction,
  type DesignStatus,
  type ModelIndex,
  type SketchDef,
  type SayRecord,
} from '../../src/model'
import { readModelAt } from '../readGit'
import { DESIGNS_DIR, ESTIMATE_FILE, designSketches, isProjectId, readDesignInfo, readModelDir, sketchHash } from '../readModelDir'
import { WriteError, openDoc, projectDir, save, today, type WriteResult } from './model'
import { WriteConflict } from './sketch'

export interface DesignStatusRequest {
  action: DesignAction
  /** 认可：页面读取时各张草图的指纹（键为相对设计目录的路径 sketches/<挂载点>.yaml） */
  sketches?: Record<string, string>
  /** DL-49：认可：认可前总览读到的影响面（牵动的模块、是否全是新框） */
  estimate?: { modules?: unknown; fresh?: unknown }
  /** DR-25、SY-2、SY-13（第二十九轮）：认可前说一说的记录 `{ final, rounds, gaps[], pending[] }` */
  say?: unknown
}

export interface DesignStatusResult extends WriteResult {
  status: DesignStatus
  /** 认可带的说一说（读规整后的），进决定记录 refs.say */
  say?: SayRecord
}

/**
 * 第二十九轮 SY-2、SY-11、SY-13、CL-9：认可门在写入层再查一遍（页面按钮只是投影）。
 * 只对启用了原则目录、且是新设计（CL-11 createdAt）的：没说一说 → 拒；决定无根 / 引旧版本或已取代 → 拒；
 * 改动没被决定覆盖、也不在 say.pending → 拒（点名那几项）。
 */
function sayGate(
  dir: string,
  design: string,
  info: ReturnType<typeof readDesignInfo>,
  current: ModelIndex,
  defs: Record<string, SketchDef>,
  say: SayRecord | null,
): void {
  if (!current.principles || !checksUnrooted(info.createdAt)) return
  if (!say) throw new WriteError('认可前要先说一说（SY-2）')
  const notesFile = path.join(dir, DESIGNS_DIR, design, 'notes.yaml')
  const notes = fs.existsSync(notesFile) ? parseDesignNotes(fs.readFileSync(notesFile, 'utf8')).notes : emptyNotes()
  const baseFiles = info.base?.commit ? readModelAt(dir, info.base.commit) : null
  const baseline = baseFiles ? loadModel(baseFiles).index : current
  const keys = changeItems(defs, baseline, design).map(x => x.key)
  const blocked = rootingItems({ design, notes, principles: current.principles, createdAt: info.createdAt, changeKeys: keys }).filter(x => x.blocks)
  if (blocked.length) throw new WriteError(`决定的依据没补齐：${blocked.map(x => x.text).join('；')}（SY-11、CL-9）`)
  const pending = new Set(say.pending)
  const left = uncoveredChanges(notes, keys).filter(k => !pending.has(k))
  if (left.length) throw new WriteError(`这几项改动没有决定说明，也没标待定：${left.join('、')}（SY-13）`)
}

/** 设计目录下各张草图此刻的指纹（键：相对设计目录的路径），与认可记录同一口径（DL-35） */
export function designSketchHashes(projectDirAbs: string, design: string): Record<string, string> {
  const prefix = `${DESIGNS_DIR}/${design}/`
  return Object.fromEntries(designSketches(projectDirAbs, design).map(({ file }) => [file.path.slice(prefix.length), sketchHash(file.text)]))
}

/** 磁盘上的设计草图逐张校验（与按设计写回同一上下文）：格式错误与语义提示 */
function validateOnDisk(dir: string, root: string, design: string): { errors: string[]; hints: string[]; index: ModelIndex; defs: Record<string, SketchDef> } {
  const all = readModelDir(dir, root).files
  const persistent = load(all.filter(f => isSketchFile(f.path))).model.sketches.filter(s => sketchLifetime(s) === 'persistent')
  const index = loadModel(all).index
  const defs: Record<string, SketchDef> = {}
  for (const { file } of designSketches(dir, design)) {
    const s = load([file]).model.sketches[0]
    if (s) defs[s.def.mount] = s.def
  }
  const errors: string[] = []
  const hints: string[] = []
  for (const [mount, def] of Object.entries(defs)) {
    const v = validateSketch(def, { persistent, index, file: `${DESIGNS_DIR}/${design}/sketches/${mount}.yaml`, design: defs })
    errors.push(...v.errors.map(e => `「${mount}」${e.message}`))
    hints.push(...v.warnings.map(e => `「${mount}」${e.message}`))
  }
  return { errors, hints, index, defs }
}

/**
 * DL-49：认可时记下估算——页面读到的影响面与此刻当前版本各模块的描述指纹，写 designs/<设计>/estimate.json（页面维护、不登记指纹）。
 * 归档预览拿它与归档时的描述指纹比，得出「实际改了」。
 */
function writeEstimate(designDir: string, raw: DesignStatusRequest['estimate'], index: ModelIndex): void {
  const modules = Array.isArray(raw?.modules) ? [...new Set(raw.modules.filter((x): x is string => typeof x === 'string'))].sort() : []
  const body = { at: today(), modules, fresh: raw?.fresh === true, current: reviewHashes(index) }
  fs.writeFileSync(path.join(designDir, ESTIMATE_FILE), `${JSON.stringify(body, null, 2)}\n`)
}

/** DL-32、DL-33：改设计状态（认可 / 回到起草 / 放弃）；归档另走 archiveDesign */
export function setDesignStatus(modelRoot: string, project: string, design: string, req: DesignStatusRequest, root: string): DesignStatusResult {
  const dir = projectDir(modelRoot, project)
  if (!isProjectId(design)) throw new WriteError('设计 ID 不合法')
  const designDir = path.join(dir, DESIGNS_DIR, design)
  const file = path.join(designDir, 'design.yaml')
  if (!fs.existsSync(file)) throw new WriteError(`设计不存在：${design}`)
  const action = req?.action
  if (action !== 'accept' && action !== 'withdraw' && action !== 'abandon')
    throw new WriteError('action 只能是 accept / withdraw / abandon（归档另走 archive）')
  const info = readDesignInfo(designDir, design)
  const now = designSketchHashes(dir, design)
  let ctx = {}
  // 校验时加载过的当前版本，记估算时接着用（不重复加载）
  let current: ModelIndex | undefined
  const say = action === 'accept' ? parseSay(req.say) : null
  if (action === 'accept' && (info.status === 'draft' || info.status === 'reviewing')) {
    if (!Object.keys(now).length) throw new WriteError(`设计「${design}」没有草图，没有可认可的意图`)
    const seen = req.sketches && typeof req.sketches === 'object' ? req.sketches : {}
    const same = Object.keys(seen).length === Object.keys(now).length && Object.entries(now).every(([f, h]) => seen[f] === h)
    if (!same) throw new WriteConflict('草图文件与页面读到的不一致（有未保存的改动，或文件已在外部改动）：重新加载后再认可')
    const v = validateOnDisk(dir, root, design)
    current = v.index
    sayGate(dir, design, info, v.index, v.defs, say)
    ctx = { saved: true, errors: v.errors.length, firstError: v.errors[0], hints: v.hints.length, firstHint: v.hints[0] }
  }
  const t = designTransition(info.status, action, ctx)
  if (!t.ok) throw new WriteError(t.reason)
  const doc = openDoc(file, '')
  if (!isMap(doc.get('design'))) throw new WriteError('design.yaml 缺少顶层键 design')
  doc.setIn(['design', 'status'], t.to)
  if (action === 'accept') {
    const node = doc.createNode({ at: today(), sketches: now })
    doc.setIn(['design', 'approval'], node)
    writeEstimate(designDir, req.estimate, current ?? loadModel(readModelDir(dir, root).files).index)
  } else if (action === 'withdraw') {
    doc.setIn(['design', 'approval'], doc.createNode({ ...(info.approval?.at ? { at: info.approval.at } : {}), withdrawnAt: today() }))
  }
  return { ...save(file, doc, root, modelRoot, project), status: t.to, ...(say ? { say } : {}) }
}
