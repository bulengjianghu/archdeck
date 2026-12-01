<script setup lang="ts">
/**
 * 设计画布页头的草图切换（第二十八轮波 3 G，H12「播放决策律 7 张 ▾」；IA-36 页头「草图 N ▾」与「设计」页草图列表同源）：
 * 按钮写当前张名与张数；菜单上方是从根到当前张的所在路径（原面包屑 LY-5b，单击返回那一层，含会话推出的层），下方是这份设计的各张草图。
 * 持久草图（骨架等）只有一张：按钮只写名字、没有菜单。只发导航意图（openMount）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { isIntentVersion } from '@/model'
import { useDesk } from '@/state/inject'
import { intentName } from '../shared/labels'

const desk = useDesk()
const e = desk.edit
const open = ref(false)
const root = ref<HTMLElement>()
const note = ref('')
const sheets = computed(() => e.sheets.value.filter(s => !s.blank))
const path = computed(() => e.breadcrumb.value)
const isDesign = computed(() => e.target?.kind === 'design')
const current = computed(() => {
  const v = desk.version
  if (isIntentVersion(v)) return intentName(v.intent)
  return sheets.value.find(s => s.current)?.name ?? path.value[path.value.length - 1]?.name ?? ''
})

function go(mount: string) {
  open.value = false
  const r = e.openMount(mount)
  if (r.ok) return
  note.value = r.reason
  setTimeout(() => note.value === r.reason && (note.value = ''), 3000)
}
const onDoc = (ev: MouseEvent) => {
  if (open.value && root.value && !root.value.contains(ev.target as Node)) open.value = false
}
const onKey = (ev: KeyboardEvent) => {
  if (open.value && ev.key === 'Escape') {
    ev.stopImmediatePropagation()
    open.value = false
  }
}
onMounted(() => {
  document.addEventListener('mousedown', onDoc)
  window.addEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDoc)
  window.removeEventListener('keydown', onKey, true)
})
</script>

<template>
  <div ref="root" class="sk-switch">
    <button
      v-if="isDesign"
      class="sk-btn"
      data-testid="sketch-switch"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-label="`切换草图，共 ${sheets.length} 张，当前「${current}」`"
      :title="current"
      @click="open = !open"
    >
      <span class="nm">{{ current }}</span> <span class="n">{{ sheets.length }} 张</span> ▾
    </button>
    <span v-else class="sk-btn static" :title="current">{{ current }}</span>
    <section v-if="open" class="menu" role="menu" aria-label="草图">
      <div v-if="path.length > 1" class="path" data-testid="sketch-crumbs" aria-label="所在">
        <template v-for="(x, i) in path" :key="x.mount">
          <span v-if="i" class="sep">/</span>
          <button v-if="i < path.length - 1" class="crumb" :class="{ derived: !x.open }" :data-crumb="x.mount" role="menuitem" @click="go(x.mount)">
            {{ x.name }}
          </button>
          <span v-else class="crumb here" :data-crumb="x.mount">{{ x.name }}</span>
        </template>
      </div>
      <button v-for="s in sheets" :key="s.mount" class="it" :class="{ on: s.current }" role="menuitem" :data-mount="s.mount" @click="go(s.mount)">
        <span class="nm">{{ s.name }}</span
        ><span class="n">{{ s.modules }} 个</span>
      </button>
    </section>
    <span v-if="note" class="note" role="alert">{{ note }}</span>
  </div>
</template>

<style scoped>
.sk-switch {
  position: relative;
  display: inline-flex;
  min-width: 0;
}

.sk-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 260px;
  min-width: 0;
  height: 28px;
  padding: 0 9px;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.sk-btn .nm {
  overflow: hidden;
  text-overflow: ellipsis;
}

.sk-btn .n {
  flex: none;
  font-weight: 400;
  color: var(--text-3);
  font-size: 12px;
}

.sk-btn.static {
  border: none;
  background: none;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  min-width: 240px;
  max-height: 60vh;
  overflow: auto;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: 0 6px 24px rgb(0 0 0 / 14%);
}

.path {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  padding: 4px 8px 6px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-3);
}

.crumb {
  padding: 1px 4px;
  border: none;
  border-radius: 4px;
  background: none;
  font-size: 12px;
  color: var(--text-2);
}

.crumb.derived {
  font-style: italic;
}

.crumb.here {
  font-weight: 600;
  color: var(--text);
}

.it {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 10px;
  border: none;
  border-radius: 6px;
  background: none;
  text-align: left;
  font-size: 13px;
  white-space: nowrap;
}

.it:hover {
  background: var(--accent-soft);
}

.it.on {
  font-weight: 600;
  background: var(--accent-soft);
}

.it .n {
  color: var(--text-3);
  font-size: 12px;
}

.note {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 41;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-size: 12px;
  white-space: nowrap;
}
</style>
