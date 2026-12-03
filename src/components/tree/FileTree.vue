<script setup lang="ts">
/**
 * 文件树（SR-1、SR-2、G13）：被描述项目的源码目录树——第二十七轮起是侧栏独立的「文件」页（LY-32，ADR-0092）。
 * - 每个文件行右侧写它属于哪个模块（冲突写「a · b」），目录行写其下文件的最近共同模块（与上一级相同不重复）；
 * - 单击文件 = 选中它所属的模块（主语是模块，文件页保持这个文件高亮；归属冲突时选第一个、行上标「冲突」），
 *   双击或行尾「打开」= 选中文件（文件面板与源码，G16）——主会话裁定 Q9；未归属的文件单击即选中文件（没有模块可选）。
 * - 状态 → 树：选中模块（含层）时其文件高亮、所在目录标点，展开的目录恰为含高亮文件的目录（其余收起），并滚到第一个文件；
 *   选中文件、步骤、边等其他对象时树的展开与滚动不动，只更新高亮；
 *   文件标出未归属、归属冲突、已忽略。
 * - 树 → 意图：见上；单击目录展开 / 折叠。页面只读，不提供忽略操作（ADR-0007）。
 * 展开状态、单击过的文件只属于这块界面；「只看未归属 / 只看超长」在侧栏页名一行的「筛选 ▾」里（sideFilters）。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'
import FileTreeNode from './FileTreeNode.vue'
import SourceGroups from '../principle/SourceGroups.vue'
import type { FileTreeContext } from './types'
import { useSideFilters } from '../shared/sideFilters'

const desk = useDesk()
const root = ref<HTMLElement>()
const { fileOnlyUnowned: onlyUnowned, fileOnlyLong: onlyLong } = useSideFilters()
const expanded = ref(new Set<string>())
/** Q9：单击过的文件——它所属的模块被选中后，文件页保持它高亮；选中换到别的模块（它不在那个模块的文件里）即清 */
const picked = ref<string | null>(null)

const own = computed(() => desk.files.ownership.value)
const tree = computed(() => desk.files.tree.value)
const local = computed(() => (desk.files.payload.value?.status === 'local' ? desk.files.payload.value : null))
/** 子树的文件（模块的全部文件，面板「源代码」同口径） */
const subtree = computed(() => desk.files.moduleFiles.value)
/**
 * LY-32（验收：选 DeskState 后它的 6 个文件高亮）：文件页高亮模块**自己认领**的文件；模块自己不认领文件（层、只有子模块的父模块）时退回子树
 */
const hits = computed(() => {
  const m = selectedModule.value
  if (!m) return subtree.value
  const own = new Set([...subtree.value].filter(f => (desk.files.ownership.value?.owners.get(f) ?? []).includes(m)))
  return own.size ? own : subtree.value
})
const selectedModule = computed(() => (desk.selection.value?.kind === 'module' ? desk.selection.value.id : null))

const dirsOf = (file: string) => {
  const parts = file.split('/').slice(0, -1)
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}
/** 含高亮文件的目录 */
const hitDirs = computed(() => new Set([...hits.value].flatMap(dirsOf)))

async function scrollTo(file: string | undefined) {
  await nextTick()
  const row = [...(root.value?.querySelectorAll<HTMLElement>('[data-path]') ?? [])].find(el => el.dataset.path === file)
  row?.scrollIntoView?.({ block: 'nearest' })
}
/**
 * 选中模块（含层）时：展开的目录恰为含高亮文件的目录，其余收起；选中其他对象时树不动。
 * 审核 S7：选中是在文件页单击文件引起的（Q9）时，保留人当前的展开（只补上这个模块的目录），滚到刚点的那个文件
 */
let fromPick: string | null = null
watch(
  () => [selectedModule.value, tree.value] as const,
  ([m]) => {
    if (!m) return
    if (fromPick) {
      expanded.value = new Set([...expanded.value, ...dirsOf(fromPick)])
      void scrollTo(fromPick)
      fromPick = null
      return
    }
    expanded.value = new Set(hitDirs.value)
    void scrollTo([...hits.value].sort()[0])
  },
  { immediate: true },
)
watch(selectedModule, () => {
  if (picked.value && !hits.value.has(picked.value)) picked.value = null
})

const idxName = (id: string) => (desk.index.value ? moduleName(desk.index.value, id) : id)
const ownersOf = (f: string) => own.value?.owners.get(f) ?? []
/** 两个模块的最近共同祖先（不含系统根） */
function common(a: string | null, b: string): string | null {
  const idx = desk.index.value
  if (!idx) return null
  if (a === null) return b
  const pa = idx.pathOf.get(a) ?? []
  const pb = idx.pathOf.get(b) ?? []
  let k = 0
  while (k < pa.length && k < pb.length && pa[k] === pb[k]) k++
  const at = pa[k - 1]
  return at && at !== idx.rootId ? at : ''
}
/** 目录 → 其下有归属文件的最近共同模块（'' = 跨顶层或只到系统根，不写） */
const dirOwner = computed(() => {
  const out = new Map<string, string>()
  const acc = new Map<string, string | null>()
  for (const [f, owners] of own.value?.owners ?? []) {
    if (!owners.length) continue
    for (const d of dirsOf(f)) {
      const cur = acc.has(d) ? acc.get(d)! : null
      if (cur === '') continue
      acc.set(d, common(cur, owners[0]))
    }
  }
  for (const [d, m] of acc) if (m) out.set(d, m)
  return out
})
const dirLabel = (dir: string) => {
  const m = dirOwner.value.get(dir)
  if (!m) return ''
  const parent = dir.includes('/') ? dirOwner.value.get(dir.slice(0, dir.lastIndexOf('/'))) : undefined
  return m === parent ? '' : idxName(m)
}
const ownerLabel = (f: string) => ownersOf(f).map(idxName).join(' · ')

/** Q9：单击 = 选中所属模块（保持文件高亮）；没有归属时选中文件 */
function pick(f: string) {
  const owners = ownersOf(f).filter(m => desk.index.value?.modules.has(m))
  if (!owners.length) {
    picked.value = null
    desk.selectFile(f)
    return
  }
  picked.value = f
  // 审核 S7：已经选中这个模块（如双击的第二下单击）就不再发一次选中
  if (selectedModule.value === owners[0]) return
  fromPick = f
  desk.revealModule(owners[0])
}
/** Q9：双击或行尾「打开」= 选中文件 */
function openFile(f: string) {
  picked.value = null
  desk.selectFile(f)
}

function toggle(path: string) {
  const next = new Set(expanded.value)
  if (!next.delete(path)) next.add(path)
  expanded.value = next
}

const ctx = computed<FileTreeContext>(() => ({
  expanded: new Set([
    ...expanded.value,
    ...(onlyUnowned.value ? (own.value?.unowned ?? []).flatMap(dirsOf) : []),
    ...(onlyLong.value ? longFiles.value.flatMap(dirsOf) : []),
  ]),
  selected: desk.files.selected.value,
  hits: hits.value,
  hitDirs: hitDirs.value,
  unowned: new Set(own.value?.unowned ?? []),
  conflicts: new Set(own.value?.conflicts ?? []),
  ignored: own.value?.ignored ?? new Set(),
  onlyUnowned: onlyUnowned.value,
  lines: desk.files.lines.value,
  maxLines: desk.files.maxLines.value,
  onlyLong: onlyLong.value,
  ownerLabel,
  dirLabel,
  picked: picked.value,
}))
/** 「只看超长」时展开到全部超长文件 */
const longFiles = computed(() => Object.keys(desk.files.lines.value).filter(f => desk.files.lines.value[f] > desk.files.maxLines.value))
</script>

<template>
  <div ref="root" class="file-tree">
    <!-- 第二十九轮 ⑰：来源 · 只读 / 已由结构取代（ui-principle） -->
    <SourceGroups />
    <p v-if="!local" class="source-note" :class="{ err: desk.files.payload.value }">
      {{ desk.files.payload.value?.status === 'error' ? desk.files.payload.value.reason : '正在读取源码清单…' }}
    </p>
    <template v-else-if="tree && own">
      <header class="head">
        <div class="stats" data-root :title="local.root">
          <span>{{ local.files.length }} 个文件</span>
          <span v-if="own.unowned.length" class="warn">未归属 {{ own.unowned.length }}</span>
          <span v-if="own.conflicts.length" class="warn">冲突 {{ own.conflicts.length }}</span>
          <span v-if="own.ignored.size" class="muted">忽略 {{ own.ignored.size }}</span>
          <span v-if="tree.long" class="bad" :title="`超过 ${desk.files.maxLines.value} 行`">超长 {{ tree.long }}</span>
        </div>
        <div v-if="selectedModule" class="hint" data-file-hint>
          {{ moduleName(desk.index.value!, selectedModule) }}：{{ hits.size }} 个文件<template v-if="hits.size !== subtree.size"
            >（含子模块 {{ subtree.size }}）</template
          >
        </div>
      </header>
      <ul class="tree" role="tree">
        <FileTreeNode :dir="tree" :depth="0" :ctx="ctx" @pick="pick" @pin="openFile" @toggle="toggle" />
      </ul>
    </template>
  </div>
</template>

<style scoped>
.head {
  padding: 2px 10px 6px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 4px;
  font-size: 11.5px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.stats {
  white-space: nowrap;
  display: flex;
  gap: 8px;
  align-items: center;
  color: var(--text-3);
}

.warn {
  color: var(--warning);
}

.bad {
  color: var(--danger);
}

.hint {
  color: var(--accent);
}

.tree {
  list-style: none;
  margin: 0;
  padding: 0;
}
/* G1：源码在本地是前提，读不到清单是配置错误 */
.source-note {
  margin: 0;
  padding: 10px 14px;
  font-size: 12.5px;
  color: var(--text-2);
  word-break: break-all;
}

.source-note.err {
  color: var(--danger);
}
</style>
