/**
 * 面板请求画布的编辑对话框（present.sketch）：面板与画布是两个组件，对话框与级联确认都在画布的编辑工具里（EditTools），
 * 面板只放一个请求，编辑工具接到后打开并清掉。
 *   merge / split / remove：合并、拆分的名称 + ID，删除的级联确认；
 *   connect（Q1，ADR-0089）：「加关系」——从 ids[0] 出发，给了 to 直接弹新建关系，没给先选目标；
 *   create：「＋ 模块」（根层为「＋ 层」）；create-band：非根层的「＋ 层」（声明一条带，addStratum）；reference：「引用外部模块」（草图页头的工具）。
 */
import { shallowRef } from 'vue'

export interface SketchRequest {
  kind: 'merge' | 'split' | 'remove' | 'connect' | 'create' | 'create-band' | 'reference'
  ids: string[]
  to?: string
}

export const sketchRequest = shallowRef<SketchRequest | null>(null)

export const requestSketch = (r: SketchRequest): void => {
  sketchRequest.value = r
}
