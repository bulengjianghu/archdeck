<script setup lang="ts">
/**
 * 设计树（LY-4e，第二十三轮 R6，ADR-0067）：草图画布下侧栏「模块」页。导航的单位是一份设计——按设计的系统层次列模块，
 * 有草图的模块带「草图」记号（改动数、未保存点；空推出张不标），当前张加粗；单击一行：有自己草图的模块进它那一张，叶子去父模块那张并选中它
 * （第二十四轮 R3 改判；会话里没有那一张时按 X18 推出），⇧ 单击本张上的模块 = 多选（合并的输入）；单击「草图」记号或双击挂载点 = 进它那一张。框线节点不进树（LY-7b）；
 * 本张的引用（外部模块）折成一行「引用 N」，单击展开。树的数据是纯函数 designTree（state/desk/designTree.ts），这里只读、只发意图。
 */
import { computed, reactive, ref } from 'vue'
import { ROOT_MOUNT } from '@/model'
import { useDesk } from '@/state/inject'
import { designTree, type DesignTreeRow } from '@/state/desk/designTree'

const desk = useDesk()
const e = desk.edit
const toggled = reactive(new Map<string, boolean>())
const selectedId = computed(() => {
  const s = desk.selection.value
  return s?.kind === 'module' ? s.id : null
})
const current = computed(() => e.session.value?.mount ?? ROOT_MOUNT)
const changeCount = computed(() => {
  const n = new Map<string, number>()
  for (const it of e.changes.items.value) n.set(it.mount, (n.get(it.mount) ?? 0) + 1)
  return n
})
const rows = computed<DesignTreeRow[]>(() => {
  const index = e.index.value
  if (!index) return []
  return designTree({
    index,
    sheets: e.sheets.value.map(s => ({ mount: s.mount, dirty: s.dirty, current: s.current, blank: s.blank, changes: changeCount.value.get(s.mount) ?? 0 })),
    current: current.value,
    selected: selectedId.value,
    toggled,
  })
})
/** 本张的引用（外部模块，X19）：折成一行 */
const references = computed(() => (e.scene.value?.nodes ?? []).filter(n => n.data.kind === 'reference').map(n => ({ id: n.id, name: n.data.name })))
const refsOpen = ref(false)

const note = ref('')
function go(mount: string): boolean {
  if (mount === current.value) return true
  const r = e.openMount(mount)
  if (r.ok) return true
  note.value = r.reason
  setTimeout(() => note.value === r.reason && (note.value = ''), 3000)
  return false
}
function click(row: DesignTreeRow, ev: MouseEvent) {
  if (row.id === ROOT_MOUNT) {
    if (go(ROOT_MOUNT)) desk.select(null)
    return
  }
  if (ev.shiftKey && row.here) {
    const set = new Set([...e.picked.value, ...(selectedId.value ? [selectedId.value] : [])])
    if (set.has(row.id)) set.delete(row.id)
    else set.add(row.id)
    e.pick([...set])
    desk.select({ kind: 'module', id: row.id })
    return
  }
  e.pick([])
  // LY-4e（第二十四轮改判）：有自己草图的进它那一张、无选中；叶子去父模块那张并选中
  if (go(row.go.mount)) desk.select(row.go.select ? { kind: 'module', id: row.id } : null)
}
function enter(row: DesignTreeRow) {
  if (row.id === ROOT_MOUNT || !row.sheet) return
  if (go(row.id)) desk.select(null)
}
function toggle(row: DesignTreeRow) {
  toggled.set(row.id === ROOT_MOUNT ? (e.index.value?.rootId ?? row.id) : row.id, !row.expanded)
}
function selectRef(id: string) {
  e.pick([])
  desk.select({ kind: 'module', id })
}
const sheetTip = (row: DesignTreeRow) => {
  const s = row.sheet!
  return `${s.current ? '当前张' : '进这一张'}：${s.changes ? `${s.changes} 项改动` : '没有改动'}${s.dirty ? '，有未保存的改动' : ''}`
}
</script>

<template>
  <div class="sk-tree" data-testid="sketch-tree">
    <ul role="tree" aria-label="设计树">
      <li
        v-for="row in rows"
        :key="row.id"
        role="treeitem"
        :aria-expanded="row.parent ? row.expanded : undefined"
        :class="{ on: selectedId === row.id || e.picked.value.includes(row.id), here: row.here, mount: !!row.sheet, cur: row.sheet?.current }"
        :style="{ paddingLeft: `${6 + row.depth * 14}px` }"
        :title="row.id === ROOT_MOUNT ? '系统（根草图）' : row.id"
        :data-tree-id="row.id"
        :data-sheet-of="row.sheetOf"
        @click="click(row, $event)"
        @dblclick="enter(row)"
      >
        <button v-if="row.parent" class="tw" :aria-label="row.expanded ? '收起' : '展开'" @click.stop="toggle(row)">{{ row.expanded ? '▾' : '▸' }}</button>
        <span v-else class="tw" />
        <span class="nm">{{ row.name }}</span>
        <button v-if="row.sheet" class="sheet" :class="{ cur: row.sheet.current }" data-tree-sheet :title="sheetTip(row)" @click.stop="enter(row)">
          草图<span v-if="row.sheet.changes" class="n">{{ row.sheet.changes }}</span
          ><span v-if="row.sheet.dirty" class="dot" aria-label="未保存">●</span>
        </button>
      </li>
    </ul>
    <p v-if="note" class="note" role="alert">{{ note }}</p>
    <template v-if="references.length">
      <button class="refs" :aria-expanded="refsOpen" data-tree-refs @click="refsOpen = !refsOpen">
        {{ refsOpen ? '▾' : '▸' }} 本张引用 {{ references.length }}
      </button>
      <ul v-if="refsOpen">
        <li v-for="r in references" :key="r.id" class="reference" :class="{ on: selectedId === r.id }" :title="r.id" @click="selectRef(r.id)">
          {{ r.name }}
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  padding: 3px 10px 3px 6px;
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
}

li:hover {
  background: var(--surface-2);
}

/* 画在当前张上的模块：深色字（其余是别的张上的，灰） */
li.here {
  color: var(--text);
}

li.cur > .nm {
  font-weight: 600;
}

li.on {
  background: var(--accent-soft);
  color: var(--accent);
}

.tw {
  flex: none;
  width: 14px;
  padding: 0;
  border: none;
  background: none;
  color: var(--text-3);
  font-size: 10px;
  line-height: 1;
}

.nm {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sheet {
  flex: none;
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 6px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-3);
  font-size: 11px;
  line-height: 16px;
}

.sheet.cur {
  border-color: var(--diff-changed);
  color: var(--diff-changed);
}

.sheet .n {
  font-variant-numeric: tabular-nums;
}

.sheet .dot {
  color: var(--diff-changed);
  font-size: 9px;
}

.note {
  margin: 6px 10px;
  font-size: 12px;
  color: var(--danger, var(--text-2));
}

.refs {
  display: block;
  width: 100%;
  margin-top: 6px;
  padding: 4px 10px;
  border: none;
  border-top: 1px solid var(--border);
  background: none;
  text-align: left;
  font-size: 12px;
  color: var(--text-3);
}

li.reference {
  padding-left: 26px;
  font-style: italic;
}
</style>
