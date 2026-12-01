<script setup lang="ts">
/**
 * 履历（视图区「履历」标签的正文；第二十八轮 PO-1、IA-22，ADR-0095、ADR-0098）：改过当前主语（模块子树里的文件）的提交——
 * 来源是源码的提交记录（与模块面板「提交历史」同一份 desk.evolution），不再读 GIX。没有选中模块、没有源码或没有演化事实时说明原因。
 * 只读主语、演化与文件归属。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import CommitList from '../panel/CommitList.vue'

const desk = useDesk()
const module = computed(() => {
  const s = desk.subject.value
  return s?.kind === 'module' ? s.id : null
})
const files = computed(() => new Set(module.value ? desk.files.filesOf(module.value) : []))
const m = computed(() => (module.value ? desk.evolution.moduleOf(module.value) : null))
const stats = computed(() => desk.evolution.stats.value)
const status = computed(() => desk.evolution.status.value)
</script>

<template>
  <div class="history-doc" data-testid="history-doc">
    <p v-if="!module" class="empty" data-testid="history-none">选中一个模块，看改过它的提交</p>
    <p v-else-if="status !== 'ready'" class="empty" data-testid="history-loading">
      {{ status === 'loading' ? '正在读提交记录…' : '没有提交记录（源码不在本机或不是 git 仓库）' }}
    </p>
    <p v-else-if="!m || !m.changes" class="empty" data-testid="history-none">近 {{ stats?.days ?? '—' }} 天没有提交改过它</p>
    <template v-else>
      <p class="head" data-testid="history-head">
        最近改它的提交 <b>{{ m.changes }}</b> 次<span class="sub">（近 {{ stats?.days }} 天，缺陷修复 {{ m.fixes }} 次）</span>
      </p>
      <CommitList :hashes="m.commits" :limit="20" :module-files="files" />
    </template>
  </div>
</template>

<style scoped>
.history-doc {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;
  font-size: 13px;
}
.empty {
  margin: 0;
  color: var(--text-2);
}
.head {
  margin: 0;
}
.sub {
  color: var(--text-2);
  font-size: 12px;
}
</style>
