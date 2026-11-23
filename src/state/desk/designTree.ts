/**
 * 设计树（LY-4e，第二十三轮 R6，ADR-0067）：草图画布下侧栏「模块」页的树——导航的单位是一份设计，不是一张图。
 * 纯函数：按设计的系统层次（设计的索引）列模块；标出这份设计里有草图的模块与各张的改动数、未保存点；
 * 缺省展开到每一张草图的挂载点、当前张与选中的模块（人点 ▸ / ▾ 改的展开记在呈现层的 toggled 里）；框线节点不在索引里，自然不进树。
 * 单击一行（LY-4e 第二十四轮改判，R3）：有自己草图的模块（设计里有那一张，或有子模块、可按 X18 推出）进它那一张、无选中；
 * 叶子模块去画着它的那一张（父模块那张，sheetOf）并选中它；层的子模块就画在根草图里，层按叶子的口径（去根草图并选中）。
 */
import { ROOT_MOUNT, type ModelIndex } from '@/model'

export interface DesignSheetMark {
  mount: string
  /** 改动项数（相对基线，按血缘聚合后的条数） */
  changes: number
  /** 有未保存的改动 */
  dirty: boolean
  /** 是当前张 */
  current: boolean
  /** 空推出张（R3）：会话里推出、没加任何东西（没有模块、未改动）——不算进设计，不进树的记号 */
  blank?: boolean
}

export interface DesignTreeRow {
  /** 模块 ID；根行为 ROOT_MOUNT */
  id: string
  name: string
  depth: number
  /** 有子模块（可展开） */
  parent: boolean
  expanded: boolean
  /** 这个模块上挂着设计的一张草图 */
  sheet: DesignSheetMark | null
  /** 画着它的那一张（单击切过去）；根行为 ROOT_MOUNT */
  sheetOf: string
  /** 画在当前张上（单击只选中，不换张） */
  here: boolean
  /** 单击去哪：mount 为要切到的那一张，select 为切过去后是否选中这一行（LY-4e 第二十四轮改判） */
  go: TreeTarget
}

export interface TreeTarget {
  mount: string
  select: boolean
}

export interface DesignTreeInput {
  index: ModelIndex
  /** 设计的各张草图（挂载点 → 改动数、未保存、当前） */
  sheets: readonly DesignSheetMark[]
  current: string
  /** 选中的模块（展开到它） */
  selected?: string | null
  /** 人改过的展开（true 展开 / false 收起），优先于缺省 */
  toggled?: ReadonlyMap<string, boolean>
}

/**
 * LY-4e：画着这个模块的那一张——根草图画层与第二级（层是带，不是层次），更深的模块画在它父模块那一张上。
 * 不在索引里的按 ID 的点分推（设计里新加的模块 ID 按父模块前缀命名，X7c）。
 */
export function sheetOf(index: ModelIndex, id: string): string {
  if (id === ROOT_MOUNT || id === index.rootId) return ROOT_MOUNT
  const path = index.pathOf.get(id)
  if (path) return path.length <= 3 ? ROOT_MOUNT : path[path.length - 2]
  const parts = id.split('.')
  return parts.length <= 2 ? ROOT_MOUNT : parts.slice(0, -1).join('.')
}

/**
 * LY-4e（第二十四轮改判，R3）：单击一行去哪——根行 = 根草图、无选中；层（根的子模块）= 根草图并选中（层的子模块画在根草图里）；
 * 有自己草图的模块（设计里有挂在它身上的一张，或在设计的索引里有子模块）= 进它那一张、无选中；叶子 = 父模块那张并选中。
 */
export function treeTarget(index: ModelIndex, id: string, ownSheet: boolean): TreeTarget {
  if (id === ROOT_MOUNT || id === index.rootId) return { mount: ROOT_MOUNT, select: false }
  if (index.modules.get(id)?.parentId === index.rootId || (!index.modules.has(id) && !id.includes('.'))) return { mount: ROOT_MOUNT, select: true }
  if (ownSheet || (index.childrenOf.get(id)?.length ?? 0) > 0) return { mount: id, select: false }
  return { mount: sheetOf(index, id), select: true }
}

export function designTree(i: DesignTreeInput): DesignTreeRow[] {
  const { index } = i
  const marks = new Map(i.sheets.filter(s => !s.blank).map(s => [s.mount, s]))
  const curSheet = (i.current === ROOT_MOUNT ? null : i.current) ?? index.rootId
  // 缺省展开：每一张草图的挂载点与它的祖先（看得到那一张上的模块）、当前张、选中模块的祖先；根草图画到第二级，当前为根时层也展开
  const open = new Set<string>([index.rootId])
  const ancestorsOf = (id: string) => (index.pathOf.get(id) ?? []).slice(0, -1)
  for (const s of i.sheets) {
    const m = s.mount === ROOT_MOUNT ? index.rootId : s.mount
    for (const a of ancestorsOf(m)) open.add(a)
    open.add(m)
  }
  open.add(curSheet)
  for (const a of ancestorsOf(curSheet)) open.add(a)
  if (i.current === ROOT_MOUNT) for (const l of index.childrenOf.get(index.rootId) ?? []) open.add(l)
  if (i.selected && index.modules.has(i.selected)) for (const a of ancestorsOf(i.selected)) open.add(a)
  const expanded = (id: string) => i.toggled?.get(id) ?? open.has(id)

  const rows: DesignTreeRow[] = []
  const walk = (id: string, depth: number) => {
    const root = id === index.rootId
    const kids = index.childrenOf.get(id) ?? []
    const key = root ? ROOT_MOUNT : id
    const at = root ? ROOT_MOUNT : sheetOf(index, id)
    const ex = kids.length > 0 && expanded(id)
    rows.push({
      id: key,
      name: root ? index.model.system.name : (index.modules.get(id)?.name ?? id),
      depth,
      parent: kids.length > 0,
      expanded: ex,
      sheet: marks.get(key) ?? null,
      sheetOf: at,
      here: !root && at === i.current,
      go: treeTarget(index, key, marks.has(key)),
    })
    if (ex) for (const k of kids) walk(k, depth + 1)
  }
  walk(index.rootId, 0)
  return rows
}
