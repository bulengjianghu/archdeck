/**
 * 画布索引（X60，ADR-0089；协调者 2026-11-19 裁定）：草图画布投影用的索引——只给 projectLevel / layoutView / 画布场景，不落盘、不进校验。
 * 校验、对比、改动清单、任务单、认可、归档仍用设计索引（derive.ts designIndex，DV-10 的口径）。
 *
 * 为什么要两套：设计索引只有草图画到的那一层（加上引用补的名字），范围外的关系、孙模块之间的关系、参与者都不在里面，
 * 画出来与浏览的同一层不一样（「两边一致」D1–D3）。画布是「看」，范围外的东西是上下文，不是这份设计的主张。
 *
 * 规则（底 = 当前版本，覆盖 = 设计的草图）：
 *  1. 模块：当前版本全部模块作底，按当前版本的声明顺序；草图画到的模块（locateAll）以设计索引里的为准（草图没写的字段取底里的）；
 *     草图新增的模块排在后面（按设计里的顺序），它们没有更深一层。
 *  2. 草图画到的那一层（mountScope）里、当前版本有而草图里没有（且不是任何模块血缘来源可接上的）模块：连同子树从底里去掉。
 *  3. 改 ID、移动、合并：按血缘（from）的前缀映射（X12 prefixMap / mapId）把底里的 ID 换到设计里的 ID——子树跟着走，
 *     合并的来源成为「结果.来源短名」（同 X12）；拆分的来源接不上（一个来源对多个结果），连同子树去掉。
 *  4. 关系：当前版本全部关系作底，按当前版本的声明顺序；草图（会话里各张）写了的关系一律以草图为准（同 ID 的当前版本关系不论在哪一层都让位）；
 *     写在草图那一层（当前版本与设计基线两边的 mountScope.relations）而草图里没有的——删了，不画；
 *     其余关系两端按 3 换 ID，接不上的（一端被去掉、合并后成了自己连自己）丢掉并计数；草图新增的关系排在后面。
 *  5. 接口同关系（草图那一层的接口以草图为准；其余按 owner 换 ID，接不上的丢掉）。参与者 = 当前版本 ∪ 设计。
 *  6. 分层：草图画到的父模块（挂载点；根挂载为根与各层）以设计索引为准；其余取当前版本，父与成员按 3 换 ID、去掉接不上的。
 *  6′. 草图画到的、声明了分层的父模块下还没归层的子模块，放进最后一条「未归层」带（只在画布索引里）。
 *  7. 场景不带（画布投影用不到；回放不在草图里）。
 * 纯函数。刚复制出的设计（草图 = seedFromBaseline）得到的画布索引与当前版本逐项相同。
 */
import { ROOT_MOUNT, type ArchModel, type InterfaceEntity, type ModelIndex, type ModuleEntity, type RelationEntity, type StratumEntity } from '../types'
import { buildIndex } from '../indexer'
import { UNSTRATIFIED_STRATUM } from '../names'
import { lineageSources, mapId, prefixMap, sketchLineage } from './lineage'
import { mountScope } from './scope'
import { locateAll } from './edit/locate'
import type { SketchSet } from './types'

/** 画布索引里「未归层」带的层 ID（X60；不是落点，设计索引里没有它） */
export { UNSTRATIFIED_STRATUM } from '../names'

export interface CanvasIndex {
  index: ModelIndex
  /** 接不上而丢掉的（报告与测试用）：模块（含子树）与关系 ID，均为当前版本里的 ID */
  dropped: { modules: string[]; relations: string[]; interfaces: string[] }
}

/** 设计里草图画到的父模块：挂载点（根挂载为系统根与各层） */
function drawnParents(design: ModelIndex, sketches: SketchSet): Set<string> {
  const out = new Set<string>()
  for (const mount of Object.keys(sketches)) {
    if (mount === ROOT_MOUNT) {
      out.add(design.rootId)
      for (const l of design.childrenOf.get(design.rootId) ?? []) out.add(l)
    } else out.add(mount)
  }
  return out
}

export function canvasIndex(current: ModelIndex, design: ModelIndex, sketches: SketchSet, baseline?: ModelIndex | null): CanvasIndex {
  const defs = Object.values(sketches)
  const lineage = sketchLineage(defs)
  const map = prefixMap(lineage)
  // 拆分的来源：血缘里出现过、却没有映射（一个来源对多个结果）
  const splitSources = new Set([...lineageSources(lineage)].filter(id => !map.has(id)))
  const sketched = new Set(defs.flatMap(d => locateAll(d).map(m => m.id)))
  if (defs.some(d => d.mount === ROOT_MOUNT)) for (const id of design.childrenOf.get(design.rootId) ?? []) sketched.add(id)

  // 草图画到的那一层（当前版本里的 ID）：模块、写在这一层的关系与接口
  const scopes = Object.keys(sketches).map(m => mountScope(current, m))
  const scopeModules = new Set(scopes.flatMap(s => s.modules))
  // 写在草图那一层的关系：当前版本与设计的基线两边的那一层都算（基线到当前版本之间关系可能被挪出这一层，草图删了它仍要不画）
  const scopeRelations = new Set([...scopes.flatMap(s => s.relations), ...(baseline ? Object.keys(sketches).flatMap(m => mountScope(baseline, m).relations) : [])])
  // 草图（会话里的各张）亲手写了的关系：一律以草图为准——不管当前版本里同 ID 的关系在哪一层、端点是什么（负例见 canvasIndex.test）
  const sketchRelations = new Set(defs.flatMap(d => (d.relations ?? []).map(r => r.id)))
  const scopeInterfaces = new Set(scopes.flatMap(s => s.interfaces))

  // 规则 2、3：去掉的根（当前版本 ID）——草图那一层里接不上的模块
  const droppedRoots = new Set<string>()
  for (const id of scopeModules) {
    // 接得上：草图里还有它（未改动），或血缘把它映射到设计里（改 ID、移动、合并）；拆分的来源不映射（一对多），算接不上
    if (map.has(id) || (sketched.has(id) && !splitSources.has(id))) continue
    droppedRoots.add(id)
  }
  const dropped = (id: string) => (current.pathOf.get(id) ?? [id]).some(x => droppedRoots.has(x))
  /** 当前版本的 ID → 画布索引里的 ID；接不上为 null */
  const translate = (id: string): string | null => (id === current.rootId ? design.rootId : dropped(id) ? null : mapId(map, id))

  const out: { modules: string[]; relations: string[]; interfaces: string[] } = { modules: [], relations: [], interfaces: [] }

  // 规则 1：模块
  const modules: ModuleEntity[] = []
  const emitted = new Set<string>()
  for (const m of current.model.modules) {
    const id = translate(m.id)
    if (!id) {
      out.modules.push(m.id)
      continue
    }
    if (emitted.has(id)) continue
    const d = sketched.has(id) ? design.modules.get(id) : undefined
    // 合并的来源映射为「结果.来源短名」（X12）：它成为合并结果的子模块（同推出的下一层草图 deriveChildSketch）
    const merged = !d && map.has(m.id) ? id.slice(0, id.lastIndexOf('.')) : undefined
    const parentId = d?.parentId ?? merged ?? translate(m.parentId)
    if (!parentId) {
      out.modules.push(m.id)
      continue
    }
    modules.push({ ...m, ...(d ?? {}), id, parentId, seq: modules.length })
    emitted.add(id)
  }
  for (const d of design.model.modules) {
    if (emitted.has(d.id) || !sketched.has(d.id)) continue
    modules.push({ ...d, seq: modules.length })
    emitted.add(d.id)
  }
  // 父模块接不上（草图新加的模块挂在被去掉的模块下）时整枝去掉
  const known = new Set([design.rootId, ...modules.map(m => m.id)])
  let changed = true
  while (changed) {
    changed = false
    for (let i = modules.length - 1; i >= 0; i--)
      if (!known.has(modules[i].parentId)) {
        known.delete(modules[i].id)
        out.modules.push(modules[i].id)
        modules.splice(i, 1)
        changed = true
      }
  }
  const has = (id: string) => known.has(id) || design.actors.has(id) || current.actors.has(id)

  // 规则 4：关系（次序按当前版本的声明顺序；草图写了的就地换成草图的，新增的排后）
  const relations: RelationEntity[] = []
  const relDone = new Set<string>()
  const fromDesign = (id: string): boolean => {
    const d = design.relations.get(id)
    if (!d || relDone.has(id) || !has(d.from) || !has(d.to)) return false
    relations.push({ ...d, seq: relations.length })
    relDone.add(id)
    return true
  }
  for (const r of current.model.relations) {
    if (sketchRelations.has(r.id)) {
      fromDesign(r.id)
      continue
    }
    // 写在草图那一层、草图里却没有：删了
    if (scopeRelations.has(r.id)) continue
    const from = current.actors.has(r.from) ? r.from : translate(r.from)
    const to = current.actors.has(r.to) ? r.to : translate(r.to)
    if (!from || !to || from === to || !has(from) || !has(to)) {
      out.relations.push(r.id)
      continue
    }
    relations.push({ ...r, from, to, seq: relations.length })
    relDone.add(r.id)
  }
  for (const d of design.model.relations) if (sketchRelations.has(d.id)) fromDesign(d.id)

  // 规则 5：接口与参与者
  const interfaces: InterfaceEntity[] = []
  const ifSeen = new Set<string>()
  for (const x of current.model.interfaces) {
    ifSeen.add(x.id)
    if (scopeInterfaces.has(x.id)) {
      const d = design.interfaces.get(x.id)
      if (d) interfaces.push({ ...x, ...d })
      continue
    }
    const owner = x.owner ? translate(x.owner) : undefined
    if (x.owner && (!owner || !known.has(owner))) {
      out.interfaces.push(x.id)
      continue
    }
    interfaces.push({ ...x, ...(owner ? { owner } : {}) })
  }
  for (const d of design.model.interfaces) if (!ifSeen.has(d.id) && (!d.owner || known.has(d.owner))) interfaces.push(d)
  const actors = [...current.model.actors, ...design.model.actors.filter(a => !current.actors.has(a.id))]

  // 规则 6：分层
  const drawn = drawnParents(design, sketches)
  const strata: StratumEntity[] = []
  for (const s of design.model.strata ?? []) if (drawn.has(s.parent) && known.has(s.parent === design.rootId ? design.rootId : s.parent)) strata.push(s)
  const declared = new Set(strata.map(s => s.parent))
  for (const s of current.model.strata ?? []) {
    const parent = translate(s.parent)
    if (!parent || drawn.has(parent) || declared.has(parent) || !known.has(parent)) continue
    const members = s.members.map(translate).filter((x): x is string => !!x && known.has(x))
    if (members.length) strata.push({ ...s, parent, members })
  }

  // 规则 6′（X60）：草图画到的、声明了分层的父模块下，还没归层的子模块（草图新加、AI 没指定层的）放进最后一条「未归层」带——
  // 只在画布索引里（设计索引照旧报 ST-6「全有或全无」），图上看得见、能拖进某条带；它不是落点
  const kidsOf = new Map<string, string[]>()
  for (const m of modules) kidsOf.set(m.parentId, [...(kidsOf.get(m.parentId) ?? []), m.id])
  for (const parent of drawn) {
    if (parent === design.rootId) continue
    const list = strata.filter(x => x.parent === parent)
    if (!list.length) continue
    const placed = new Set(list.flatMap(x => x.members))
    const rest = (kidsOf.get(parent) ?? []).filter(id => !placed.has(id))
    if (!rest.length) continue
    const order = Math.max(0, ...list.map(x => x.order ?? 0)) + 1
    strata.push({ id: UNSTRATIFIED_STRATUM, name: '未归层', order, parent, members: rest, src: list[0].src })
  }

  const model: ArchModel = {
    ...current.model,
    modules,
    relations,
    interfaces,
    actors,
    scenarios: [],
    strata,
    sketches: design.model.sketches,
  }
  return { index: buildIndex(model), dropped: out }
}
