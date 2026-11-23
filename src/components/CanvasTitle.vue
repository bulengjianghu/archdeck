<script setup lang="ts">
/**
 * 画布左上角的状态胶囊（TB-7–TB-9；第二十二轮 LY-5：面包屑移进画布页头）——「⚠ N 待办」胶囊（N = 全项目待办数，与竖栏徽标、待办页页头同一个数；
 * 单击切到侧栏待办页，侧栏关着就打开，LY-34，ADR-0092；原「问题」资料标签删除）、源码胶囊（G22）、
 * 非当前版本时的版本胶囊（× 回到当前版本，N11；有未保存改动时由项目视图的离开确认三选，X7a）。「我在哪」贴着画布放（C6）。
 */
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isCommitVersion, isIntentVersion, isSketchVersion } from '@/model'
import { useDesk } from '@/state/inject'
import SourceDeltaChip from './source/SourceDeltaChip.vue'
import ContrastBar from './ContrastBar.vue'
import { intentName } from './shared/labels'
import { useTodo } from './tree/todoSource'

const emit = defineEmits<{ todo: [] }>()
const desk = useDesk()
const route = useRoute()
const router = useRouter()
const v = desk.version

const todo = useTodo(desk)
/** LY-34：待办数（待确认 + 待修；提示不计入）；有待修的错误时胶囊标红 */
const todoCount = computed(() => todo.project.value?.count ?? 0)
const hasErrors = computed(() => (desk.rework.value?.counts.error ?? 0) > 0)
/** G22、TB-8：只在当前版本下（提交 / 设计版本没有代码事实） */
const source = computed(() => {
  const p = desk.files.payload.value
  if (v || !p) return { delta: null, unavailable: null }
  return p.status === 'local' ? { delta: p.commitDelta ?? null, unavailable: null } : { delta: null, unavailable: p.reason }
})
/** TB-9：版本胶囊——种类图标与名称 */
const versionChip = computed(() => {
  if (!v) return null
  if (isCommitVersion(v)) {
    const c = desk.versions.commit.value
    return { label: `⎇ 提交 ${c?.short ?? v.commit.slice(0, 8)}`, title: [c?.hash ?? v.commit, c?.subject].filter(Boolean).join('\n') }
  }
  if (isIntentVersion(v)) return { label: `✎ ${intentName(v.intent)}`, title: `持久草图 intent/${v.intent}.yaml` }
  const name = desk.versions.design.value?.name ?? v.design
  if (isSketchVersion(v)) return { label: `✎ 草图 ${name}`, title: `设计「${name}」的草图` }
  return { label: `设计 ${name} · ${v.revision}`, title: `设计版本「${name}」的 ${v.revision}` }
})
const toCurrent = () => void router.push({ name: 'project', params: { project: desk.project! }, query: route.query })
</script>

<template>
  <div class="canvas-title">
    <button
      v-if="todoCount"
      class="canvas-chip issue-badge todo-pill"
      :class="{ bad: hasErrors }"
      data-todo-pill
      :title="`${todoCount} 件要你处理（待确认 + 待修），单击在侧栏「待办」里看`"
      @click="emit('todo')"
    >
      ⚠ {{ todoCount }} 待办
    </button>
    <SourceDeltaChip :delta="source.delta" :unavailable="source.unavailable" />
    <span v-if="versionChip" class="canvas-chip version-chip" :title="versionChip.title" data-testid="version-chip">
      {{ versionChip.label }}
      <button class="x" title="回到当前版本" aria-label="回到当前版本" @click="toCurrent">×</button>
    </span>
    <!-- V24（ADR-0087）：对照态的页头计数与逐处导航；回放中当前步是主语，不给 -->
    <ContrastBar v-if="desk.lens.value === 'contrast' && !desk.playing.value && !desk.edit.active.value && desk.workspace.state.value.fill !== 'view'" />
  </div>
</template>

<style scoped>
.canvas-title {
  position: absolute;
  top: 10px;
  left: 12px;
  right: calc(12px + 140px);
  z-index: 6;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  pointer-events: none;
}

.canvas-title > * {
  pointer-events: auto;
}

.issue-badge {
  font-weight: 600;
  border-color: var(--warning);
  background: var(--warning-soft);
  color: var(--warning);
}

.issue-badge.bad {
  border-color: var(--danger);
  background: var(--danger-soft);
  color: var(--danger);
}

.version-chip {
  border-color: var(--diff-changed);
  background: var(--diff-changed-soft);
  color: var(--text);
  font-weight: 600;
  padding-right: 4px;
}

.x {
  border: none;
  background: none;
  padding: 0 4px;
  line-height: 1;
  color: var(--text-3);
}

.x:hover {
  color: var(--text);
}
</style>
