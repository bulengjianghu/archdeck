/**
 * 侧栏的页（LY-4，ADR-0064；第二十七轮 ADR-0092 LY-31；第二十八轮 IA-36，ADR-0095）：模块、场景、设计、文件；设计里是模块、设计、改动（认可后叫任务单）、文件。待办页已删除。
 * 左边是导航——每一页都是「去哪里看」。页由项目视图持有（改动徽标、场景胶囊、描述都要能切页），只属于这块界面，不进视图状态与 URL。
 * 原模块页「按模块 / 按文件」两种树（LY-4b）作废：文件树是独立的「文件」页。
 */
import { inject, ref, type InjectionKey, type Ref } from 'vue'

export type SidePage = 'modules' | 'scenes' | 'principles' | 'design' | 'files' | 'changes'

export interface SideNav {
  page: Ref<SidePage>
}

export const SIDE_NAV: InjectionKey<SideNav> = Symbol('h5p-arch-desk:side-nav')

/** 没有项目视图提供时（单测直接挂侧栏）用自己的 */
export const useSideNav = (): SideNav => inject(SIDE_NAV, () => ({ page: ref<SidePage>('modules') }), true)

/** I8：从别处（描述「出现在 n 个场景 ›」等）跳到侧栏某页——侧栏关着就打开（人的单击，LY-3） */
export function openSidePage(
  nav: SideNav,
  desk: { workspace: { state: { value: { sidebar: { open: boolean } } }; dispatch: (a: { type: 'setSidebar'; open: boolean }) => void } },
  page: SidePage,
): void {
  nav.page.value = page
  if (!desk.workspace.state.value.sidebar.open) desk.workspace.dispatch({ type: 'setSidebar', open: true })
}

/** 跨路由（换了设计、回到全部设计）时新的项目视图要先打开的页：只取一次 */
let pendingPage: SidePage | null = null
export function requestSidePage(page: SidePage): void {
  pendingPage = page
}
export function takeSidePage(): SidePage | null {
  const p = pendingPage
  pendingPage = null
  return p
}
