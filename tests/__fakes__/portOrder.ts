/**
 * 线 E 的本地假实现（第二十六轮 03 §2「拥有者合入前按签名写本地假实现」）：C4 portOrder（拥有者 B，`src/model/ports/order.ts`）。
 * 只按签名与规则写到够输入输出的单测用：组序 = 子层带序再按 members 次序，没分带的按 childrenOf；本体组最后；组内按元素种类再按名字。
 * B 合入后接缝提交删掉这个文件，测试改读 `@/model` 的 portOrder。
 */
import { ELEMENT_KINDS, elementSub, type ElementKind, type ModelIndex, type ModuleSurface } from '../../src/model'

export interface PortEntry {
  key: string
  name: string
  kind: ElementKind
  interfaceId?: string
  described: boolean
}
export interface PortGroup {
  child: string | null
  ports: PortEntry[]
}

export function portOrder(index: ModelIndex, moduleId: string, surface: ModuleSurface | null): PortGroup[] {
  const order: string[] = []
  for (const s of index.strata.get(moduleId) ?? []) for (const m of s.members) if (!order.includes(m)) order.push(m)
  for (const c of index.childrenOf.get(moduleId) ?? []) if (!order.includes(c)) order.push(c)
  const groups = new Map<string | null, PortEntry[]>()
  const els = [...(surface?.elements ?? [])].sort((a, b) => ELEMENT_KINDS.indexOf(a.kind) - ELEMENT_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name))
  for (const el of els) {
    const c = elementSub(index, null, moduleId, el)
    const list = groups.get(c) ?? groups.set(c, []).get(c)!
    list.push({
      key: el.interfaceId ?? `${moduleId}#el:${el.name}`,
      name: el.name,
      kind: el.kind,
      ...(el.interfaceId ? { interfaceId: el.interfaceId } : {}),
      described: true,
    })
  }
  const out: PortGroup[] = order.filter(c => groups.has(c)).map(c => ({ child: c, ports: groups.get(c)! }))
  if (groups.has(null)) out.push({ child: null, ports: groups.get(null)! })
  return out
}
