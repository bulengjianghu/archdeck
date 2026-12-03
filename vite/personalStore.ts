/**
 * 个人记录（SY-9，ADR-0100 决策 3）：说一说的前几轮、猜的结果与成绩、「我的理解」、回忆与自测、上次来的时间——**只给本人**。
 * 存本机 `<ARCH_HOME>/projects/<项目>/me.jsonl`（`ARCH_HOME` 缺省 `~/.arch-desk`），一行一条、只追加；不进仓库、不进 MCP、不进上下文包。
 * 换机器不迁移，这是有意的。读写都在接入层（页面经 /me/<项目>/*，只本机，见 sayRoutes.ts）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** SY-33（议）：个人记录的种类——说一说的一轮、存下的理解、猜一猜、回忆 / 自测的一题、来访、回忆稍后 */
export const PERSONAL_KINDS = ['say', 'understanding', 'predict', 'recall', 'visit', 'recall-later'] as const
export type PersonalKind = (typeof PERSONAL_KINDS)[number]

export interface PersonalRecord {
  at: string
  kind: PersonalKind
  [k: string]: unknown
}

/** 一条记录至多多大（说一说一轮 2000 字 + 回应，留足余量） */
export const PERSONAL_RECORD_LIMIT = 64 * 1024

export const personalHome = (env: Readonly<Record<string, string | undefined>> = process.env) => env.ARCH_HOME?.trim() || path.join(os.homedir(), '.arch-desk')

const validProject = (p: string) => /^[\w.-]+$/.test(p) && !p.startsWith('.')

export function personalFile(project: string, home = personalHome()): string {
  if (!validProject(project)) throw new Error(`项目名不合法：${project}`)
  return path.join(home, 'projects', project, 'me.jsonl')
}

export function appendPersonal(project: string, rec: Omit<PersonalRecord, 'at'> & { at?: string }, home = personalHome()): PersonalRecord {
  if (!(PERSONAL_KINDS as readonly string[]).includes(rec.kind as string)) throw new Error(`不认识的个人记录种类：${String(rec.kind)}`)
  const out = { ...rec, at: rec.at ?? new Date().toISOString() } as PersonalRecord
  const line = JSON.stringify(out)
  if (line.length > PERSONAL_RECORD_LIMIT) throw new Error('个人记录太大')
  const file = personalFile(project, home)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, `${line}\n`)
  return out
}

/** 读个人记录：按种类筛、从旧到新；坏行跳过 */
export function readPersonal(project: string, opts: { kind?: PersonalKind; limit?: number } = {}, home = personalHome()): PersonalRecord[] {
  let raw = ''
  try {
    raw = fs.readFileSync(personalFile(project, home), 'utf8')
  } catch {
    return []
  }
  const out: PersonalRecord[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line) as PersonalRecord
      if (r && typeof r === 'object' && typeof r.at === 'string' && (!opts.kind || r.kind === opts.kind)) out.push(r)
    } catch {
      /* 坏行只丢自己 */
    }
  }
  return opts.limit && opts.limit > 0 ? out.slice(-opts.limit) : out
}

/** 上次来的时间（最后一条 visit），没有为 null */
export const lastVisit = (project: string, home = personalHome()): string | null => readPersonal(project, { kind: 'visit' }, home).at(-1)?.at ?? null
