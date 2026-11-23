<script setup lang="ts">
/**
 * 面包屑（N7、TB-7、LY-5；第二十三轮 LY-5b，ADR-0067）：画布页头的第一项，常规画布与草图画布同一位置。
 * 第二十六轮走查 G15（ADR-0083）：画布变窄时父级先收成「…」（悬停看全名），当前一级始终完整（至多 12 字宽后省略）——面包屑不再整个消失。
 * 常规画布：「根层 / … / 当前层次」——以「根层」开头（悬停写系统名），中间各级单击返回并选中刚离开的那一级，当前层次粗体。
 * 草图画布：从根到当前张的挂载点（desk.edit.breadcrumb），单击一级 openMount（会话里没有时推出）；父级带 data-parent="1"，
 * 回项目列表在项目菜单（TB-6）。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'

const desk = useDesk()
const sketching = computed(() => desk.edit.active.value)
const crumbs = computed(() => {
  const idx = desk.index.value
  if (!idx || sketching.value) return []
  return desk.levelPath.value.map((id, i) => ({
    id,
    name: i === 0 ? '根层' : moduleName(idx, id),
    title: i === 0 ? `根层：${moduleName(idx, id)}` : undefined,
  }))
})
/**
 * G15：面包屑的最小宽度 = 完整的当前一级 + 每个父级收成「…」的宽度——页头再窄也不把它挤没（窄画布的整体退化是下一轮的事，D7）。
 * 当前一级的宽度要量（文字宽度 CSS 给不出），换层次时重量
 */
const nav = ref<HTMLElement>()
const minWidth = ref(0)
function measure() {
  const el = nav.value
  if (!el) return
  const cur = el.querySelector<HTMLElement>('.crumb.current')
  const parents = el.querySelectorAll('.crumb:not(.current)').length
  const seps = [...el.querySelectorAll<HTMLElement>('.sep')].reduce((w, s) => w + s.offsetWidth + 2, 0)
  const em = parseFloat(getComputedStyle(el).fontSize) || 14
  minWidth.value = Math.ceil((cur?.scrollWidth ?? 0) + parents * 1.6 * em + seps + 8)
}
watch([() => desk.levelPath.value, () => desk.edit.breadcrumb.value], () => void nextTick(measure), { immediate: true })
let ro: ResizeObserver | null = null
watch(nav, el => {
  ro?.disconnect()
  if (el && typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => measure())
    ro.observe(el)
  }
})
onBeforeUnmount(() => ro?.disconnect())

/** 草图：最后一级是当前张，前一级是父级（升级落点） */
const sheets = computed(() => (sketching.value ? desk.edit.breadcrumb.value : []))
const note = ref('')
function go(mount: string) {
  const r = desk.edit.openMount(mount)
  if (r.ok) return
  note.value = r.reason
  setTimeout(() => note.value === r.reason && (note.value = ''), 3000)
}
</script>

<template>
  <nav v-if="crumbs.length" ref="nav" class="crumbs" aria-label="当前层次" :style="{ minWidth: `${minWidth}px` }">
    <template v-for="(c, i) in crumbs" :key="c.id">
      <span v-if="i > 0" class="sep">/</span>
      <button v-if="i < crumbs.length - 1" class="crumb" :title="c.title ?? c.name" @click="desk.goTo(c.id, { kind: 'module', id: crumbs[i + 1].id })">
        {{ c.name }}
      </button>
      <span v-else class="crumb current" :title="c.title">{{ c.name }}</span>
    </template>
  </nav>
  <nav v-else-if="sheets.length" ref="nav" class="crumbs sk" aria-label="草图面包屑" data-testid="sketch-crumbs" :style="{ minWidth: `${minWidth}px` }">
    <template v-for="(x, i) in sheets" :key="x.mount">
      <span v-if="i" class="sep">/</span>
      <button
        v-if="i < sheets.length - 1"
        class="crumb"
        :class="{ derived: !x.open }"
        :data-crumb="x.mount"
        :data-parent="i === sheets.length - 2 ? '1' : undefined"
        :title="i === sheets.length - 2 ? '返回上一层；把节点拖到这里 = 升级到父层' : '返回这一层'"
        @click="go(x.mount)"
      >
        {{ x.name }}
      </button>
      <span v-else class="crumb current here" :data-crumb="x.mount" :title="x.name">{{ x.name }}</span>
    </template>
    <span v-if="note" class="note" role="alert">{{ note }}</span>
  </nav>
</template>

<style scoped>
.crumbs {
  display: flex;
  align-items: center;
  gap: 2px;
  /* G15：最小宽度由 measure() 给（完整的当前一级 + 收成「…」的父级） */
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  font-size: 14px;
}

/* G15：放不下时父级先收缩成「…」（悬停看全名），分隔不收缩 */
.sep {
  flex: none;
}

.crumb {
  flex: 0 1000 auto;
  min-width: 1.6em;
  overflow: hidden;
  text-overflow: ellipsis;
}

.crumb {
  border: none;
  background: none;
  padding: 1px 3px;
  border-radius: 4px;
  color: var(--accent);
  font-size: 14px;
  white-space: nowrap;
}

.crumb:hover {
  text-decoration: underline;
}

.crumb.current {
  flex: 0 0 auto;
  max-width: 12em;
  color: var(--text);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.crumb.current:hover {
  text-decoration: none;
}

/* 会话里还没有的那一张（单击时推出） */
.crumb.derived {
  color: var(--text-2);
}

/* 升级落点：画布拖动经过父级时高亮 */
.crumb.drop {
  outline: 2px dashed var(--warning);
  background: var(--warning-soft);
}

.sep {
  color: var(--text-3);
}

.note {
  flex: 0 1 auto;
  min-width: 0;
  margin-left: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  color: var(--text-2);
}
</style>
