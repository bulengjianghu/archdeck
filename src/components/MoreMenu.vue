<script setup lang="ts">
/**
 * 「⋯ 更多」菜单（TB-5）：随版本出现的几项（插槽，VersionItems）、提交历史（第二十八轮波 3 G、IA-14：版本下拉取消，提交历史进「…」）、
 * 怎么读这张图（W-10）、快捷键。单击菜单外或 Esc 收起。
 * 提交历史：「当前版本」与最近的提交（desk.versions.commits，描述目录的 git 历史），单击切到那个提交的只读快照；设计在「设计」页，长期约束在「设计」页顶部。
 */
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isCommitVersion } from '@/model'
import { useDesk } from '@/state/inject'
import { OPEN_GUIDE, type GuideSection } from './shared/guide'
import ToolIcon from './shared/ToolIcon.vue'

defineProps<{ /** 设计画布里不列提交历史（先退出再看历史） */ history?: boolean }>()
const desk = useDesk()
const route = useRoute()
const router = useRouter()
const openGuide = inject(OPEN_GUIDE, (_section?: GuideSection) => {})
const open = ref(false)
const historyOpen = ref(false)
const root = ref<HTMLElement>()
const close = () => {
  open.value = false
  historyOpen.value = false
}
/** 自测（SY，⑭ 同一套回忆题）：第二十九轮 ui-say */
function selfTest() {
  close()
  desk.say.selfTest()
}
function pick(section?: 'keys') {
  close()
  openGuide(section)
}
const commits = computed(() => desk.versions.commits.value)
const openCommit = computed(() => (isCommitVersion(desk.version) ? (desk.versions.commit.value?.hash ?? desk.version.commit) : null))
const subject = (s: string) => (s.length > 32 ? `${s.slice(0, 32)}…` : s)
function goCommit(hash: string | null) {
  close()
  const project = desk.project!
  void router.push(
    hash ? { name: 'commit', params: { project, commit: hash }, query: route.query } : { name: 'project', params: { project }, query: route.query },
  )
}
const onDoc = (e: MouseEvent) => {
  if (open.value && root.value && !root.value.contains(e.target as Node)) close()
}
const onKey = (e: KeyboardEvent) => {
  if (open.value && e.key === 'Escape') {
    e.stopPropagation()
    close()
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
  <div ref="root" class="more">
    <button
      class="ib"
      :class="{ on: open }"
      title="更多：提交历史、帮助、快捷键"
      aria-label="更多"
      :aria-expanded="open"
      aria-haspopup="true"
      @click="open = !open"
    >
      <ToolIcon name="more" />
    </button>
    <section v-if="open" class="menu" role="menu" aria-label="更多">
      <slot :close="close" />
      <template v-if="history && desk.project && desk.status.value === 'ready'">
        <button class="it" role="menuitem" data-testid="commit-history" :aria-expanded="historyOpen" @click="historyOpen = !historyOpen">
          <span>提交历史</span><span class="k">{{ historyOpen ? '▾' : '▸' }}</span>
        </button>
        <div v-if="historyOpen" class="history" role="group" aria-label="提交历史">
          <button class="it sub" :class="{ on: !desk.version }" role="menuitem" @click="goCommit(null)">
            <span>当前版本</span><span class="k">{{ desk.index.value?.model.system.source?.commit?.slice(0, 8) ?? '' }}</span>
          </button>
          <button
            v-for="c in commits"
            :key="c.hash"
            class="it sub"
            :class="{ on: openCommit === c.hash }"
            role="menuitem"
            :data-commit="c.hash"
            :title="`${c.hash}\n${c.subject}`"
            @click="goCommit(c.hash)"
          >
            <span class="mono">{{ c.short }}</span
            ><span class="subj">{{ c.date }} · {{ subject(c.subject) }}</span>
          </button>
          <p v-if="!commits.length" class="none">描述目录还没有提交历史</p>
        </div>
        <div class="sep" />
      </template>
      <button class="it" role="menuitem" data-testid="self-test" title="对着这一版的结论自测几题（只记在本机）" @click="selfTest"><span>自测</span></button>
      <div class="sep" />
      <button class="it" role="menuitem" @click="pick()"><span>怎么读这张图</span><span class="k">?</span></button>
      <button class="it" role="menuitem" @click="pick('keys')"><span>快捷键</span></button>
    </section>
  </div>
</template>

<style scoped>
.more {
  position: relative;
  flex: none;
}

.menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  min-width: 200px;
  max-width: 380px;
  max-height: 70vh;
  overflow: auto;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: 0 6px 24px rgb(0 0 0 / 14%);
}

.menu :deep(.it) {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  border: none;
  border-radius: 6px;
  background: none;
  text-align: left;
  font-size: 13px;
  white-space: nowrap;
}

.menu :deep(.it:hover) {
  background: var(--accent-soft);
}

.menu :deep(.k) {
  color: var(--text-3);
  font-size: 12px;
}

.history {
  display: flex;
  flex-direction: column;
  padding-left: 8px;
}

.it.sub {
  font-size: 12.5px;
  justify-content: flex-start;
}

.it.sub.on {
  font-weight: 600;
}

.subj {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-2);
}

.mono {
  font-family: var(--mono);
  font-size: 12px;
}

.none {
  margin: 4px 10px;
  font-size: 12px;
  color: var(--text-3);
}

.sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--border);
}
</style>
