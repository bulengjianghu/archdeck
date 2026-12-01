/**
 * 改动项编号表（CI-2，DL-3）：`designs/<设计>/changes.json`，页面维护的小文件，不登记指纹。
 * 号按产生顺序给，撤回（改动项不在了）后留空不复用；同一处改动撤回后再做出来仍得新号。号认的是改动项的稳定键（items.ts）。纯函数。
 */
import type { ChangeKind } from '../types'
import type { ChangeItem } from './items'

/** 改动项的来源：AI 的一轮或人的手势（CI-1） */
export type ChangeAuthor = 'ai' | 'human'

export interface ChangeRecord {
  n: number
  /** 改动项的稳定键（同一处改动在后续轮次里不变） */
  key: string
  kind: ChangeKind
  summary: string
  /** 第几轮：AI 的轮次序号；人的改动记它发生时已经有几轮（0 = 第一轮之前） */
  round: number
  /** 来源：首次做出它的人；换带项（X51）记最后一次改它的人 */
  by: ChangeAuthor
  /** 撤回（或在别处被抹掉）的时间：号留空，不复用 */
  withdrawnAt?: string
  /** DL-99：撤回它的是谁（这一步的来源） */
  withdrawnBy?: ChangeAuthor
  /** DL-98、DL-99：人改了（做出、改了、撤回）、还没交给 AI——「本回合」；随下一句发给 AI 时清掉 */
  pending?: true
  /** DL-98：AI 已经知道这一项（人交给过它，或它自己做的）；撤回从没交出去的人的改动不必告诉 AI */
  sent?: true
  /** DL-98：最近一次随哪一句交给 AI（发出的时间）；AI 回合中清单里这几条写「已交给 AI」 */
  handedAt?: string
}

/** DL-98（C6 附件）：随一句话交给 AI 的一处改动——号、键、种类、措辞；撤回的标 withdrawn */
export interface ChangeRef {
  n: number
  key: string
  kind: ChangeKind
  summary: string
  withdrawn?: true
}

export interface ChangeTable {
  nextNumber: number
  items: ChangeRecord[]
}

export const EMPTY_CHANGE_TABLE: ChangeTable = { nextNumber: 1, items: [] }

/** 读文件：形状不对的条目丢掉，nextNumber 不小于已用的最大号 + 1 */
export function parseChangeTable(raw: unknown): ChangeTable {
  if (!raw || typeof raw !== 'object') return EMPTY_CHANGE_TABLE
  const r = raw as { nextNumber?: unknown; items?: unknown }
  const items = (Array.isArray(r.items) ? r.items : []).filter(
    (x): x is ChangeRecord =>
      !!x && typeof x === 'object' && Number.isInteger((x as ChangeRecord).n) && typeof (x as ChangeRecord).key === 'string' && typeof (x as ChangeRecord).summary === 'string',
  )
  const max = items.reduce((m, x) => Math.max(m, x.n), 0)
  const next = Number.isInteger(r.nextNumber) ? (r.nextNumber as number) : 1
  return {
    nextNumber: Math.max(next, max + 1),
    items: items.map(x => {
      const { pending, sent, withdrawnBy, handedAt, ...rest } = x
      return {
        ...rest,
        round: Number(x.round) || 0,
        by: x.by === 'ai' ? 'ai' : 'human',
        ...(withdrawnBy === 'ai' || withdrawnBy === 'human' ? { withdrawnBy } : {}),
        ...(pending === true ? { pending: true as const } : {}),
        ...(sent === true ? { sent: true as const } : {}),
        ...(typeof handedAt === 'string' ? { handedAt } : {}),
      }
    }),
  }
}

/** DL-99：人这一步的痕迹——人做的标「本回合」，AI 做的视为它已知道 */
const touchedBy = (r: ChangeRecord, by: ChangeAuthor): ChangeRecord => {
  const { pending: _p, ...rest } = r
  return by === 'human' ? { ...rest, pending: true } : { ...rest, sent: true }
}

/** 还在的号：键 → 记录 */
export function activeNumbers(table: ChangeTable): Map<string, ChangeRecord> {
  return new Map(table.items.filter(x => !x.withdrawnAt).map(x => [x.key, x]))
}

/**
 * DL-3：对上当前的改动项——还在的项留原号（措辞更新）；新出现的项按顺序给新号，记第几轮与谁；不在了的项标撤回、号留空。
 * X51：换带项措辞变了（换到了另一条带）时来源改记这一步的人（最后修改人）。
 * DL-99：这一步是人做的，新出现、措辞变了、撤回的项标「本回合」（pending）；人撤回一项 AI 从没见过的改动不算（做了又撤，AI 不必知道）。
 * 没有变化时返回原表（同一个值）。
 */
export function reconcileChanges(table: ChangeTable, items: readonly ChangeItem[], attrib: { round: number; by: ChangeAuthor }, at: string): ChangeTable {
  const active = activeNumbers(table)
  const now = new Set(items.map(i => i.key))
  let next = table.nextNumber
  let changed = false
  const out = table.items.map(r => {
    if (r.withdrawnAt || now.has(r.key)) {
      const item = items.find(i => i.key === r.key)
      if (!r.withdrawnAt && item && item.summary !== r.summary) {
        changed = true
        // DL-126（O13，第二十八轮 1a）：只是旧表里重复的半句去掉了（措辞去重），不算这一步改了它（不标本回合、不改来源）
        if ([...new Set(r.summary.split('；'))].join('；') === item.summary) return { ...r, summary: item.summary }
        const moved = item.kind === 'restratified' ? { round: attrib.round, by: attrib.by } : {}
        return touchedBy({ ...r, summary: item.summary, ...moved }, attrib.by)
      }
      return r
    }
    changed = true
    const { pending: _p, ...rest } = r
    const known = r.sent || r.by === 'ai'
    return { ...rest, withdrawnAt: at, withdrawnBy: attrib.by, ...(attrib.by === 'human' && known ? { pending: true as const } : {}) }
  })
  for (const i of items) {
    if (active.has(i.key)) continue
    out.push(touchedBy({ n: next++, key: i.key, kind: i.kind, summary: i.summary, round: attrib.round, by: attrib.by }, attrib.by))
    changed = true
  }
  return changed ? { nextNumber: next, items: out } : table
}

/** DL-99：本回合——人改了、还没交给 AI 的改动（含人撤回的），按号 */
export const pendingRefs = (table: ChangeTable): ChangeRef[] =>
  table.items
    .filter(r => r.pending)
    .sort((a, b) => a.n - b.n)
    .map(r => ({ n: r.n, key: r.key, kind: r.kind, summary: r.summary, ...(r.withdrawnAt ? { withdrawn: true as const } : {}) }))

/** DL-98：随一句话交给 AI——本回合的改动清掉「本回合」、标 AI 已知道与这一次交出的时间；没有要交的时返回原表 */
export function handOff(table: ChangeTable, at: string): { table: ChangeTable; refs: ChangeRef[] } {
  const refs = pendingRefs(table)
  if (!refs.length) return { table, refs }
  return {
    table: {
      ...table,
      items: table.items.map(r => {
        if (!r.pending) return r
        const { pending: _p, ...rest } = r
        return { ...rest, sent: true, handedAt: at }
      }),
    },
    refs,
  }
}

/** 改动项带上号（没有号的不出现）；pending：本回合（DL-99），handedAt：最近一次交给 AI 的时间（DL-98） */
export function numbered<T extends ChangeItem>(
  table: ChangeTable,
  items: readonly T[],
): (T & { n: number; round: number; by: ChangeAuthor; pending?: true; handedAt?: string })[] {
  const active = activeNumbers(table)
  return items
    .flatMap(i => {
      const r = active.get(i.key)
      return r ? [{ ...i, n: r.n, round: r.round, by: r.by, ...(r.pending ? { pending: true as const } : {}), ...(r.handedAt ? { handedAt: r.handedAt } : {}) }] : []
    })
    .sort((a, b) => a.n - b.n)
}
