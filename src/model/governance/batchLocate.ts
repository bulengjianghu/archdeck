/**
 * 批量定位（LB-1–LB-5，契约 X9 §9.1，ADR-0094 C1）：一组路径（智能体打算改的文件）→ 涉及哪些模块、是否跨层、是否动对外接口、是否改分层。
 * 给 GIX 开始门的「架构落点」与难撤回（G2）用；单个文件的定位（Q1，locateFile）与影响面（K15）照旧。
 * 纯函数：文件清单、归属、入口怎么来在接入层；还不存在的文件按描述的归属规则（codeRefs）预测归属。
 */
import { moduleName } from '../names'
import { assignFiles, type SourceOwnership } from '../source'
import type { ModelIndex } from '../types'
import type { GateModule } from './branchGate'
import type { HardKind } from './branchDiff'
import type { EntryOf } from './rules'
import type { FileStatus } from './query'

/** 一条路径的落点 */
export interface PathLocation {
  path: string
  /** new = 源码清单里还没有（按归属规则预测） */
  status: FileStatus | 'new'
  owners: GateModule[]
}

/** 涉及的一个模块 */
export interface PathModule {
  module: GateModule
  /** 落到它的路径 */
  paths: string[]
  /** 它（或祖先）所在的层：每个声明了分层的祖先各一条，从外到内 */
  layers: { parent: GateModule; layer: { id: string; name: string } }[]
  /** 路径里有它的入口文件（G10） */
  entry: boolean
  /** 现在没有任何源码文件归它（路径落进去就是头一回有代码） */
  empty: boolean
}

export interface BatchLocation {
  paths: PathLocation[]
  modules: PathModule[]
  /** 没有归属的路径（含忽略的） */
  unowned: string[]
  /** LB-2：涉及的模块在同一个父模块下落在不止一层 */
  crossesLayer: boolean
  /** LB-2：跨了层的父模块与各层的涉及模块 */
  layers: { parent: GateModule; layers: { id: string; name: string; modules: GateModule[] }[] }[]
  /** LB-3：动了入口文件的模块拥有的接口 */
  touchesInterface: boolean
  interfaces: { id: string; name: string; owner: GateModule }[]
  /** LB-4：同一份描述下改文件改不了分层（改分层经草图，X9 §9.2）——恒为 false，留着字段对齐 X4 structuralHard */
  restratify: false
  /** 难撤回（同 X4 §4.1 的 kind）：跨层、动对外入口、头一回有代码的模块 */
  structuralHard: { kind: HardKind; text: string; anchor: string }[]
  summary: string
}

export interface BatchLocateInput {
  index: ModelIndex
  own: Pick<SourceOwnership, 'owners' | 'ignored'>
  files: ReadonlySet<string>
  entryOf: EntryOf
  /** 源码根相对路径（接入层已归一） */
  paths: readonly string[]
}

export function locatePaths(input: BatchLocateInput): BatchLocation {
  const { index, own, files, entryOf } = input
  const mod = (id: string): GateModule => ({ id, name: moduleName(index, id) })
  const paths = [...new Set(input.paths.filter(Boolean))]
  // LB-1：还没有的文件按归属规则预测（codeRefs、忽略清单与现有文件同一套）
  const fresh = paths.filter(p => !files.has(p))
  const guess = fresh.length ? assignFiles(index, fresh, index.model.sourceIgnore) : null
  const located: PathLocation[] = paths.map(p => {
    const isNew = !files.has(p)
    const owners = (isNew ? guess?.owners.get(p) : own.owners.get(p)) ?? []
    const ignored = isNew ? !!guess?.ignored.has(p) : own.ignored.has(p)
    const status: PathLocation['status'] = isNew ? (owners.length ? 'new' : ignored ? 'ignored' : 'new') : owners.length > 1 ? 'conflict' : owners.length ? 'owned' : ignored ? 'ignored' : 'unowned'
    return { path: p, status, owners: owners.map(mod) }
  })
  const unowned = located.filter(l => !l.owners.length).map(l => l.path)

  const byModule = new Map<string, string[]>()
  for (const l of located) for (const o of l.owners) byModule.set(o.id, [...(byModule.get(o.id) ?? []), l.path])
  // 有代码 = 它或子树里有文件归属
  const hasFiles = new Set([...own.owners.values()].flat().flatMap(o => index.pathOf.get(o) ?? [o]))
  const layersOf = (id: string) =>
    (index.pathOf.get(id) ?? [id]).flatMap(n => {
      const s = index.stratumOf.get(n)
      return s ? [{ parent: mod(s.parent), layer: { id: s.id, name: s.name || s.id } }] : []
    })
  const modules: PathModule[] = [...byModule]
    .map(([id, ps]) => ({ module: mod(id), paths: ps.sort(), layers: layersOf(id), entry: ps.includes(entryOf(id) ?? '\0'), empty: !hasFiles.has(id) }))
    .sort((a, b) => b.paths.length - a.paths.length || (a.module.id < b.module.id ? -1 : 1))

  // LB-2：同一父模块下落在不止一层
  type LayerGroup = { id: string; name: string; modules: GateModule[] }
  const groups = new Map<string, { parent: GateModule; layers: Map<string, LayerGroup> }>()
  for (const m of modules)
    for (const l of m.layers) {
      const g = groups.get(l.parent.id) ?? { parent: l.parent, layers: new Map<string, LayerGroup>() }
      const x: LayerGroup = g.layers.get(l.layer.id) ?? { ...l.layer, modules: [] }
      if (!x.modules.some(y => y.id === m.module.id)) x.modules.push(m.module)
      g.layers.set(l.layer.id, x)
      groups.set(l.parent.id, g)
    }
  const layers = [...groups.values()].filter(g => g.layers.size > 1).map(g => ({ parent: g.parent, layers: [...g.layers.values()] }))

  // LB-3：动了入口的模块拥有的接口（同 GD-4）
  const interfaces: BatchLocation['interfaces'] = []
  for (const m of modules.filter(x => x.entry))
    for (const x of index.interfaces.values()) if (x.owner === m.module.id) interfaces.push({ id: x.id, name: x.name, owner: m.module })
  interfaces.sort((a, b) => (a.id < b.id ? -1 : 1))

  const structuralHard: BatchLocation['structuralHard'] = []
  for (const g of layers)
    structuralHard.push({
      kind: 'cross-layer',
      text: `改动跨了「${g.parent.name}」下的 ${g.layers.length} 层：${g.layers.map(l => l.name).join('、')}`,
      anchor: `m:${g.layers[0].modules[0].id}`,
    })
  for (const m of modules.filter(x => x.entry)) structuralHard.push({ kind: 'interface', text: `改了「${m.module.name}」的对外入口`, anchor: `m:${m.module.id}` })
  for (const m of modules.filter(x => x.empty)) structuralHard.push({ kind: 'new-module', text: `「${m.module.name}」头一回有了代码`, anchor: `m:${m.module.id}` })

  const summary = [
    modules.length ? `涉及 ${modules.length} 个模块` : '没有落到有归属的模块',
    layers.length ? `跨层（${layers.map(g => g.layers.map(l => l.name).join(' / ')).join('；')}）` : '不跨层',
    interfaces.length || modules.some(m => m.entry) ? '动了对外入口' : '没动对外入口',
    ...(unowned.length ? [`${unowned.length} 条路径没有归属`] : []),
  ].join('；')

  return {
    paths: located,
    modules,
    unowned,
    crossesLayer: layers.length > 0,
    layers,
    touchesInterface: modules.some(m => m.entry),
    interfaces,
    restratify: false,
    structuralHard,
    summary,
  }
}
