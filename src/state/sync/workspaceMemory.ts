/**
 * 工作区的本机记忆（LY-3、LY-10b、LY-12a，ADR-0064；ADR-0067 删去「人改过的排布」，LY-11b 作废）：同步适配器——启动时把本机记下的
 * 各情境分隔比例、视图区开合与宽度、侧栏开合与宽度读进工作区状态（restore），之后状态里这几样一变就写回。工作区状态本身不知道存储。
 * 没有记忆时侧栏按窗口宽度推出缺省（LY-3：≥ 1440 展开）。读回的值形状不对就丢弃、按缺省；旧版记下的排布（memory）只取其中的分隔比例。
 * 第二十七轮（ADR-0092，LY-40）：存储加版本号 v: 2 与对话条高度（dialogue.height，LY-36）；读到旧形状（没有 v 或 v < 2）时丢掉草图情境的
 * 分隔比例（草图排布从「对话一组 + 其余一组」变成一组，旧比例作废），其余保留。对话条展开与否不记（每次打开收着，Q7）。
 */
import { watch, type ShallowRef } from 'vue'
import {
  DEFAULT_SIDEBAR_WIDTH,
  LAYOUT_CONTEXTS,
  defaultSidebarOpen,
  type LayoutContext,
  type SidebarState,
  type WorkspaceAction,
  type WorkspaceState,
} from '../transition'

/** 本机存储（浏览器里是 localStorage 的包装；读写失败当作没有） */
export interface WorkspaceMemory {
  get(key: string): string | null
  set(key: string, value: string): void
  /** 窗口宽度（LY-3 的缺省） */
  windowWidth(): number
}

export const WORKSPACE_KEY = 'h5p-arch-desk:workspace'
/** LY-40：存储形状的版本（第二十七轮起 2） */
export const WORKSPACE_VERSION = 2

interface Stored {
  v?: number
  splits?: Partial<Record<LayoutContext, number>>
  /** 旧版（ADR-0064）记下的各情境排布：只读回其中的分隔比例 */
  memory?: Partial<Record<LayoutContext, { split?: unknown }>>
  collapsed?: boolean
  width?: number
  sidebar?: SidebarState
  dialogue?: { height?: number }
}

/** 读回本机记下的工作区（纯：只依赖传入的存储）；形状不对的项按缺省 */
export function readWorkspaceMemory(store: WorkspaceMemory): Extract<WorkspaceAction, { type: 'restore' }> {
  let raw: Stored = {}
  try {
    const text = store.get(WORKSPACE_KEY)
    const parsed: unknown = text ? JSON.parse(text) : {}
    if (parsed && typeof parsed === 'object') raw = parsed as Stored
  } catch {
    raw = {}
  }
  const splits: Partial<Record<LayoutContext, number>> = {}
  const old = typeof raw.v !== 'number' || raw.v < WORKSPACE_VERSION
  for (const c of LAYOUT_CONTEXTS) {
    if (old && c === 'sketch') continue
    const v = raw.splits?.[c] ?? raw.memory?.[c]?.split
    if (typeof v === 'number' && Number.isFinite(v)) splits[c] = v
  }
  const sb = raw.sidebar
  const sidebar: SidebarState =
    sb && typeof sb.open === 'boolean' && typeof sb.width === 'number' && Number.isFinite(sb.width)
      ? { open: sb.open, width: sb.width }
      : { open: defaultSidebarOpen(store.windowWidth()), width: DEFAULT_SIDEBAR_WIDTH }
  return {
    type: 'restore',
    splits,
    sidebar,
    ...(typeof raw.collapsed === 'boolean' ? { collapsed: raw.collapsed } : {}),
    ...(typeof raw.width === 'number' && Number.isFinite(raw.width) ? { width: raw.width } : {}),
    ...(typeof raw.dialogue?.height === 'number' && Number.isFinite(raw.dialogue.height) ? { dialogueHeight: raw.dialogue.height } : {}),
  }
}

export function storedOf(s: WorkspaceState): Stored {
  return { v: WORKSPACE_VERSION, splits: s.splits, collapsed: s.collapsed, width: s.width, sidebar: s.sidebar, dialogue: { height: s.dialogue.height } }
}

/** 启动时读回一次，之后分隔比例、开合与宽度变化即写回（标签的开关与激活不记） */
export function attachWorkspaceMemory(store: WorkspaceMemory, state: ShallowRef<WorkspaceState>, dispatch: (a: WorkspaceAction) => void) {
  dispatch(readWorkspaceMemory(store))
  watch(
    () => JSON.stringify(storedOf(state.value)),
    text => {
      try {
        store.set(WORKSPACE_KEY, text)
      } catch {
        /* 存不了就算了 */
      }
    },
  )
}

/** 浏览器的本机存储（读写失败当作没有） */
export function browserMemory(): WorkspaceMemory {
  return {
    get: key => {
      try {
        return localStorage.getItem(key)
      } catch {
        return null
      }
    },
    set: (key, value) => {
      try {
        localStorage.setItem(key, value)
      } catch {
        /* 存不了就算了 */
      }
    },
    windowWidth: () => (typeof window === 'undefined' ? 0 : window.innerWidth),
  }
}
