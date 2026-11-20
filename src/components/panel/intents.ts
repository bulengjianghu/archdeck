/**
 * 描述与核对卡要发的跨线意图（ADR-0093；03 第 2 节 I6、I8）：都只经这里调，拥有者的接口合入后只改这一处。
 * - askDialogue（C）：展开对话条并填入预填句（不发送）——「加检查」「让 AI 改描述」
 * - flashBand（B + C）：下钻到父模块并让这条带闪一下——「怎么分」的「在图上 ›」
 * - openSidePage + SideFilters.module（C）：跳到侧栏某页（场景页带上本模块筛选、待办页）
 * 拥有者的接口没有时按现状回落（对话：打开对话并写进草稿；带：只下钻；侧栏：切页，不带筛选）。
 */
import { useDesk } from '@/state/inject'
import type { DeskState } from '@/state/useDeskState'
import { useSideNav } from '../shared/navTab'
import { useSideFilters } from '../shared/sideFilters'

type Desk = DeskState
/** C、B 的意图（合入前是可选的；签名照 03 I8） */
type Later = Partial<{
  askDialogue: (text: string, subject?: string) => void
  flashBand: (layerId: string) => void
}>

export function askDialogue(desk: Desk, text: string, subject?: string) {
  const later = desk as unknown as Later
  if (later.askDialogue) return later.askDialogue(text, subject)
  // 线 C（ADR-0092）：desk.dialogue.ask(text, module?)
  const dlg = desk.dialogue as unknown as { ask?: (text: string, module?: string) => void }
  if (dlg.ask) return dlg.ask(text, subject)
  desk.dialogue.open(subject)
  desk.dialogue.dispatch({ type: 'setDraft', text })
}

/** 下钻到父模块（层所在的那一层），让层模块的带闪一下 */
export function flashBand(desk: Desk, parent: string, layerModule: string) {
  if (desk.levelId.value !== parent) desk.goTo(parent)
  const later = desk as unknown as Later
  const ws = desk.workspace as unknown as Later
  ;(later.flashBand ?? ws.flashBand)?.(layerModule)
}

/** 组件里用：侧栏跳页（侧栏关着就打开）；场景页可带模块筛选 */
export function useSideJump() {
  const desk = useDesk()
  const nav = useSideNav()
  const filters = useSideFilters() as ReturnType<typeof useSideFilters> & { module?: { value: string | null } }
  const open = (page: string) => {
    if (!desk.workspace.state.value.sidebar.open) desk.workspace.dispatch({ type: 'setSidebar', open: true })
    ;(nav.page as { value: string }).value = page
  }
  return {
    scenes(module: string) {
      if (filters.module) filters.module.value = module
      open('scenes')
    },
    todo: () => open('todo'),
  }
}
