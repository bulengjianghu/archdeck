/**
 * sketch-editor2 认可快照夹具（第二十五轮 B 线，R4 验收）：base = 设计基线 02b02174 的自描述、current = 认可时 2f632ace 的自描述、
 * design/sketch-editor2 = 认可时的设计目录（去掉照片、图解与估算）。只读，测试不写这里。
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadModel, parseDesignSketches, type ModelIndex, type RawFile, type SketchSet } from '@/model'
import { parseNotes, type DesignNotes } from '@/model/design/notes'

const ROOT = path.dirname(new URL(import.meta.url).pathname)

function files(dir: string): RawFile[] {
  const out: RawFile[] = []
  const walk = (cur: string) => {
    for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, e.name)
      if (e.isDirectory()) walk(full)
      else if (/\.ya?ml$/.test(e.name)) out.push({ path: path.relative(dir, full).split(path.sep).join('/'), text: fs.readFileSync(full, 'utf8') })
    }
  }
  walk(dir)
  return out
}

export interface Se2Snapshot {
  baseline: ModelIndex
  current: ModelIndex
  sketches: SketchSet
  notes: DesignNotes
  /** 落盘的转录（一轮一行；提议卡补记行已去掉） */
  transcript: unknown[]
}

let cached: Se2Snapshot | null = null
export function se2Snapshot(): Se2Snapshot {
  if (cached) return cached
  const design = path.join(ROOT, 'design/sketch-editor2')
  const sk = fs
    .readdirSync(path.join(design, 'sketches'))
    .map(f => ({ design: 'sketch-editor2', file: { path: `sketches/${f}`, text: fs.readFileSync(path.join(design, 'sketches', f), 'utf8') } }))
  const sketches = Object.fromEntries(parseDesignSketches(sk).map(s => [s.def.mount, s.def]))
  cached = {
    baseline: loadModel(files(path.join(ROOT, 'base'))).index,
    current: loadModel(files(path.join(ROOT, 'current'))).index,
    sketches,
    notes: parseNotes(fs.readFileSync(path.join(design, 'notes.yaml'), 'utf8')).notes,
    transcript: fs
      .readFileSync(path.join(design, 'dialogue/transcript.jsonl'), 'utf8')
      .split('\n')
      .filter(l => l.trim())
      .map(l => JSON.parse(l) as { request?: unknown; result?: unknown })
      // 补记的提议卡结果（没有 request 的行）不是一轮，检查单用不到
      .filter(r => r.request && r.result),
  }
  return cached
}
