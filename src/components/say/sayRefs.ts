/**
 * 说与猜的呈现用名字（只读派生，不改状态）：改动项键 → 「改动 ②」与一句话、模块 ID → 名字、结论 ID → 显示写法（0019-1 显示 0019·1，EV-22）。
 */
import type { DeskState } from '@/state/useDeskState'

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'
export const circled = (n: number) => CIRCLED[n - 1] ?? `#${n}`
/** 结论编号的显示写法：ADR 来的 0019-1 写 0019·1（输入两种都认） */
export const conclusionLabel = (id: string) => id.replace(/^(\d{4})-(\d+)$/, '$1·$2')

export function sayRefs(desk: DeskState) {
  const items = () => desk.edit.changes.items.value
  const change = (key: string) => items().find(it => it.key === key)
  const moduleName = (id: string) => desk.edit.nameOf?.(id) ?? desk.index.value?.modules.get(id)?.name ?? id
  /** 不在本设计改动清单里的项键（`<op>:<种类>:<ID>`）：去掉前缀写实体名，不露原键 */
  const bareKey = (key: string) => {
    const m = /^[a-z]+:[a-z]+:(.+)$/.exec(key)
    return m ? `改动「${moduleName(m[1])}」` : key
  }
  return {
    change,
    /** 「改动 ②」；不在本设计的改动清单里时写「改动「实体名」」 */
    changeTag: (key: string) => {
      const it = change(key)
      return it ? `改动 ${circled(it.n)}` : bareKey(key)
    },
    changeText: (key: string) => {
      const it = change(key)
      return it ? `${circled(it.n)} ${it.summary}` : bareKey(key)
    },
    moduleName,
    /** 一项回应的指向：改动项键 / 模块 / 结论 / 原则或目标 */
    refText(ref: string) {
      const it = change(ref)
      if (it) return `改动 ${circled(it.n)}`
      if (desk.index.value?.modules.has(ref)) return moduleName(ref)
      if (/^[a-z]+:[a-z]+:/.test(ref)) return bareKey(ref)
      return conclusionLabel(ref)
    },
  }
}
