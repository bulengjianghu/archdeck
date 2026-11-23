/**
 * 描述与核对卡要发的跨线意图（ADR-0093；03 第 2 节 I6、I8）：都经这里调，直接用拥有者的接口（改名会报类型错误）。
 * - askDialogue（C，`desk.dialogue.ask`）：展开对话条并填入预填句（不发送）——「加检查」「让 AI 改描述」
 * - flashBand（B + C，`desk.workspace.flashBand`）：下钻到父模块并让这条带闪一下——「怎么分」的「在图上 ›」
 * - openSidePage + SideFilters.module（C）：跳到侧栏某页（场景页带上本模块筛选、待办页）
 */
import { useDesk } from '@/state/inject'
import type { DeskState } from '@/state/useDeskState'
import { openSidePage, useSideNav } from '../shared/navTab'
import { useSideFilters } from '../shared/sideFilters'

export function askDialogue(desk: DeskState, text: string, subject?: string) {
  desk.dialogue.ask(text, subject)
}

/** 下钻到父模块（层所在的那一层），让层模块的带闪一下 */
export function flashBand(desk: DeskState, parent: string, layerModule: string) {
  if (desk.levelId.value !== parent) desk.goTo(parent)
  desk.workspace.flashBand(layerModule)
}

/** 组件里用：侧栏跳页（侧栏关着就打开）；场景页带模块筛选 */
export function useSideJump() {
  const desk = useDesk()
  const nav = useSideNav()
  const filters = useSideFilters()
  return {
    scenes(module: string) {
      filters.module.value = module || null
      openSidePage(nav, desk, 'scenes')
    },
    todo: () => openSidePage(nav, desk, 'todo'),
  }
}
