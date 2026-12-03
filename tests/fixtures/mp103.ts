/**
 * 第二十八轮（1a）：#103 实战的冻结夹具（ADR-0077 的做法）——
 * - `frozen/2026-12-01/media-web-player/`：gix-live/main 0e4c6bae 那一刻的 media-web-player 描述，含 mp103-session 设计（草图、记录、转录、图解）；
 *   第二十八轮 T3、T6 的验收与 O1、O3、O4、O5 的回归都读它，不读活的 model/。
 * - `frozen/2026-12-01-base/media-web-player/`：设计的基线（design.yaml base.commit 863c3702 那一版描述，不含设计、图解与治理）。
 *   冻结副本不在原来的 git 路径上，读不到 base.commit，所以把基线一并冻结。
 * 源码（media-platform）不冻结：这里的用例只用描述，不用代码事实。
 */
import fs from 'node:fs'
import path from 'node:path'
import { parse } from 'yaml'
import {
  loadModel,
  parseChangeTable,
  parseDesignNotes,
  parseDesignSketches,
  type DesignNotes,
  type ModelIndex,
  type RawFile,
  type SketchEntity,
  type SketchSet,
} from '../../src/model'

export const MP103_DATE = '2026-12-01'
export const MP103_MODEL_ROOT = path.resolve(import.meta.dirname, 'frozen', MP103_DATE)
export const MP103_BASE_ROOT = path.resolve(import.meta.dirname, 'frozen', `${MP103_DATE}-base`)
export const MP103_PROJECT = 'media-web-player'
export const MP103_DESIGN = 'mp103-session'
export const MP103_DESIGN_DIR = path.join(MP103_MODEL_ROOT, MP103_PROJECT, 'designs', MP103_DESIGN)

/** 一个项目描述目录里的 YAML（不含设计与治理），路径相对项目目录 */
export function readDescription(dir: string): RawFile[] {
  const walk = (d: string): RawFile[] =>
    fs
      .readdirSync(d, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap(e => {
        const p = path.join(d, e.name)
        if (e.isDirectory()) return ['designs', 'governance', 'explainers'].includes(e.name) ? [] : walk(p)
        return /\.ya?ml$/.test(e.name) ? [{ path: path.relative(dir, p), text: fs.readFileSync(p, 'utf8') }] : []
      })
  return walk(dir)
}

export interface TranscriptRow {
  at?: string
  turn: string
  request?: { mode: string; text: string }
  result?: { type: string; blocks?: { kind: string; ops?: unknown[]; summary?: string }[] }
  outcome?: { kind: string; applied: boolean; failed?: { sheet: string; reason: string; ops: number }[] }
}

export interface Mp103 {
  current: ModelIndex
  baseline: ModelIndex
  entities: SketchEntity[]
  sketches: SketchSet
  notes: DesignNotes
  notesText: string
  design: { id: string; name: string; status: string; approval?: { at: string; sketches?: Record<string, string> } }
  table: ReturnType<typeof parseChangeTable>
  explainers: string[]
  transcript: TranscriptRow[]
}

let cached: Mp103 | null = null

/** 读冻结的 mp103-session（只读；要写的用例先复制） */
export function mp103(): Mp103 {
  if (cached) return cached
  const dir = MP103_DESIGN_DIR
  const current = loadModel(readDescription(path.join(MP103_MODEL_ROOT, MP103_PROJECT))).index
  const baseline = loadModel(readDescription(path.join(MP103_BASE_ROOT, MP103_PROJECT))).index
  const files = fs
    .readdirSync(path.join(dir, 'sketches'))
    .filter(f => f.endsWith('.yaml'))
    .sort()
    .map(f => ({ design: MP103_DESIGN, file: { path: `designs/${MP103_DESIGN}/sketches/${f}`, text: fs.readFileSync(path.join(dir, 'sketches', f), 'utf8') } }))
  const entities = parseDesignSketches(files)
  const notesText = fs.readFileSync(path.join(dir, 'notes.yaml'), 'utf8')
  const design = (parse(fs.readFileSync(path.join(dir, 'design.yaml'), 'utf8')) as { design: Mp103['design'] }).design
  cached = {
    current,
    baseline,
    entities,
    sketches: Object.fromEntries(entities.map(e => [e.def.mount, e.def])),
    notes: parseDesignNotes(notesText).notes,
    notesText,
    design,
    table: parseChangeTable(JSON.parse(fs.readFileSync(path.join(dir, 'changes.json'), 'utf8'))),
    explainers: fs
      .readdirSync(path.join(dir, 'explainers'))
      .filter(f => f.endsWith('.html'))
      .map(f => f.replace(/\.html$/, ''))
      .sort(),
    transcript: fs
      .readFileSync(path.join(dir, 'dialogue', 'transcript.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(l => JSON.parse(l) as TranscriptRow),
  }
  return cached
}

/** 转录里某一轮（turn）的改动块操作 */
export function editOpsOf(turn: string): unknown[] {
  const row = mp103().transcript.find(r => r.turn === turn && r.result)
  return row?.result?.blocks?.filter(b => b.kind === 'edit').flatMap(b => b.ops ?? []) ?? []
}

/**
 * O5 的「作废前」快照：d23–d25 在 07:23 被作废之前的记录（去掉它们的 void，去掉之后才记的 d29、d30）。
 * 冻结时只有作废后的 notes.yaml，作废前的状态按 notes 的追加式写法还原（条目只增不改，作废只加 void）
 */
export function notesBeforeVoid(): DesignNotes {
  const n = mp103().notes
  return {
    ...n,
    decisions: n.decisions
      .filter(d => d.at < '2026-11-27T07:23:00Z')
      .map(d => {
        const { void: _v, ...rest } = d
        return rest
      }),
  }
}
