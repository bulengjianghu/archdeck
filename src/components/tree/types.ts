/** 导航树各行组件共用的只读上下文：由 ModuleTree / StepTree 从协调者的派生数据算出，行组件只画 */
import type { Frame, ModelIndex } from '@/model'

export interface ModuleTreeContext {
  index: ModelIndex
  childrenOf: (id: string) => string[]
  expanded: ReadonlySet<string>
  levelId: string
  selectedId: string | null
  /** T5：参与本场景的模块（结构视角为空） */
  participants: ReadonlySet<string>
  /** T5：当前步骤两端及其祖先 */
  active: ReadonlySet<string>
  /** G14：选中文件的归属模块 */
  fileOwners: ReadonlySet<string>
  /** Z3：需复核的模块与已确认的模块 */
  stale: ReadonlySet<string>
  reviewed: ReadonlySet<string>
  /** J8：「按热度」排序时每个模块的次数（显示在行尾）；描述顺序时为 null */
  heatCount?: ((id: string) => number) | null
  /** LY-33（ADR-0092）：子树里的待办数（行尾 ⚠N，0 不显示） */
  todoCount?: (id: string) => number
}

/** 文件树（G13）：展开状态、选中与高亮、归属标记 */
export interface FileTreeContext {
  expanded: ReadonlySet<string>
  selected: string | null
  /** 选中模块的文件 */
  hits: ReadonlySet<string>
  hitDirs: ReadonlySet<string>
  unowned: ReadonlySet<string>
  conflicts: ReadonlySet<string>
  ignored: ReadonlySet<string>
  onlyUnowned: boolean
  /** G19–G21：文件行数、超长阈值、「只看超长」 */
  lines: Readonly<Record<string, number>>
  maxLines: number
  onlyLong: boolean
  /** LY-32（ADR-0092）：文件行右侧写所属模块（冲突写「a · b」）；目录写其下文件的最近共同模块（与上一级相同不重复） */
  ownerLabel: (file: string) => string
  dirLabel: (dir: string) => string
  /** LY-32、Q9：单击过的文件（选中它所属的模块后在文件页保持高亮）；只属于这块界面 */
  picked: string | null
}

/** T7：一帧在步骤树上的标记 */
export interface FrameMark {
  /** selected：选中的步骤；same：与它在本层合并为同一条可见消息的其他帧；progress：选中的不是步骤时进度所在的帧 */
  state: 'walked' | 'selected' | 'same' | 'progress' | 'ahead' | 'unchosen' | 'unreached'
  /** 本层可见消息序号（1 起）；本层不可见时为空 */
  seq?: number
  hidden: boolean
}

export interface StepTreeContext {
  index: ModelIndex
  collapsed: ReadonlySet<string>
  mark: (f: Frame, status: 'path' | 'unchosen' | 'unreached') => FrameMark
}
