/** 测试用：竖栏 + 侧栏，共用项目视图持有的页（SIDE_NAV）与筛选（SIDE_FILTERS），同 DeskView */
import { defineComponent, h, provide, ref } from 'vue'
import SideBar from '../../src/components/tree/SideBar.vue'
import SideRail from '../../src/components/tree/SideRail.vue'
import { SIDE_NAV, type SidePage } from '../../src/components/shared/navTab'
import { SIDE_FILTERS, createSideFilters } from '../../src/components/shared/sideFilters'

export const SideHost = defineComponent({
  name: 'SideHost',
  setup() {
    provide(SIDE_NAV, { page: ref<SidePage>('modules') })
    provide(SIDE_FILTERS, createSideFilters())
    return () => [h(SideRail), h(SideBar)]
  },
})

const RAIL: Record<string, string> = { 模块: 'modules', 场景: 'scenes', 文件: 'files', 待办: 'todo', 改动: 'changes' }

/** 切到侧栏某一页（竖栏图标；LY-31，ADR-0092：文件是独立的一页） */
export function sideTab(wrapper: { find: (s: string) => { trigger: (e: string) => Promise<void>; exists: () => boolean } }, name: string) {
  return { trigger: (e: string) => wrapper.find(`[data-rail=${RAIL[name]}]`).trigger(e) }
}
