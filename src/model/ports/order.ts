/**
 * K25（ADR-0082，取代 L20b 的分组规则）：端口次序——给定一个模块，算出它的端口次序，只由描述决定（裁决 38）。
 * 组序 = 子层带序（父模块分层声明的 order，再按层的 members 次序），没分带的子模块按 childrenOf 声明顺序排在后面；本体组最后；
 * 组内沿用表面元素的次序（surface.ts elementOrder：声明未导出的在后，再按 ELEMENT_KINDS、名字）。不看宽度、折叠、几何。
 * 输入输出（2-2）与承载链元素名（1-6）只读它。关于被描述系统的知识，页面、命令行共用。
 */
import type { SourceOwnership } from '../source'
import type { ModelIndex } from '../types'
import { moduleName } from '../names'
import { elementSub } from '../governance/carrier'
import { within } from '../governance/facts'
import { elementOrder } from '../governance/surface'
import type { ElementKind, ModuleSurface } from '../governance/types'

export interface PortEntry {
  /** 选中键 p: 的 id：接口 ID；没有接口的导出元素为 `<表面模块>#<名字>`（议）；表面未描述的伪端口为 `<模块>#from:<来源模块或参与者 ID>` */
  key: string
  /** 端口名（元素名 / 接口短名）；伪端口写来源模块名 */
  name: string
  kind: ElementKind
  interfaceId?: string
  /** 表面描述到了（false = 表面未描述，按来源列的伪端口） */
  described: boolean
}

export interface PortGroup {
  /** 子模块 ID；null = 本体 */
  child: string | null
  ports: PortEntry[]
}

/**
 * K25：只由描述决定的端口次序。surface 为 surfaceOf(moduleId) 的结果（元素集合来自它；次序只由描述决定）；
 * own 为文件归属（L20b：没有匹配接口的元素按声明文件的归属判子模块；不给时这类元素归本体）。
 * 表面未描述（surface 为 null 或没有元素）：按调用来源列伪端口，来源次序 = 描述里交互的顺序（seq），全部归本体组，described: false。
 */
export function portOrder(index: ModelIndex, moduleId: string, surface: ModuleSurface | null, own?: Pick<SourceOwnership, 'owners'> | null): PortGroup[] {
  if (!index.modules.has(moduleId)) return []
  if (!surface?.elements.length) {
    const body = sourcePorts(index, moduleId)
    return body.length ? [{ child: null, ports: body }] : []
  }
  const groups = new Map<string | null, PortEntry[]>()
  for (const el of [...surface.elements].sort(elementOrder)) {
    const child = elementSub(index, own, moduleId, el)
    const list = groups.get(child) ?? groups.set(child, []).get(child)!
    list.push({
      key: el.interfaceId ?? `${surface.module}#${el.name}`,
      name: el.name,
      kind: el.kind,
      ...(el.interfaceId ? { interfaceId: el.interfaceId } : {}),
      described: true,
    })
  }
  const rank = childRank(index, moduleId)
  return [...groups]
    .map(([child, ports]) => ({ child, ports }))
    .sort((a, b) => (a.child === null ? Infinity : (rank.get(a.child) ?? rank.size)) - (b.child === null ? Infinity : (rank.get(b.child) ?? rank.size)))
}

/** K25：子模块的组序——分层声明的带序（order，再按 members），没进任何层的按 childrenOf 声明顺序排在后面 */
export function childRank(index: ModelIndex, moduleId: string): Map<string, number> {
  const strata = index.strata.get(moduleId) ?? [] // 已按 order 排序（ST）
  const seq = [...strata.flatMap(s => s.members), ...(index.childrenOf.get(moduleId) ?? [])]
  const rank = new Map<string, number>()
  for (const c of seq) if (!rank.has(c)) rank.set(c, rank.size)
  return rank
}

/** K25：表面未描述——按调用来源列伪端口：子树外进到模块子树内的交互的发起方，按交互的描述顺序（seq）首次出现 */
function sourcePorts(index: ModelIndex, moduleId: string): PortEntry[] {
  const out: PortEntry[] = []
  const seen = new Set<string>()
  for (const r of [...index.relations.values()].sort((a, b) => a.seq - b.seq)) {
    if (!within(index, r.to, moduleId) || within(index, r.from, moduleId) || seen.has(r.from)) continue
    seen.add(r.from)
    const name = moduleName(index, r.from)
    out.push({ key: `${moduleId}#from:${r.from}`, name, kind: 'operation', described: false })
  }
  return out
}
