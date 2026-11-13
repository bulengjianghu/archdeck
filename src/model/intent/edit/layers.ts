/**
 * 层操作（C-1、C-2、C-3、C-9，ADR-0052）：根草图的层即根的单成员层——加层（新建根的子模块与它的层，按插入位置给 order，层序重排为 1…N）、
 * 层排序、删层（同删除模块，层随之删掉）、可依赖的层（写在 strata 的层上，按层 ID）。操作里的「层」按带寻址，即成员模块 ID。
 * X25（ADR-0066）：分层操作族 addStratum / updateStratum / removeStratum / reorderStratum / setStratumDeps 按（父模块键, 层 ID）寻址，
 * 根（root）与非根（草图 strata.<挂载点或本张模块>）同一套；根的层即模块，加层、删层、排序落到上面的模块操作。
 */
import { ROOT_MOUNT, type SketchDef, type StratumDef } from '../../types'
import type { EditContext, StratumPatch } from '../types'
import { migrateSketch } from '../../load'
import { ID_PATTERN, kebab, locateAll, moduleId, takenIds } from './locate'
import { removeModule } from './modules'
import { checkNewId, done, ownModule, reject, type OpOutcome } from './shared'
import { isRootLayer, renumberRoot, setStratum, strataIn, strataKey, stratumOfMember } from './strata'

/**
 * 设计草图还没写根的分层、持久草图（骨架）写了时，先整份带上（X7b、ADR-0052：同一父模块的分层草图之间后者整份覆盖前者，
 * 改层序就要写全；持久草图本身不动）
 */
function ensureRootStrata(def: SketchDef, ctx: EditContext): void {
  if (def.strata?.[ROOT_MOUNT]) return
  const from = ctx.persistent.map(p => migrateSketch(p.def)).find(d => d.mount === ROOT_MOUNT && d.strata?.[ROOT_MOUNT])?.strata?.[ROOT_MOUNT]
  if (from) (def.strata ??= {})[ROOT_MOUNT] = structuredClone(from)
}

/** 根的层带（成员模块 ID），按层序：根的分层里的成员在前，没归层的本草图顶层模块在后 */
const bandsOf = (def: SketchDef) => {
  const listed = [...strataIn(def, ROOT_MOUNT)].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity)).flatMap(s => s.members ?? [])
  const rest = (def.modules ?? []).filter(m => m.parent === undefined && !listed.includes(m.id)).map(m => m.id)
  return [...listed, ...rest]
}

/** 把带 id 放到第 pos 位，层序重排为 1…N */
function placeLayer(def: SketchDef, id: string, pos: number): void {
  const rest = bandsOf(def).filter(x => x !== id)
  rest.splice(Math.max(0, Math.min(pos, rest.length)), 0, id)
  renumberRoot(def, rest)
}

export function addLayer(def: SketchDef, ctx: EditContext, name: string, at: number, id?: string): OpOutcome {
  if (!name.trim()) return reject('invalid', '层名称不能为空')
  if (def.mount !== ROOT_MOUNT) return reject('root-only', '层的增删改排序只在根草图里做（X7）')
  const newId = id?.trim() || moduleId(undefined, name, takenIds(def, ctx.persistent))
  const bad = checkNewId(def, ctx, newId, undefined)
  if (bad) return bad
  ensureRootStrata(def, ctx)
  ;(def.modules ??= []).push({ id: newId, name: name.trim() })
  const strata = (def.strata ??= {})
  ;(strata[ROOT_MOUNT] ??= []).push({ id: newId, name: name.trim(), members: [newId] })
  placeLayer(def, newId, at)
  return done({ created: [newId] })
}

export function reorderLayer(def: SketchDef, ctx: EditContext, id: string, to: number): OpOutcome {
  const own = ownModule(def, ctx, id)
  if (!own.ok) return own.out
  ensureRootStrata(def, ctx)
  if (!isRootLayer(def, id) || !stratumOfMember(def, ROOT_MOUNT, id)) return reject('invalid', `「${id}」不是层`)
  placeLayer(def, id, to)
  return done()
}

export function setMayDependOn(def: SketchDef, ctx: EditContext, id: string, deps: readonly string[]): OpOutcome {
  const own = ownModule(def, ctx, id)
  if (!own.ok) return own.out
  ensureRootStrata(def, ctx)
  const layer = isRootLayer(def, id) ? stratumOfMember(def, ROOT_MOUNT, id) : undefined
  if (!layer) return reject('invalid', `「${id}」不是层，可依赖的层只写在层上`)
  if (deps.includes(id)) return reject('invalid', '层不能依赖自己')
  const targets = deps.map(d => ({ d, s: isRootLayer(def, d) ? stratumOfMember(def, ROOT_MOUNT, d) : undefined }))
  const missing = targets.filter(t => !t.s).map(t => t.d)
  if (missing.length) return reject('not-found', `不是草图里的层：${missing.join('、')}`)
  layer.mayDependOn = [...new Set(targets.map(t => t.s!.id))]
  return done()
}

/** C-3：删层同删除模块（连子树一起删，它的层随之删掉） */
export const removeLayer = removeModule

// ── X25（ADR-0066）：分层操作——根与非根同一套，按（父模块键, 层 ID）寻址 ──

/** X25：能在这张草图里声明分层的父模块键——非根草图的挂载点、根草图的 root，或本草图里的模块 */
function strataParent(def: SketchDef, parent: string): OpOutcome | null {
  if (parent === strataKey(def, undefined)) return null
  if (locateAll(def).some(m => m.id === parent)) return null
  return reject('not-found', `「${parent}」不在本草图里：分层写在父模块所在的那一张（本张可用：${[strataKey(def, undefined), ...locateAll(def).map(m => m.id)].slice(0, 6).join('、')}…）`)
}

/** 这张草图里还没写这个父模块的分层、持久草图写了时先整份带上（同 ensureRootStrata；后者整份覆盖前者，ADR-0052） */
function ensureStrata(def: SketchDef, ctx: EditContext, key: string): void {
  if (def.strata?.[key]) return
  if (key === ROOT_MOUNT) return ensureRootStrata(def, ctx)
  const from = ctx.persistent.map(p => migrateSketch(p.def)).find(d => d.strata?.[key])?.strata?.[key]
  if (from) (def.strata ??= {})[key] = structuredClone(from)
}

const findStratum = (def: SketchDef, key: string, id: string) => strataIn(def, key).find(s => s.id === id)
const noStratum = (def: SketchDef, key: string, id: string) =>
  reject('not-found', `「${key}」下没有层「${id}」${strataIn(def, key).length ? `（有：${strataIn(def, key).map(s => s.id).join('、')}）` : '：它在本草图里还没有声明分层'}`)

/** 层序重排为 1…N（按列表顺序） */
function renumber(def: SketchDef, key: string): void {
  def.strata![key] = strataIn(def, key).map((s, i) => ({ ...s, order: i + 1 }))
}

/** 父模块的直接子模块（本草图里的）：非根草图的挂载点为本张模块，其余为嵌套的 children */
function childrenOf(def: SketchDef, key: string): string[] {
  const all = locateAll(def)
  if (key === ROOT_MOUNT) return all.filter(m => m.parentId === undefined).map(m => m.id)
  if (key === def.mount) return all.filter(m => !m.nested && m.parentId === undefined).map(m => m.id).concat(all.filter(m => m.parentId === key).map(m => m.id))
  return all.filter(m => m.parentId === key).map(m => m.id)
}

/**
 * X25：加层。根（root）同 addLayer——层即根的单成员层，连同成员模块一起建；非根只建分类（成员可随之给出，等同逐个 setStratum）。
 * at 缺省放在最后；层 ID 缺省由名称生成（父模块内唯一）。
 */
export function addStratum(
  def: SketchDef,
  ctx: EditContext,
  op: { parent: string; name: string; id?: string; at?: number; asks?: string; admits?: string; abstraction?: string; members?: string[] },
): OpOutcome {
  if (!op.name.trim()) return reject('invalid', '层名称不能为空')
  if (op.parent === ROOT_MOUNT) {
    if (def.mount !== ROOT_MOUNT) return reject('root-only', '根的层只在根草图里加')
    const out = addLayer(def, ctx, op.name, op.at ?? Infinity, op.id)
    if ('reject' in out) return out
    const s = stratumOfMember(def, ROOT_MOUNT, out.effects.created[0])!
    if (op.asks?.trim()) s.asks = op.asks.trim()
    if (op.admits?.trim()) s.admits = op.admits.trim()
    if (op.abstraction?.trim()) s.abstraction = op.abstraction.trim()
    return out
  }
  const bad = strataParent(def, op.parent)
  if (bad) return bad
  ensureStrata(def, ctx, op.parent)
  const list = strataIn(def, op.parent)
  let id = op.id?.trim() || kebab(op.name)
  for (let k = list.length + 1; !id || (!op.id?.trim() && list.some(s => s.id === id)); k++) id = `s${k}`
  if (!ID_PATTERN.test(id) || id.includes('.')) return reject('id-format', `层 ID「${id}」只能包含字母、数字和 _ : -，且以字母或数字开头`)
  if (list.some(s => s.id === id)) return reject('id-taken', `「${op.parent}」下已有层「${id}」`)
  const next: StratumDef = {
    id,
    name: op.name.trim(),
    ...(op.asks?.trim() ? { asks: op.asks.trim() } : {}),
    ...(op.admits?.trim() ? { admits: op.admits.trim() } : {}),
    ...(op.abstraction?.trim() ? { abstraction: op.abstraction.trim() } : {}),
    mayDependOn: [],
    members: [],
  }
  const at = Math.max(0, Math.min(op.at ?? list.length, list.length))
  ;(def.strata ??= {})[op.parent] = [...list.slice(0, at), next, ...list.slice(at)]
  renumber(def, op.parent)
  for (const m of op.members ?? []) {
    const r = setStratum(def, m, id)
    if (!r.ok) return reject(r.reason.startsWith('草图里没有') ? 'not-found' : 'invalid', r.reason)
  }
  return done()
}

/** X25：改层的名称、问题（asks）、判定问（admits）、原则、单成员理由与层 ID。根的层改名同时改成员模块的名称（单成员层的带即成员） */
export function updateStratum(def: SketchDef, ctx: EditContext, parent: string, id: string, patch: StratumPatch): OpOutcome {
  const bad = parent === ROOT_MOUNT ? (def.mount === ROOT_MOUNT ? null : reject('root-only', '根的层只在根草图里改')) : strataParent(def, parent)
  if (bad) return bad
  ensureStrata(def, ctx, parent)
  const s = findStratum(def, parent, id)
  if (!s) return noStratum(def, parent, id)
  if (patch.name !== undefined && !patch.name.trim()) return reject('invalid', '层名称不能为空')
  for (const k of ['name', 'asks', 'admits', 'abstraction', 'singular'] as const) {
    const v = patch[k]
    if (v === undefined) continue
    if (v.trim()) s[k] = v.trim()
    else if (k !== 'name') delete s[k]
  }
  if (parent === ROOT_MOUNT && patch.name?.trim()) for (const m of s.members ?? []) {
    const hit = locateAll(def).find(x => x.id === m)
    if (hit) hit.node.name = patch.name.trim()
  }
  const to = patch.newId?.trim()
  if (to && to !== id) {
    if (parent === ROOT_MOUNT) return reject('invalid', '根的层 ID 即成员模块 ID：改 ID 用 rename（改模块 ID）')
    if (!ID_PATTERN.test(to) || to.includes('.')) return reject('id-format', `层 ID「${to}」只能包含字母、数字和 _ : -，且以字母或数字开头`)
    if (findStratum(def, parent, to)) return reject('id-taken', `「${parent}」下已有层「${to}」`)
    s.id = to
    for (const x of strataIn(def, parent)) if (x.mayDependOn?.includes(id)) x.mayDependOn = x.mayDependOn.map(d => (d === id ? to : d))
    // X33：层带间距跟着改键
    const gaps = parent === def.mount ? def.layout?.strata : undefined
    if (gaps?.[id]) {
      gaps[to] = gaps[id]
      delete gaps[id]
    }
    for (const m of locateAll(def)) if (m.node.stratum === id && strataKey(def, m.parentId) === parent) m.node.stratum = to
  }
  return done()
}

/**
 * X25：删层。非根只删分类：成员给了 moveTo 就并进那一层，否则成为没归层的（ST-6 提示「不属于任何一层」）；其他层的 mayDependOn 里去掉它。
 * 根的层即模块：删层同删除模块（连子树，design 级的 remove 做级联）。
 */
export function removeStratum(def: SketchDef, ctx: EditContext, parent: string, id: string, moveTo?: string): OpOutcome {
  if (parent === ROOT_MOUNT) return reject('invalid', '根的层即模块：删层用 remove（删除模块，连子树）')
  const bad = strataParent(def, parent)
  if (bad) return bad
  ensureStrata(def, ctx, parent)
  const s = findStratum(def, parent, id)
  if (!s) return noStratum(def, parent, id)
  if (moveTo !== undefined && (moveTo === id || !findStratum(def, parent, moveTo))) return noStratum(def, parent, moveTo)
  const members = [...(s.members ?? []), ...locateAll(def).filter(m => m.node.stratum === id && strataKey(def, m.parentId) === parent).map(m => m.id)]
  for (const m of locateAll(def)) if (m.node.stratum === id && strataKey(def, m.parentId) === parent) delete m.node.stratum
  def.strata![parent] = strataIn(def, parent)
    .filter(x => x.id !== id)
    .map(x => ({
      ...x,
      ...(x.mayDependOn ? { mayDependOn: x.mayDependOn.filter(d => d !== id) } : {}),
      ...(x.id === moveTo ? { members: [...new Set([...(x.members ?? []), ...members])] } : {}),
    }))
  renumber(def, parent)
  // X33：层带间距随层删掉
  if (parent === def.mount && def.layout?.strata?.[id]) {
    delete def.layout.strata[id]
    if (!Object.keys(def.layout.strata).length) delete def.layout.strata
    if (!Object.keys(def.layout).length) delete def.layout
  }
  return done()
}

/** X25：层排序（自上而下第 to 位，0 起）；根同 reorderLayer */
export function reorderStratum(def: SketchDef, ctx: EditContext, parent: string, id: string, to: number): OpOutcome {
  if (parent === ROOT_MOUNT) {
    if (def.mount !== ROOT_MOUNT) return reject('root-only', '根的层只在根草图里排序')
    ensureRootStrata(def, ctx)
    const s = findStratum(def, ROOT_MOUNT, id)
    if (!s?.members?.[0]) return noStratum(def, parent, id)
    return reorderLayer(def, ctx, s.members[0], to)
  }
  const bad = strataParent(def, parent)
  if (bad) return bad
  ensureStrata(def, ctx, parent)
  const list = [...strataIn(def, parent)]
  const at = list.findIndex(s => s.id === id)
  if (at < 0) return noStratum(def, parent, id)
  const [s] = list.splice(at, 1)
  list.splice(Math.max(0, Math.min(to, list.length)), 0, s)
  def.strata![parent] = list
  renumber(def, parent)
  return done()
}

/** X25：可依赖的层（同一父模块下的层 ID；根按层 ID，即成员模块 ID） */
export function setStratumDeps(def: SketchDef, ctx: EditContext, parent: string, id: string, deps: readonly string[]): OpOutcome {
  const bad = parent === ROOT_MOUNT ? (def.mount === ROOT_MOUNT ? null : reject('root-only', '根的层只在根草图里改')) : strataParent(def, parent)
  if (bad) return bad
  ensureStrata(def, ctx, parent)
  const s = findStratum(def, parent, id)
  if (!s) return noStratum(def, parent, id)
  if (deps.includes(id)) return reject('invalid', '层不能依赖自己')
  const missing = deps.filter(d => !findStratum(def, parent, d))
  if (missing.length) return reject('not-found', `「${parent}」下没有层：${missing.join('、')}`)
  s.mayDependOn = [...new Set(deps)]
  return done()
}

/** 父模块下没归层的子模块（本草图里的）——面板与提示用 */
export function unclassified(def: SketchDef, key: string): string[] {
  if (!strataIn(def, key).length) return []
  return childrenOf(def, key).filter(id => !stratumOfMember(def, key, id))
}
