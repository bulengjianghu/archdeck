<script setup lang="ts">
/**
 * 面包屑（N7、TB-7、LY-5；第二十三轮 LY-5b，ADR-0067）：画布页头的第一项，常规画布与草图画布同一位置。父级不截断，放不下时只截当前一级。
 * 常规画布：「根层 / … / 当前层次」——以「根层」开头（悬停写系统名），中间各级单击返回并选中刚离开的那一级，当前层次粗体。
 * 草图画布：从根到当前张的挂载点（desk.edit.breadcrumb），单击一级 openMount（会话里没有时推出）；父级带 data-parent="1"，
 * 是升级的落点（画布拖动时检测，经 dragOverParent 高亮）。回项目列表在项目菜单（TB-6）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'
import { dragOverParent } from './sketch/actions'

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
  <nav v-if="crumbs.length" class="crumbs" aria-label="当前层次">
    <template v-for="(c, i) in crumbs" :key="c.id">
      <span v-if="i > 0" class="sep">/</span>
      <button v-if="i < crumbs.length - 1" class="crumb" :title="c.title" @click="desk.goTo(c.id, { kind: 'module', id: crumbs[i + 1].id })">
        {{ c.name }}
      </button>
      <span v-else class="crumb current" :title="c.title">{{ c.name }}</span>
    </template>
  </nav>
  <nav v-else-if="sheets.length" class="crumbs sk" aria-label="草图面包屑" data-testid="sketch-crumbs">
    <template v-for="(x, i) in sheets" :key="x.mount">
      <span v-if="i" class="sep">/</span>
      <button
        v-if="i < sheets.length - 1"
        class="crumb"
        :class="{ drop: dragOverParent && i === sheets.length - 2, derived: !x.open }"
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
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  font-size: 14px;
}

/* LY-5b：父级不截断（不收缩），只有当前一级放不下时省略 */
.crumb,
.sep {
  flex: none;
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
  flex: 0 1 auto;
  min-width: 2em;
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
