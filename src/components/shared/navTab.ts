/**
 * 侧栏的页（LY-4，ADR-0064；第二十七轮 ADR-0092 LY-31）：模块、场景、文件、待办；草图编辑时末尾多「改动」（含认可后的任务单）。
 * 左边是导航——每一页都是「去哪里看」。页由项目视图持有（画布的待办胶囊、改动徽标、场景胶囊、核对卡都要能切页），只属于这块界面，不进视图状态与 URL。
 * 原模块页「按模块 / 按文件」两种树（LY-4b）作废：文件树是独立的「文件」页。
 */
import { inject, ref, type InjectionKey, type Ref } from 'vue'

export type SidePage = 'modules' | 'scenes' | 'files' | 'todo' | 'changes'

export interface SideNav {
  page: Ref<SidePage>
}

export const SIDE_NAV: InjectionKey<SideNav> = Symbol('h5p-arch-desk:side-nav')

/** 没有项目视图提供时（单测直接挂侧栏）用自己的 */
export const useSideNav = (): SideNav => inject(SIDE_NAV, () => ({ page: ref<SidePage>('modules') }), true)

/** I8：从别处（核对卡「全项目待办在侧栏 ›」、描述「出现在 n 个场景 ›」、画布胶囊）跳到侧栏某页——侧栏关着就打开（人的单击，LY-3） */
export function openSidePage(
  nav: SideNav,
  desk: { workspace: { state: { value: { sidebar: { open: boolean } } }; dispatch: (a: { type: 'setSidebar'; open: boolean }) => void } },
  page: SidePage,
): void {
  nav.page.value = page
  if (!desk.workspace.state.value.sidebar.open) desk.workspace.dispatch({ type: 'setSidebar', open: true })
}
