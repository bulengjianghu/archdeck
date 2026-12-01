/**
 * 设计级编辑（X7b、X7d、X7e、X7j、X7k、X11、X12，ADR-0025）：applyDesignEdit(设计的全部草图, 操作, 上下文) → 新的草图集合 + 影响 | 拒绝原因。
 * 一个操作可以改多张草图：合并（来源降为新模块的子模块，写入新模块的下一层草图）、拆分、降级（写入目标的下一层草图，不存在则推出）、
 * 升级（写入父层草图）、移入（根草图里换层）、改 ID、删除（连同挂在它与后代上的草图）。移动不改写关系端点：关系记精确成员，
 * 不再合本层的搬到它该在的那一张（ADR-0066，X7d）；父层显示时聚合到容器框上（state.layout.sketch）。
 * ID 变了一律前缀级联：设计里挂在它或它后代上的草图改挂载点与其中模块 ID，被改写的模块记 from（指向基线）；
 * 关系两端、接口 owner、closed、layout 的键随之改写。from 一律指向基线 ID：沿血缘求闭包写入（X11）。纯函数，输入不动。
 */
import { isRootLayer, pruneStrata, strataIn, strataKey, stratumOfMember } from './strata'
import { ROOT_MOUNT, type ModuleDef, type SketchDef } from '../../types'
import { lineageSources, mapId, prefixMap, sketchLineage } from '../lineage'
import { mountScope } from '../scope'
import type { DesignEditContext, DesignEditEffects, DesignEditOp, DesignEditResult, EditContext, EditOp, EditRejectCode, SketchSet } from '../types'
import { applyEdit } from './apply'
import { ID_PATTERN, knownModules, locate, locateAll, shortName, type LocatedModule } from './locate'
import { deriveChildSketch, seedFromBaseline, structural } from './seed'
import { placeModule } from './modules'
import { migrateSketch, sketchShapeIssues } from '../../load'

type Draft = Record<string, SketchDef>
type Reject = { code: EditRejectCode; reason: string }
const no = (code: EditRejectCode, reason: string): Reject => ({ code, reason })

const under = (id: string, prefix: string) => id === prefix || id.startsWith(`${prefix}.`)
const swap = (id: string, from: string, to: string) => (under(id, from) ? `${to}${id.slice(from.length)}` : id)

/** 设计里挂在 id 或它后代上的草图（挂载点） */
export const sketchesUnder = (design: SketchSet, id: string): string[] => Object.keys(design).filter(m => m !== ROOT_MOUNT && under(m, id))

/** 挂载点的父草图：父模块是层（顶层 ID）时为根挂载 */
function parentMount(mount: string): { mount: string; parent: string } | null {
  const dot = mount.lastIndexOf('.')
  if (mount === ROOT_MOUNT || dot < 0) return null
  const parent = mount.slice(0, dot)
  return { mount: parent.includes('.') ? parent : ROOT_MOUNT, parent }
}

/** X9：模块所在的那一张草图（挂载点）——层与层的直接子模块在根草图，其余为父模块 */
export function homeMount(id: string): string {
  const dot = id.lastIndexOf('.')
  const parent = dot < 0 ? '' : id.slice(0, dot)
  return !parent || !parent.includes('.') ? ROOT_MOUNT : parent
}

/** X9：关系 (a, b) 能写在挂载点 m 的草图里——一端是本层模块，另一端是本层模块或在挂载点子树之外 */
export function relationFits(m: string, a: string, b: string): boolean {
  const local = (e: string) => homeMount(e) === m
  const within = (e: string) => m === ROOT_MOUNT || under(e, m)
  return (local(a) || local(b)) && [a, b].every(e => local(e) || !within(e))
}

/** 连了自己、祖先或后代的关系（M6） */
const lineal = (a: string, b: string) => under(a, b) || under(b, a)

class Session {
  readonly fx: DesignEditEffects = { created: [], renamed: [], removed: [], sketches: [], renamedSketches: [], removedSketches: [], createdSketches: [] }
  constructor(
    readonly draft: Draft,
    readonly ctx: DesignEditContext,
  ) {}

  touch(...mounts: string[]) {
    for (const m of mounts) if (!this.fx.sketches.includes(m)) this.fx.sketches.push(m)
  }

  /** 模块是否基线模块（没有基线时：没写 from 的都当作基线模块） */
  isBase(id: string) {
    return this.ctx.baseline ? this.ctx.baseline.modules.has(id) : true
  }

  /** X11：一个模块的基线来源闭包 */
  closureOf(node: ModuleDef): string[] {
    if (node.from?.length) return [...node.from]
    return this.isBase(node.id) ? [node.id] : []
  }

  /** 单张草图编辑的上下文：范围外可引用设计里其他草图与基线的模块 */
  editContext(): EditContext {
    const all = new Set(Object.values(this.draft).flatMap(d => locateAll(d).map(m => m.id)))
    const base = this.ctx.baseline
    return {
      persistent: this.ctx.persistent,
      designSketch: true,
      // DL-117（T6 N1，议）：基线的参与者（actor.*）也能做关系的一端——设计草图能连参与者，撤回删掉的到参与者的线（重连）也做得成
      known: id => all.has(id) || !!base?.modules.has(id) || !!base?.actors.has(id),
      // X58（ADR-0089）：基线里同一父模块下这条带的成员次序
      strataBase: (id, stratum) => {
        const parent = base?.modules.get(id)?.parentId
        return parent ? base!.strata.get(parent)?.find(s => s.id === stratum)?.members : undefined
      },
    }
  }

  /** 已占用的模块 ID：设计里的，加上基线里没有被血缘带走的 */
  taken(except: readonly string[] = []): Set<string> {
    const out = new Set(Object.values(this.draft).flatMap(d => locateAll(d).map(m => m.id)))
    const gone = lineageSources(sketchLineage(Object.values(this.draft)))
    for (const id of this.ctx.baseline?.modules.keys() ?? []) if (![...gone].some(g => under(id, g))) out.add(id)
    for (const x of except) out.delete(x)
    return out
  }

  checkId(id: string, parent: string, except: readonly string[] = []): Reject | null {
    if (!ID_PATTERN.test(id)) return no('id-format', `ID「${id}」只能包含字母、数字和 . _ : -，且以字母或数字开头`)
    if (!id.startsWith(`${parent}.`) || id.slice(parent.length + 1).includes('.') || id.length === parent.length + 1)
      return no('id-prefix', `ID「${id}」必须是「${parent}.<短名>」（X7c、X9）`)
    if (this.taken(except).has(id)) return no('id-taken', `ID「${id}」已被占用`)
    return null
  }

  /**
   * 操作所在的那一张：会话里有就用它；X26（ADR-0066）没有、但挂载点是根或设计 / 基线里的模块时按 X18 推出再应用
   * （AI 一轮跨张改，不再要人先打开那一张）；挂载点不存在才拒绝。
   */
  sketch(mount: string): SketchDef | Reject {
    if (this.draft[mount]) return this.draft[mount]
    if (mount === ROOT_MOUNT) return this.ensure(mount)
    const known = this.ctx.baseline?.modules.has(mount) || Object.values(this.draft).some(d => locateAll(d).some(m => m.id === mount))
    if (!known) return no('not-found', `设计里没有挂在「${mount}」上的草图，基线与设计里也没有模块「${mount}」`)
    // X9、X28：挂载点是层（根的子模块）时它的子模块画在根草图里——入口已换算到根（normalizeSheet），这里只兜底
    if (!mount.includes('.')) return this.ensure(ROOT_MOUNT)
    return this.ensure(mount)
  }

  /** X18：没有时推出一张（基线的子树 + 血缘）；没有基线时为空草图 */
  ensure(mount: string): SketchDef {
    const hit = this.draft[mount]
    if (hit) return hit
    const opts = { id: this.ctx.design }
    const b = this.ctx.baseline
    const def: SketchDef = b
      ? mount === ROOT_MOUNT
        ? seedFromBaseline(ROOT_MOUNT, b, opts)
        : deriveChildSketch(mount, b, this.draft, opts)
      : { id: this.ctx.design, mount, lifetime: 'until-implemented', modules: [] }
    this.draft[mount] = def
    this.fx.createdSketches.push(mount)
    return def
  }

  /**
   * X12：前缀级联——from 及其后代换成 to：模块 ID（被改写的基线模块记 from）、挂载点（草图改挂）、关系两端、接口 owner、closed、layout 的键。
   */
  cascade(from: string, to: string) {
    if (from === to) return
    for (const key of Object.keys(this.draft)) {
      const def = this.draft[key]
      let changed = false
      for (const m of locateAll(def)) {
        if (!under(m.id, from)) continue
        if (!m.node.from?.length && this.isBase(m.id)) m.node.from = [m.id]
        const next = swap(m.id, from, to)
        if (m.node.from?.length === 1 && m.node.from[0] === next) delete m.node.from
        this.fx.renamed.push([m.id, next])
        m.node.id = next
        changed = true
      }
      for (const r of def.relations ?? []) {
          const [f, t] = [swap(r.from, from, to), swap(r.to, from, to)]
          if (f !== r.from || t !== r.to) changed = true
          r.from = f
          r.to = t
        }
      for (const x of def.interfaces ?? [])
        if (x.owner && under(x.owner, from)) {
          x.owner = swap(x.owner, from, to)
          changed = true
        }
      if (def.closed?.some(c => under(c, from))) {
        def.closed = def.closed.map(c => swap(c, from, to))
        changed = true
      }
      // DL-44：层的成员与分层的父模块键随之改写——改 ID 后的框留在原层（此前漏了，成员被随后的 pruneStrata 去掉）
      if (def.strata && Object.entries(def.strata).some(([k, list]) => under(k, from) || list.some(s => s.members?.some(m => under(m, from))))) {
        // 只在仍是同一父模块的直接子模块时改写：改 ID（父不变）的框本身、挂在被改名模块下的分层；合并 / 降级把框挪到别的父模块下的不改（由 pruneStrata 去掉）
        const parentOf = (id: string) => id.slice(0, Math.max(0, id.lastIndexOf('.')))
        const stays = parentOf(from) === parentOf(to)
        const member = (k: string, m: string) => (m === from ? (stays ? to : m) : under(m, from) && under(k, from) ? swap(m, from, to) : m)
        def.strata = Object.fromEntries(
          Object.entries(def.strata).map(([k, list]) => [swap(k, from, to), list.map(s => (s.members ? { ...s, members: s.members.map(m => member(k, m)) } : s))]),
        )
        changed = true
      }
      if (def.layout?.modules && Object.keys(def.layout.modules).some(id => under(id, from))) {
        def.layout.modules = Object.fromEntries(Object.entries(def.layout.modules).map(([id, p]) => [swap(id, from, to), p]))
        changed = true
      }
      if (key !== ROOT_MOUNT && under(key, from)) {
        const mount = swap(key, from, to)
        delete this.draft[key]
        def.mount = mount
        this.draft[mount] = def
        this.fx.renamedSketches.push([key, mount])
        this.touch(mount)
      } else if (changed) this.touch(key)
    }
  }

  /** 一端在 ids（或其子树）里的关系 ID（移动前取，移动后按 ID 找回） */
  relationsTouching(ids: readonly string[]): Set<string> {
    const out = new Set<string>()
    for (const d of Object.values(this.draft)) for (const r of d.relations ?? []) if (ids.some(id => under(r.from, id) || under(r.to, id))) out.add(r.id)
    return out
  }

  /**
   * X7d（ADR-0066）：移动后关系始终记精确端点——不改写端点，只把不再合本层（X9）的关系搬到它该在的那一张：
   * 先试较深一端所在的草图（没有则按 X18 推出），再试另一端的；连了自己、祖先或后代的去掉（M6）；搬去处已有同 ID 或同对同类型的不重复放。
   */
  rehome(ids: ReadonlySet<string>) {
    for (const key of Object.keys(this.draft)) {
      const def = this.draft[key]
      for (const r of [...(def.relations ?? [])]) {
        if (!ids.has(r.id) || relationFits(key, r.from, r.to)) continue
        const drop = () => {
          def.relations = def.relations!.filter(x => x !== r)
          if (!def.relations.length) delete def.relations
          const label = def.layout?.relations?.[r.id]
          if (def.layout?.relations) delete def.layout.relations[r.id]
          this.touch(key)
          return label
        }
        if (lineal(r.from, r.to)) {
          drop()
          this.fx.removed.push(r.id)
          continue
        }
        const [deep, other] = r.from.split('.').length >= r.to.split('.').length ? [r.from, r.to] : [r.to, r.from]
        const to = [homeMount(deep), homeMount(other)].find(m => m !== key && relationFits(m, r.from, r.to))
        if (!to) continue
        const label = drop()
        const dst = this.ensure(to)
        const rels = (dst.relations ??= [])
        if (rels.some(x => x.id === r.id || (x.from === r.from && x.to === r.to && x.type === r.type))) {
          if (!rels.some(x => x.id === r.id)) this.fx.removed.push(r.id)
        } else {
          rels.push(r)
          if (label) ((dst.layout ??= {}).relations ??= {})[r.id] = label
        }
        this.touch(to)
      }
    }
  }

  /** 把一组本草图的模块从原位置摘下（同一列表从后往前） */
  detach(hits: readonly LocatedModule[]) {
    for (const h of [...hits].sort((a, b) => b.index - a.index)) h.list.splice(h.index, 1)
  }
}

const fullId = (parent: string, id: string) => (id.startsWith(`${parent}.`) ? id : `${parent}.${id.trim()}`)
const nodeCopy = (node: ModuleDef, id: string, from: readonly string[]): ModuleDef => {
  // ADR-0052：层是原父模块的分类，换到别的父模块下不带过去
  const { children: _c, parent: _p, from: _f, stratum: _s, ...rest } = node
  return { ...rest, id, ...(from.length && !(from.length === 1 && from[0] === id) ? { from: [...from] } : {}) }
}

/** 本草图的一个模块（层除外时 notLayer） */
function own(def: SketchDef, id: string, notLayer = true): LocatedModule | Reject {
  const hit = locate(def, id)
  if (!hit) return no('not-found', `草图里没有模块「${id}」`)
  if (notLayer && isRootLayer(def, id)) return no('invalid', `「${id}」是层：层只在根草图里增删改排序`)
  return hit
}
const isReject = (x: unknown): x is Reject => !!x && typeof x === 'object' && 'code' in x && 'reason' in x

/** 移走模块时：它的接口跟着走（owner 换新 ID），closed 里的它搬到目标草图 */
function carry(s: Session, src: SketchDef, dst: SketchDef, id: string, to: string) {
  const ifaces = (src.interfaces ?? []).filter(x => x.owner && under(x.owner, id))
  if (ifaces.length) {
    src.interfaces = src.interfaces!.filter(x => !ifaces.includes(x))
    if (!src.interfaces.length) delete src.interfaces
    ;(dst.interfaces ??= []).push(...ifaces.map(x => ({ ...x, owner: swap(x.owner!, id, to) })))
  }
  if (src.closed?.includes(id)) {
    src.closed = src.closed.filter(c => c !== id)
    if (!src.closed.length) delete src.closed
    ;(dst.closed ??= []).push(to)
  }
  if (src.layout?.modules?.[id]) delete src.layout.modules[id]
  void s
}

function merge(s: Session, op: Extract<DesignEditOp, { op: 'merge' }>): Reject | null {
  const def = s.sketch(op.sketch)
  if (isReject(def)) return def
  const ids = [...new Set(op.ids)]
  if (ids.length < 2) return no('too-few', '合并至少要选两个模块（X7j）')
  if (!op.name.trim()) return no('invalid', '模块名称不能为空')
  const hits: LocatedModule[] = []
  for (const id of ids) {
    const h = own(def, id)
    if (isReject(h)) return h
    hits.push(h)
  }
  const parent = hits[0].parentId
  if (!parent || hits.some(h => h.parentId !== parent)) return no('invalid', '只能合并同一层的模块（X7j）')
  const newId = fullId(parent, op.id)
  const bad = s.checkId(newId, parent)
  if (bad) return bad
  const closure = [...new Set(hits.flatMap(h => s.closureOf(h.node)))]
  const kinds = new Set(hits.map(h => h.node.kind))
  const kind = op.kind ?? (kinds.size === 1 ? [...kinds][0] : undefined)
  // ADR-0052：来源同属一层时，合并结果留在这层
  const layers = new Set(hits.map(h => stratumOfMember(def, strataKey(def, h.parentId), h.id, h.node)?.id))
  const stratum = layers.size === 1 ? [...layers][0] : undefined
  const node: ModuleDef = {
    id: newId,
    name: op.name.trim(),
    ...(kind ? { kind } : {}),
    ...(stratum !== undefined ? { stratum } : {}),
    ...(closure.length >= 2 ? { from: closure } : {}),
  }
  const first = hits[0]
  first.list.splice(first.index, 0, node)
  const shifted = hits.map(h => (h.list === first.list && h.index >= first.index ? { ...h, index: h.index + 1 } : h))
  s.detach(shifted)
  for (const id of ids) if (def.layout?.modules?.[id]) delete def.layout.modules[id]
  // 下一层草图：来源各成一个子模块（from 指向基线来源），来源之间的关系、来源的接口与 closed 随来源进入
  const child = s.ensure(newId)
  const as = (id: string) => `${newId}.${shortName(id)}`
  child.modules = (child.modules ?? []).filter(m => !ids.some(id => m.id === as(id)))
  for (const h of hits) child.modules.push(nodeCopy(h.node, as(h.id), s.closureOf(h.node)))
  const inside = (def.relations ?? []).filter(r => ids.includes(r.from) && ids.includes(r.to))
  if (inside.length) {
    def.relations = def.relations!.filter(r => !inside.includes(r))
    child.relations = [...(child.relations ?? []).filter(r => !inside.some(x => x.id === r.id)), ...inside.map(r => ({ ...r, from: as(r.from), to: as(r.to) }))]
  }
  for (const id of ids) carry(s, def, child, id, as(id))
  // X7j、X7d（ADR-0066）：来源与外界的关系不改写端点——级联后记到来源的新 ID，随之搬进新模块的下一层（那里是引用），父层显示时聚合到新模块上
  const touching = s.relationsTouching(ids)
  s.fx.created.push(newId)
  s.touch(op.sketch, newId)
  // 前缀级联：来源的子树与挂在它们上的草图换成「新模块.来源短名」
  for (const id of ids) s.cascade(id, as(id))
  s.rehome(touching)
  return null
}

function split(s: Session, op: Extract<DesignEditOp, { op: 'split' }>): Reject | null {
  const def = s.sketch(op.sketch)
  if (isReject(def)) return def
  const hit = own(def, op.id)
  if (isReject(hit)) return hit
  if (op.parts.length < 2) return no('too-few', '拆分至少要拆成两个模块（X7k）')
  const parent = hit.parentId!
  const ids = op.parts.map(p => fullId(parent, p.id))
  if (new Set(ids).size !== ids.length) return no('id-taken', '拆分出的 ID 重复')
  for (const [i, id] of ids.entries()) {
    if (!op.parts[i].name.trim()) return no('invalid', '模块名称不能为空')
    const bad = s.checkId(id, parent, [op.id])
    if (bad) return bad
  }
  const closure = s.closureOf(hit.node)
  // ADR-0052：拆出的模块留在原模块的层
  const layer = stratumOfMember(def, strataKey(def, hit.parentId), op.id, hit.node)?.id
  const nodes = op.parts.map((p, i) => ({
    id: ids[i],
    name: p.name.trim(),
    ...(hit.node.kind ? { kind: hit.node.kind } : {}),
    ...(layer !== undefined ? { stratum: layer } : {}),
    ...(closure.length && !(closure.length === 1 && closure[0] === ids[i]) ? { from: [...closure] } : {}),
  }))
  hit.list.splice(hit.index, 1, ...nodes)
  const at = def.layout?.modules?.[op.id]
  if (at) {
    delete def.layout!.modules![op.id]
    nodes.forEach((n, i) => (def.layout!.modules![n.id] = { x: at.x + (i - (nodes.length - 1) / 2) * 200, ...(at.y !== undefined ? { y: at.y } : {}) }))
  }
  // 原模块的关系不自动分配（待重连，X16）；它的下一层草图随它删除（保留同 ID 的拆分结果时除外）
  if (!ids.includes(op.id))
    for (const m of sketchesUnder(s.draft, op.id)) {
      delete s.draft[m]
      s.fx.removedSketches.push(m)
    }
  s.fx.created.push(...ids.filter(id => id !== op.id))
  if (!ids.includes(op.id)) s.fx.removed.push(op.id)
  s.touch(op.sketch)
  return null
}

function demote(s: Session, op: Extract<DesignEditOp, { op: 'demote' }>): Reject | null {
  const def = s.sketch(op.sketch)
  if (isReject(def)) return def
  if (op.id === op.target) return no('ancestor', '不能降级到自己之下')
  const a = own(def, op.id)
  if (isReject(a)) return a
  const c = own(def, op.target)
  if (isReject(c)) return isReject(c) && c.code === 'invalid' ? no('invalid', '拖到层上是移入（根草图里换层），不是降级') : c
  if (a.parentId !== c.parentId) return no('invalid', '只能降级到同一层的另一个模块之下（X7d）')
  const newId = `${op.target}.${shortName(op.id)}`
  const bad = s.checkId(newId, op.target)
  if (bad) return bad
  const child = s.ensure(op.target)
  ;(child.modules ??= []).push(nodeCopy(a.node, newId, s.closureOf(a.node)))
  carry(s, def, child, op.id, newId)
  s.detach([a])
  // X7d（ADR-0066）：关系不改写端点、记精确成员——级联后搬进目标的下一层（另一端成为那里的引用），父层显示时聚合到目标框上；与目标之间的关系成了连祖先，去掉
  const touching = s.relationsTouching([op.id])
  s.touch(op.sketch, op.target)
  s.cascade(op.id, newId)
  s.rehome(touching)
  return null
}

function promote(s: Session, op: Extract<DesignEditOp, { op: 'promote' }>): Reject | null {
  const def = s.sketch(op.sketch)
  if (isReject(def)) return def
  const up = parentMount(op.sketch)
  if (!up) return no('invalid', '根草图里的模块没有上一层')
  const x = own(def, op.id)
  if (isReject(x)) return x
  const target = s.ensure(up.mount)
  const newId = `${up.parent}.${shortName(op.id)}`
  const bad = s.checkId(newId, up.parent)
  if (bad) return bad
  const node = nodeCopy(x.node, newId, s.closureOf(x.node))
  // ADR-0052：升级上来的模块落在它原来所在模块的层（父层声明了分层时）
  const from = stratumOfMember(target, up.parent, op.sketch)?.id
  if (from !== undefined) node.stratum = from
  else delete node.stratum
  if (up.mount === ROOT_MOUNT) {
    const layer = locate(target, up.parent)
    if (!layer) return no('not-found', `根草图里没有层「${up.parent}」`)
    ;(layer.node.children ??= []).push(node)
  } else (target.modules ??= []).push(node)
  carry(s, def, target, op.id, newId)
  s.detach([x])
  s.touch(op.sketch, up.mount)
  // X7d（ADR-0066）：关系照样记精确端点——级联后不再合本层的搬到父层草图，与下一层留下的模块之间的关系留在原草图（它成了那里的引用）
  const touching = s.relationsTouching([op.id])
  s.cascade(op.id, newId)
  s.rehome(touching)
  return null
}

/**
 * X27（ADR-0066）：搬到任意父模块下（换父、换张）——同降级的写法推广：从原草图摘下、写进新父所在的那一张（没有则按 X18 推出），
 * 记血缘（from 指向基线）、前缀级联；关系不改写端点、搬到它该在的那一张（X7d）。同父用 rename，层（根的子模块）不能搬。
 */
function move(s: Session, op: Extract<DesignEditOp, { op: 'move' }>): Reject | null {
  const def = s.sketch(op.sketch)
  if (isReject(def)) return def
  const a = own(def, op.id)
  if (isReject(a)) return a
  const parent = op.parent.trim()
  const exists = parent && (s.ctx.baseline?.modules.has(parent) || Object.values(s.draft).some(d => locateAll(d).some(m => m.id === parent)))
  if (!exists) return no('not-found', `新父模块「${parent}」不在设计与基线里`)
  if (under(parent, op.id)) return no('ancestor', `不能把「${op.id}」搬到它自己或它的后代之下`)
  const from = a.parentId ?? def.mount
  if (from === parent) return no('invalid', '父没变：改 ID 用 rename')
  const newId = `${parent}.${op.newId?.trim() ? shortName(fullId(parent, op.newId)) : shortName(op.id)}`
  const bad = s.checkId(newId, parent)
  if (bad) return bad
  const mount = homeMount(newId)
  const dst = s.sketch(mount)
  if (isReject(dst)) return dst
  const touching = s.relationsTouching([op.id])
  const node = nodeCopy(a.node, newId, s.closureOf(a.node))
  s.detach([a])
  placeModule(dst, node, parent)
  carry(s, def, dst, op.id, newId)
  s.touch(op.sketch, mount)
  s.cascade(op.id, newId)
  s.rehome(touching)
  return null
}

function moveIn(s: Session, op: Extract<DesignEditOp, { op: 'moveIn' }>): Reject | null {
  const root = s.ensure(ROOT_MOUNT)
  const a = own(root, op.id)
  if (isReject(a)) return a
  const layer = locate(root, op.layer)
  if (!layer || !isRootLayer(root, op.layer)) return no('not-found', `根草图里没有层「${op.layer}」`)
  if (a.parentId === op.layer) return null
  if (!a.parentId || a.nested === false) return no('root-only', '移入只用于根草图里层的直接子模块（X7d）')
  const newId = `${op.layer}.${shortName(op.id)}`
  const bad = s.checkId(newId, op.layer)
  if (bad) return bad
  s.detach([a])
  ;(layer.node.children ??= []).push(nodeCopy(a.node, newId, s.closureOf(a.node)))
  if (root.layout?.modules?.[op.id]) {
    root.layout.modules[newId] = root.layout.modules[op.id]
    delete root.layout.modules[op.id]
  }
  s.touch(ROOT_MOUNT)
  s.cascade(op.id, newId)
  return null
}

function rename(s: Session, op: Extract<DesignEditOp, { op: 'rename' }>): Reject | null {
  const def = s.sketch(op.sketch)
  if (isReject(def)) return def
  const x = own(def, op.id, false)
  if (isReject(x)) return x
  const newId = x.parentId ? fullId(x.parentId, op.newId) : op.newId.trim()
  if (newId === op.id) return null
  const bad = x.parentId
    ? s.checkId(newId, x.parentId)
    : !ID_PATTERN.test(newId) || newId.includes('.')
      ? no('id-format', `层 ID「${newId}」不合法`)
      : s.taken().has(newId)
        ? no('id-taken', `ID「${newId}」已被占用`)
        : null
  if (bad) return bad
  s.touch(op.sketch)
  s.cascade(op.id, newId)
  return null
}

function remove(s: Session, op: Extract<DesignEditOp, { op: 'remove' }>): Reject | null {
  const def = s.sketch(op.sketch)
  if (isReject(def)) return def
  const r = applyEdit(def, { op: 'removeModule', id: op.id }, s.editContext())
  if (!r.ok) return no(r.code, r.reason)
  s.draft[op.sketch] = r.sketch
  s.fx.removed.push(...r.effects.removed)
  s.touch(op.sketch)
  // X7e：挂在它或它后代上的草图一并删；其他草图里以它（或后代）为端点的关系、它提供的接口一并删
  for (const m of sketchesUnder(s.draft, op.id)) {
    delete s.draft[m]
    s.fx.removedSketches.push(m)
  }
  for (const [key, d] of Object.entries(s.draft)) {
    const rels = (d.relations ?? []).filter(x => under(x.from, op.id) || under(x.to, op.id))
    const ifs = (d.interfaces ?? []).filter(x => x.owner && under(x.owner, op.id))
    if (!rels.length && !ifs.length) continue
    if (rels.length) d.relations = d.relations!.filter(x => !rels.includes(x))
    if (ifs.length) d.interfaces = d.interfaces!.filter(x => !ifs.includes(x))
    s.fx.removed.push(...rels.map(x => x.id), ...ifs.map(x => x.id))
    s.touch(key)
  }
  return null
}

/** 基线模块所在的那一层草图：父是根下的层（或根）时为根挂载，否则为父模块 */
function baselineMount(b: NonNullable<DesignEditContext['baseline']>, parent: string): string {
  if (parent === b.rootId) return ROOT_MOUNT
  return b.modules.get(parent)?.parentId === b.rootId ? ROOT_MOUNT : parent
}

/**
 * DL-2：恢复到基线——删掉设计里的这些模块（级联同 remove），把基线模块按底稿（X18 的结构字段）放回它在基线里的那一层；
 * 那一层的父在设计里改了 ID 时按前缀映射放到新父下（记 from）。底稿里一端是它、另一端在编辑中可见的关系一并放回（沿用基线 ID）。
 */
function restore(s: Session, op: Extract<DesignEditOp, { op: 'restore' }>): Reject | null {
  const b = s.ctx.baseline
  if (!b) return no('invalid', '没有基线：不能恢复到基线（X18）')
  for (const id of op.restore) if (!b.modules.has(id)) return no('not-found', `基线里没有模块「${id}」`)
  for (const r of op.remove) {
    const out = remove(s, { op: 'remove', sketch: r.sketch, id: r.id })
    if (out) return out
  }
  const map = prefixMap(sketchLineage(Object.values(s.draft)))
  op.restore.forEach(id => {
    const parent = b.modules.get(id)!.parentId
    const at = parent === b.rootId ? parent : mapId(map, parent)
    const as = at === parent ? id : `${at}.${shortName(id)}`
    const mount = at === parent ? baselineMount(b, parent) : at.includes('.') ? at : ROOT_MOUNT
    const def = s.ensure(mount)
    s.touch(mount)
    if (locate(def, as)) return
    const node: ModuleDef = { ...structural(b, id, as), ...(as !== id ? { from: [id] } : {}) }
    placeModule(def, node, parent === b.rootId ? undefined : at)
    s.fx.created.push(as)
    // 底稿里与它相连的关系（两端在编辑中可见、同一对同类型没有的）沿用基线 ID 放回
    const ctx = s.editContext()
    const known = (x: string) => !!locate(def, x) || !!ctx.known?.(x) || x === def.mount
    const scope = mountScope(b, mount === ROOT_MOUNT ? ROOT_MOUNT : parent)
    for (const rid of scope.relations) {
      const r = b.relations.get(rid)!
      if (r.from !== id && r.to !== id) continue
      const [from, to] = [r.from === id ? as : mapId(map, r.from), r.to === id ? as : mapId(map, r.to)]
      if (!known(from) || !known(to) || from === to) continue
      const rels = (def.relations ??= [])
      if (rels.some(x => x.id === rid || (x.from === from && x.to === to && x.type === r.type))) continue
      rels.push({ id: rid, from, to, type: r.type })
      s.fx.created.push(rid)
    }
  })
  return null
}

/** 设计里一个模块所在的草图与位置 */
function findModule(draft: Draft, id: string): { mount: string; hit: LocatedModule } | null {
  for (const [mount, def] of Object.entries(draft)) {
    const hit = locate(def, id)
    if (hit) return { mount, hit }
  }
  return null
}

/**
 * DL-1：按轮快照恢复——模块与关系恢复成快照里的样子：同一草图同一父下的原地换字段（子模块不动），否则摘下再按快照放回；
 * 快照里没有的删掉。位置一并恢复。之后：因此消失的模块所挂的草图删掉，快照里挂在恢复回来的模块上、会话里没有的草图放回，
 * 一端是因此消失的模块的关系删掉。
 */
function restoreEntities(s: Session, op: Extract<DesignEditOp, { op: 'restoreEntities' }>): Reject | null {
  const snap = op.snapshot
  const present = (id: string) => !!findModule(s.draft, id)
  const before = new Set(op.modules.filter(present))
  const ensureSnapSketch = (mount: string): SketchDef | null => {
    if (s.draft[mount]) return s.draft[mount]
    if (!snap[mount]) return null
    s.draft[mount] = structuredClone(snap[mount]) as SketchDef
    s.fx.createdSketches.push(mount)
    return s.draft[mount]
  }
  for (const id of op.modules) {
    const cur = findModule(s.draft, id)
    const was = findModule(snap as Draft, id)
    const pos = was ? snap[was.mount].layout?.modules?.[id] : undefined
    if (cur && was && cur.mount === was.mount && cur.hit.parentId === was.hit.parentId) {
      const node = cur.hit.node as unknown as Record<string, unknown>
      const { children: _c, ...fields } = structuredClone(was.hit.node)
      for (const k of Object.keys(node)) if (k !== 'children') delete node[k]
      Object.assign(node, fields)
      const lay = s.draft[cur.mount].layout
      if (lay?.modules && pos) lay.modules[id] = { ...pos }
      s.touch(cur.mount)
      continue
    }
    if (cur) {
      cur.hit.list.splice(cur.hit.index, 1)
      if (s.draft[cur.mount].layout?.modules) delete s.draft[cur.mount].layout!.modules![id]
      s.touch(cur.mount)
      if (!was) s.fx.removed.push(id)
    }
    if (was) {
      const def = ensureSnapSketch(was.mount)
      if (!def || locate(def, id)) continue
      const { children, ...fields } = structuredClone(was.hit.node)
      const keep = (children ?? []).filter(c => !present(c.id))
      const node: ModuleDef = { ...fields, ...(keep.length ? { children: keep } : {}) }
      placeModule(def, node, was.hit.parentId)
      if (pos) (def.layout ??= {}).modules = { ...(def.layout.modules ?? {}), [id]: { ...pos } }
      if (!cur) s.fx.created.push(id)
      s.touch(was.mount)
    }
  }
  for (const rid of op.relations) {
    for (const [mount, def] of Object.entries(s.draft))
      if (def.relations?.some(r => r.id === rid)) {
        def.relations = def.relations.filter(r => r.id !== rid)
        if (!def.relations.length) delete def.relations
        if (def.layout?.relations) delete def.layout.relations[rid]
        s.touch(mount)
      }
    for (const [mount, def] of Object.entries(snap)) {
      const r = def.relations?.find(x => x.id === rid)
      if (!r) continue
      const dst = ensureSnapSketch(mount)
      if (!dst) continue
      ;(dst.relations ??= []).push(structuredClone(r))
      const label = def.layout?.relations?.[rid]
      if (label) ((dst.layout ??= {}).relations ??= {})[rid] = structuredClone(label)
      s.touch(mount)
    }
  }
  const gone = new Set([...before].filter(id => !present(id)))
  for (const m of Object.keys(s.draft))
    if (m !== ROOT_MOUNT && [...gone].some(g => under(m, g))) {
      delete s.draft[m]
      s.fx.removedSketches.push(m)
    }
  for (const id of op.modules) if (present(id) && snap[id] && !s.draft[id]) ensureSnapSketch(id)
  for (const [mount, def] of Object.entries(s.draft)) {
    const dead = (def.relations ?? []).filter(r => [r.from, r.to].some(e => [...gone].some(g => under(e, g))))
    if (!dead.length) continue
    def.relations = def.relations!.filter(r => !dead.includes(r))
    if (!def.relations.length) delete def.relations
    s.fx.removed.push(...dead.map(r => r.id))
    s.touch(mount)
  }
  return null
}

function single(s: Session, mount: string, edit: EditOp): Reject | null {
  if (edit.op === 'renameModule') return rename(s, { op: 'rename', sketch: mount, id: edit.id, newId: edit.newId })
  if (edit.op === 'removeModule') return remove(s, { op: 'remove', sketch: mount, id: edit.id })
  // X25：根的层即模块——删层同删除模块（连子树与挂在它上的草图）
  if (edit.op === 'removeStratum' && edit.parent === ROOT_MOUNT) {
    const def = s.sketch(mount)
    if (isReject(def)) return def
    const member = stratumOfMember(def, ROOT_MOUNT, edit.id)?.members?.[0] ?? strataIn(def, ROOT_MOUNT).find(x => x.id === edit.id)?.members?.[0] ?? edit.id
    return remove(s, { op: 'remove', sketch: mount, id: member })
  }
  const def = s.sketch(mount)
  if (isReject(def)) return def
  if (mount !== ROOT_MOUNT && (edit.op === 'addLayer' || edit.op === 'reorderLayer' || edit.op === 'setMayDependOn'))
    return no('root-only', '层的增删改排序只在根草图里做（X7）')
  const r = applyEdit(def, edit, s.editContext())
  if (!r.ok) return no(r.code, r.reason)
  s.draft[mount] = r.sketch
  s.fx.created.push(...r.effects.created)
  s.fx.renamed.push(...r.effects.renamed)
  s.fx.removed.push(...r.effects.removed)
  s.touch(mount)
  return null
}

/**
 * X28（第二十三轮补丁 C23）：草图地址换算——写到根下的层（挂载点不含点，如「state」）、设计里又没有挂在它上的那一张时，换算到根草图：
 * 层的子模块画在根草图里（X9），地址可推出来，不要人或 AI 写对。人与 AI 同一出口（applyDesignEdit 入口）；其余地址原样。
 */
export const sheetAddress = (mount: string, design?: SketchSet): string =>
  mount !== ROOT_MOUNT && mount && !mount.includes('.') && !design?.[mount] ? ROOT_MOUNT : mount

export function normalizeSheet(op: DesignEditOp, design?: SketchSet): DesignEditOp {
  if (op.op === 'restore') {
    const remove = op.remove.map(r => ({ ...r, sketch: sheetAddress(r.sketch, design) }))
    return remove.some((r, k) => r.sketch !== op.remove[k].sketch) ? { ...op, remove } : op
  }
  if ('sketch' in op && sheetAddress(op.sketch, design) !== op.sketch) return { ...op, sketch: sheetAddress(op.sketch, design) }
  return op
}

/** 操作落在哪一张（换算后的挂载点）；moveIn 在根草图；restore / restoreEntities 不属于某一张（撤回，为 null） */
export function sheetOf(op: DesignEditOp, design?: SketchSet): string | null {
  if (op.op === 'moveIn') return ROOT_MOUNT
  if (op.op === 'restore' || op.op === 'restoreEntities') return null
  return sheetAddress(op.sketch, design)
}

export function applyDesignEdit(design: SketchSet, raw: DesignEditOp, ctx: DesignEditContext): DesignEditResult {
  const op = normalizeSheet(raw, design)
  const s = new Session(structuredClone({ ...design }) as Draft, ctx)
  const out =
    op.op === 'edit'
      ? single(s, op.sketch, op.edit)
      : op.op === 'merge'
        ? merge(s, op)
        : op.op === 'split'
          ? split(s, op)
          : op.op === 'demote'
            ? demote(s, op)
            : op.op === 'promote'
              ? promote(s, op)
              : op.op === 'moveIn'
                ? moveIn(s, op)
                : op.op === 'move'
                  ? move(s, op)
                : op.op === 'rename'
                  ? rename(s, op)
                  : op.op === 'restore'
                    ? restore(s, op)
                    : op.op === 'restoreEntities'
                      ? restoreEntities(s, op)
                      : remove(s, op)
  if (out) return { ok: false, ...out }
  // ADR-0052：挪走的模块不再列在原层的成员里（成员只在持久草图里的照留）
  const inDesign = new Set(Object.values(s.draft).flatMap(d => locateAll(d).map(m => m.id)))
  for (const def of Object.values(s.draft)) pruneStrata(def, id => inDesign.has(id) || knownModules(def, ctx.persistent).has(id))
  return { ok: true, design: s.draft, effects: s.fx }
}

/**
 * X29（第二十三轮补丁 C23；第二十八轮 1a O3、O4 修订为按操作计，02 X29 已改写）：一串设计级操作逐条隔离应用——
 * 哪一条做不成，只这一条不落，其余按原顺序照常落（不再整张回滚：一个 ID 冲突连累同张 6 条，00-field O4）。
 * - 依赖它的后续操作应用时自然做不成、也不落（连带），原因照实写它自己的。
 * - 做成了但让某张草图格式不合格（O3：坏字段写进草图会让整张不画、拒存）或让关系 ID 跨张指向两条不同的边（O4）的，同样只丢这一条。
 * - 新建碰到已有 ID 的，原因里提示改用 updateModule / merge（随提议卡结果带进下一轮上下文）。
 * - 不属于某一张的操作（撤回用的 restore / restoreEntities）做不成时整串不落（撤回是这一轮的前提）。
 * 纯函数：只试算，返回收下的操作（原顺序）与没落的那几条；真正应用由调用方一次性做成一步。
 */
/** 没落的一条：所在的张、原因、条数（按操作计恒为 1；旧转录里按张计的可能大于 1）、第几条（在传入的操作里，从 1 数） */
export interface SheetFailure {
  sheet: string
  reason: string
  ops: number
  op?: number
}

export type SheetIsolation = { ok: true; ops: DesignEditOp[]; failed: SheetFailure[] } | { ok: false; reason: string }

/** O4：新建碰到已有 ID 时给 AI 的改法 */
const ID_TAKEN_HINT = '已有这个 ID：要改它用 updateModule；要把几块并成一块用 merge，并换一个没用过的 ID'

/** O4：一个设计里关系 ID 指向不止一条边（两端或类型不同）的那些 ID */
export function relationIdConflicts(design: SketchSet): Set<string> {
  const seen = new Map<string, string>()
  const out = new Set<string>()
  for (const def of Object.values(design))
    for (const r of def.relations ?? []) {
      const e = `${r.from}→${r.to}:${r.type ?? ''}`
      const was = seen.get(r.id)
      if (was === undefined) seen.set(r.id, e)
      else if (was !== e) out.add(r.id)
    }
  return out
}

/** O3、O4：一步做成之后新出现的问题（格式不合格的张、跨张冲突的关系 ID）；没有为 null */
function introduced(before: SketchSet, after: SketchSet): string | null {
  for (const [mount, def] of Object.entries(after)) {
    if (before[mount] === def) continue
    const was = new Set(before[mount] ? sketchShapeIssues(migrateSketch(before[mount])).map(x => `${x.path} ${x.message}`) : [])
    const now = sketchShapeIssues(migrateSketch(def)).filter(x => !was.has(`${x.path} ${x.message}`))
    if (now.length) return `会让「${mount}」那张格式不合格：${now.map(x => `${x.path || '（整张）'} ${x.message}`).join('；')}`
  }
  // 只算这一步在已有的张上新写、改写的关系（新推出的张照基线复制，里面和别张不一致的是旧账，由校验 sketch.relation-id-conflict 提醒，不拦这一步）
  const touched = new Set<string>()
  for (const [mount, def] of Object.entries(after)) {
    const old = before[mount]
    if (!old || old === def) continue
    const had = new Set((old.relations ?? []).map(r => `${r.id} ${r.from}→${r.to}:${r.type ?? ''}`))
    for (const r of def.relations ?? []) if (!had.has(`${r.id} ${r.from}→${r.to}:${r.type ?? ''}`)) touched.add(r.id)
  }
  const was = relationIdConflicts(before)
  const now = [...relationIdConflicts(after)].filter(x => touched.has(x) && !was.has(x))
  return now.length ? `关系 ID「${now.join('、')}」在另一张草图里已经指另一条边：同一个 ID 只能指一条边，换一个 ID 或改用 updateRelation` : null
}

export function isolateBySheet(design: SketchSet, ops: readonly DesignEditOp[], ctx: DesignEditContext): SheetIsolation {
  const failed: SheetFailure[] = []
  const keep: DesignEditOp[] = []
  let cur = design
  for (const [k, op] of ops.entries()) {
    const r = applyDesignEdit(cur, op, ctx)
    const reason = !r.ok ? (r.code === 'id-taken' ? `${r.reason}（${ID_TAKEN_HINT}）` : r.reason) : introduced(cur, r.design)
    if (reason === null && r.ok) {
      keep.push(op)
      cur = r.design
      continue
    }
    const sheet = sheetOf(op, design)
    if (sheet === null) return { ok: false, reason: reason ?? '撤回做不成' }
    failed.push({ sheet, reason: reason ?? '做不成', ops: 1, op: k + 1 })
  }
  return { ok: true, ops: keep, failed }
}
