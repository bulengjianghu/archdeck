/**
 * 基线之后已变（DL-92，第二十五轮 R4.1，ADR-0076）：设计从基线出发画；画的这些天里当前版本又按代码改了一些实体。
 * 草图里出现、且「基线 → 当前版本」之间结构改过、而草图还不是当前版本那样的模块与关系，就是草图里已过时的地方——
 * 认可前必须逐条表态（按当前版本更新草图 / 保留草图写法记一条决定 / 跳到画布），否则任务单里会出现「代码做不到」的一项。
 * 只比结构（X17 相对当前版本的口径）：模块的父、kind、role；关系的两端与类型；接口的 owner。纯函数，命令行与页面同一份。
 */
import { locateAll } from '../intent/edit/locate'
import type { DesignEditOp, EditOp, SketchSet } from '../intent/types'
import { ROOT_MOUNT, type ModelIndex } from '../types'

export interface DriftItem {
  /** 稳定键：`<实体>:<ID>` */
  key: string
  entity: 'module' | 'relation' | 'interface'
  id: string
  /** 所在草图（挂载点） */
  mount: string
  /** 基线之后变了的字段（当前版本里没有了为 `gone`） */
  fields: string[]
  /** 一句话：基线、当前版本、草图各是什么 */
  message: string
  /** 「按当前版本更新草图」的编辑操作（一步，进撤销）；一步做不到的为 null（只给保留与跳转） */
  refresh: DesignEditOp[] | null
}

export interface DriftInput {
  sketches: SketchSet
  /** 设计的基线（base.commit 那一版） */
  baseline: ModelIndex
  current: ModelIndex
  /** 已「保留草图写法」的实体 ID（设计记录里决定的 keeps，DL-90） */
  kept?: ReadonlySet<string>
}

const roleOf = (r: string | undefined | null) => r ?? null

/** DL-92：草图里已过时的模块、关系与接口；基线与当前版本是同一份时为空 */
export function baselineDrift(i: DriftInput): DriftItem[] {
  const { baseline: b, current: c } = i
  if (b === c) return []
  const out: DriftItem[] = []
  const seen = new Set<string>()
  const push = (x: DriftItem) => {
    if (seen.has(x.key) || i.kept?.has(x.id)) return
    seen.add(x.key)
    out.push(x)
  }
  const name = (id: string) => c.modules.get(id)?.name ?? b.modules.get(id)?.name ?? id
  for (const [mount, def] of Object.entries(i.sketches)) {
    // ── 模块 ──
    for (const m of locateAll(def)) {
      const was = b.modules.get(m.id)
      if (!was) continue
      const now = c.modules.get(m.id)
      if (!now) {
        push({
          key: `module:${m.id}`,
          entity: 'module',
          id: m.id,
          mount,
          fields: ['gone'],
          message: `${name(m.id)}（${m.id}）基线之后已从当前版本去掉，草图里还在`,
          refresh: null,
        })
        continue
      }
      const parent = m.parentId ?? (mount === ROOT_MOUNT ? b.rootId : mount)
      const fields: string[] = []
      const ops: DesignEditOp[] = []
      const edit = (e: EditOp): DesignEditOp => ({ op: 'edit', sketch: mount, edit: e })
      if (was.parentId !== now.parentId && parent !== now.parentId) {
        fields.push('parent')
        ops.push({ op: 'move', sketch: mount, id: m.id, parent: now.parentId })
      }
      if (was.kind !== now.kind && m.node.kind !== undefined && m.node.kind !== now.kind) {
        fields.push('kind')
        ops.push(edit({ op: 'updateModule', id: m.id, patch: { kind: now.kind } }))
      }
      if (roleOf(was.role) !== roleOf(now.role) && m.node.role !== undefined && roleOf(m.node.role) !== roleOf(now.role)) {
        fields.push('role')
        ops.push(edit({ op: 'updateModule', id: m.id, patch: { role: now.role } } as EditOp))
      }
      if (!fields.length) continue
      const said = fields.map(f => (f === 'parent' ? `父模块 ${was.parentId} → ${now.parentId}` : f === 'kind' ? `kind ${was.kind} → ${now.kind}` : `role ${was.role ?? '—'} → ${now.role ?? '—'}`))
      push({
        key: `module:${m.id}`,
        entity: 'module',
        id: m.id,
        mount,
        fields,
        message: `${name(m.id)}（${m.id}）基线之后已改：${said.join('；')}，草图还是旧的`,
        refresh: ops.length === fields.length ? ops : null,
      })
    }
    // ── 关系 ──
    for (const r of def.relations ?? []) {
      const was = b.relations.get(r.id)
      if (!was) continue
      const now = c.relations.get(r.id)
      const sketchEnds = `${name(r.from)} → ${name(r.to)}（${r.type}）`
      if (!now) {
        push({
          key: `relation:${r.id}`,
          entity: 'relation',
          id: r.id,
          mount,
          fields: ['gone'],
          message: `关系 ${r.id}（${sketchEnds}）基线之后已从当前版本去掉，草图里还在`,
          refresh: [{ op: 'edit', sketch: mount, edit: { op: 'removeRelation', id: r.id } }],
        })
        continue
      }
      const fields = (['from', 'to', 'type'] as const).filter(f => was[f] !== now[f] && r[f] !== now[f])
      if (!fields.length) continue
      const known = new Set(locateAll(def).map(m => m.id))
      const refs = [now.from, now.to].filter(e => !known.has(e) && e !== mount)
      push({
        key: `relation:${r.id}`,
        entity: 'relation',
        id: r.id,
        mount,
        fields,
        message: `关系 ${r.id} 基线之后已改：当前版本是 ${name(now.from)} → ${name(now.to)}（${now.type}），草图还是 ${sketchEnds}`,
        refresh: [
          { op: 'removeRelation', id: r.id },
          ...refs.map(id => ({ op: 'addReference' as const, id })),
          { op: 'connect' as const, id: r.id, from: now.from, to: now.to, type: now.type, ...(r.description ? { description: r.description } : {}) },
        ].map(e => ({ op: 'edit' as const, sketch: mount, edit: e as EditOp })),
      })
    }
    // ── 接口 ──
    for (const x of def.interfaces ?? []) {
      const was = b.interfaces.get(x.id)
      if (!was) continue
      const now = c.interfaces.get(x.id)
      if (!now) {
        push({
          key: `interface:${x.id}`,
          entity: 'interface',
          id: x.id,
          mount,
          fields: ['gone'],
          message: `接口 ${x.name}（${x.id}）基线之后已从当前版本去掉，草图里还在`,
          refresh: [{ op: 'edit', sketch: mount, edit: { op: 'removeInterface', id: x.id } }],
        })
        continue
      }
      if (was.owner === now.owner || x.owner === undefined || x.owner === now.owner) continue
      push({
        key: `interface:${x.id}`,
        entity: 'interface',
        id: x.id,
        mount,
        fields: ['owner'],
        message: `接口 ${x.name}（${x.id}）基线之后提供方已改为 ${name(now.owner ?? '—')}，草图还是 ${name(x.owner)}`,
        refresh: null,
      })
    }
  }
  return out
}
