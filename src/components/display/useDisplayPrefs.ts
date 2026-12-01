/**
 * 图例的本机记忆（L48，ADR-0056；ADR-0058 起各节不再折叠，只记整卡的收放）：图例的收放按项目记在 localStorage，没记过（第一次进入这个项目）为收起（第二十六轮「密度」：原型里没有常开的图例，展开的卡会盖住画布右上角与「+N 条未画」）。
 * 结构视角的显示偏好（ADR-0031、ADR-0032）：只引类型的束是否画出（typeOnly，L15、B1，缺省收起）、只看交互使用（invokesOnly，B1）、
 * 只看交互未覆盖（uncoveredOnly，B4）、不稳定度色条（stability，L17 修订，ADR-0086：取代撤掉的「总是展开表面」）、
 * 只看值依赖（valuesOnly，K16、U17，缺省否）——开关缺省都关；影响面方向第十一轮起是视图状态的一次性查询 impactQuery（K15b，ADR-0037），不在这里，本地记着的旧 impactMode 忽略；按项目记在本地、各组件共享同一份（画布读、面板写），不进视图状态与 URL。
 * 只属于这块界面，不进视图状态与 URL。
 */
import { ref, shallowRef, type Ref } from 'vue'

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : (JSON.parse(v) as T)
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 存不了就算了 */
  }
}

export interface StructurePrefsValue {
  /** L15：只引类型的依赖边画出（缺省 false：收起，画布角计数） */
  typeOnly: boolean
  /** K16、U17：只看值依赖（去掉只引类型重算指标与逆稳定；影响面查询另有「含只引类型」，K15b） */
  valuesOnly: boolean
  /** B1：只画交互使用档的束（值使用也收起；基线外违规、环上的、逆稳定的照画） */
  invokesOnly: boolean
  /** B4：只画交互覆盖数为 0 的束（K17，查缺口） */
  uncoveredOnly: boolean
  /** L17 修订（ADR-0086，27 1.15）：对照 / 事实态节点左缘画不稳定度三档色条（缺省关） */
  stability: boolean
  /** V21（ADR-0087，裁决 29）：对照态「弱承载」细分——对得上的线上另写「模块级 N」（缺省关） */
  weakModule: boolean
  /** V21、Q5：「弱承载」细分里「外部」单列一行——对得上的线上另写「外部 N」（缺省关） */
  weakExternal: boolean
}

export const DEFAULT_STRUCTURE_PREFS: StructurePrefsValue = {
  typeOnly: false,
  valuesOnly: false,
  invokesOnly: false,
  uncoveredOnly: false,
  stability: false,
  weakModule: false,
  weakExternal: false,
}

export interface StructurePrefs {
  prefs: Readonly<Ref<StructurePrefsValue>>
  setTypeOnly(v: boolean): void
  setValuesOnly(v: boolean): void
  setInvokesOnly(v: boolean): void
  setUncoveredOnly(v: boolean): void
  setStability(v: boolean): void
  setWeakModule(v: boolean): void
  setWeakExternal(v: boolean): void
}

const FLAGS = ['typeOnly', 'valuesOnly', 'invokesOnly', 'uncoveredOnly', 'stability', 'weakModule', 'weakExternal'] as const

const structureStores = new Map<string, StructurePrefs>()

/** 结构视角的显示偏好：同一项目共用一份（模块级），改动即记到 localStorage（键 h5p-arch-desk:structure-prefs:<项目>） */
export function useStructurePrefs(project = ''): StructurePrefs {
  const hit = structureStores.get(project)
  if (hit) return hit
  const key = `h5p-arch-desk:structure-prefs:${project}`
  const raw = read<Partial<StructurePrefsValue>>(key, {})
  const prefs = shallowRef<StructurePrefsValue>({
    ...DEFAULT_STRUCTURE_PREFS,
    ...Object.fromEntries(FLAGS.flatMap(k => (typeof raw[k] === 'boolean' ? [[k, raw[k]]] : []))),
  })
  const set = (patch: Partial<StructurePrefsValue>) => {
    prefs.value = { ...prefs.value, ...patch }
    write(key, prefs.value)
  }
  const store: StructurePrefs = {
    prefs,
    setTypeOnly: v => set({ typeOnly: v }),
    setValuesOnly: v => set({ valuesOnly: v }),
    setInvokesOnly: v => set({ invokesOnly: v }),
    setUncoveredOnly: v => set({ uncoveredOnly: v }),
    setStability: v => set({ stability: v }),
    setWeakModule: v => set({ weakModule: v }),
    setWeakExternal: v => set({ weakExternal: v }),
  }
  structureStores.set(project, store)
  return store
}

/** 单测用：清掉模块级的偏好缓存 */
export function resetStructurePrefs() {
  structureStores.clear()
}

/** IA-11：图例「分析叠加」组的收放——按项目记在本机，缺省收起 */
export const analysisOpenKey = (project = '') => `h5p-arch-desk:legend-analysis-open:${project}`
export const readFlag = (key: string, fallback: boolean): boolean => read(key, fallback) === true
export const writeFlag = (key: string, v: boolean) => write(key, v)

/** L48：图例收放的键——按项目，不分视角 */
export const legendOpenKey = (project = '') => `h5p-arch-desk:legend-open:${project}`

export function useDisplayPrefs(project?: string) {
  // L48（第二十六轮修订）：第一次进入项目（没有记过）收起，人展开后记住
  const open = ref(read(legendOpenKey(project), false))

  function toggleOpen() {
    open.value = !open.value
    write(legendOpenKey(project), open.value)
  }
  // ADR-0031：结构视角的显示偏好（与画布共享同一份）
  const structure = useStructurePrefs(project)
  return { open, toggleOpen, ...structure }
}
