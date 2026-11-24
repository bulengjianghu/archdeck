<script setup lang="ts">
/**
 * 画布左上角的状态胶囊（TB-7–TB-9；第二十二轮 LY-5：面包屑移进画布页头）——GIX 角标「n 件在 GIX 处理 ↗」（W4 A2，取代「⚠ N 待办」：
 * n 取自 GIX `/api/arch/pending`（55 §5：本项目「说明书」组的卡 + 由架构台记的、还没关闭的线索与任务），单击新标签打开 GIX「等你」过滤到本项目；
 * 没设 GIX_URL 时写「GIX 没接上」，不发请求；n = 0 不画）、源码胶囊（G22）、
 * 非当前版本时的版本胶囊（× 回到当前版本，N11；有未保存改动时由项目视图的离开确认三选，X7a）。「我在哪」贴着画布放（C6）。
 */
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { GIX_NOT_CONNECTED, isCommitVersion, isIntentVersion, isSketchVersion } from '@/model'
import { useDesk } from '@/state/inject'
import SourceDeltaChip from './source/SourceDeltaChip.vue'
import ContrastBar from './ContrastBar.vue'
import { intentName } from './shared/labels'
import { useGixLink } from '@/state/sync/gix'

const desk = useDesk()
const route = useRoute()
const router = useRouter()
const v = desk.version

/** A2：GIX 角标——连接未知时不画，没接上时写「GIX 没接上」 */
const gix = useGixLink(desk.project ?? '')
const gixOff = computed(() => gix.connected.value === false)
const pending = computed(() => (gix.connected.value ? gix.pending.value : null))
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
    <a
      v-if="pending && pending.count"
      class="canvas-chip gix-pill"
      :href="pending.url"
      target="_blank"
      rel="noopener"
      data-gix-pill
      :title="`${pending.count} 件在 GIX 处理（说明书的决定卡、由架构台记的线索与任务），单击在 GIX「等你」里看`"
      >{{ pending.count }} 件在 GIX 处理 ↗</a
    >
    <span v-else-if="gixOff" class="canvas-chip gix-pill off" data-gix-pill="off" title="开发服务器没设 GIX_URL，去 GIX 的入口都不可用">{{
      GIX_NOT_CONNECTED
    }}</span>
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

.gix-pill {
  font-weight: 600;
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
  text-decoration: none;
}

.gix-pill.off {
  font-weight: 400;
  border-color: var(--border);
  background: var(--surface);
  color: var(--text-2);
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
