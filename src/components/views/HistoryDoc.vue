<script setup lang="ts">
/**
 * 履历（预览位；第二十八轮 PO-1、IA-19、IA-22，ADR-0095 决策 5、ADR-0098）：改过当前主语（模块子树里的文件）的提交——
 * 来源是源码的提交记录（与模块面板「提交历史」同一份 desk.evolution），不读 GIX。入口在描述底部「最近改它的提交 N 次 ›」。
 * 列最近 20 次（哈希 + 说明），「复制给智能体的引用」；三种空态各自说明（IA-22）：
 *   没有归属文件（模块没认领任何源码文件）、读取失败（源码不在本机或不是 git 仓库，写原因）、窗口内没有提交；
 *   超过 20 次时写「最近 20 次，共 N 次」（截断）。只读主语、演化与文件归属。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'
import CommitList from '../panel/CommitList.vue'
import CopyRef from '../shared/CopyRef.vue'

const LIMIT = 20
const desk = useDesk()
const module = computed(() => {
  const s = desk.subject.value
  return s?.kind === 'module' ? s.id : null
})
const files = computed(() => new Set(module.value ? desk.files.filesOf(module.value) : []))
const m = computed(() => (module.value ? desk.evolution.moduleOf(module.value) : null))
const stats = computed(() => desk.evolution.stats.value)
const status = computed(() => desk.evolution.status.value)
const shown = computed(() => Math.min(m.value?.changes ?? 0, LIMIT))
const truncated = computed(() => (m.value?.changes ?? 0) > LIMIT)
const copyText = computed(() => {
  if (!module.value || !m.value) return ''
  const name = desk.index.value ? moduleName(desk.index.value, module.value) : module.value
  const hashes = m.value.commits.slice(0, LIMIT).map(h => h.slice(0, 8))
  return `架构台 ${desk.project ?? ''} · ${name}（m:${module.value}）最近改它的提交 ${shown.value} 次：${hashes.join(' ')}`
})
</script>

<template>
  <div class="history-doc" data-testid="history-doc">
    <p v-if="!module" class="empty" data-testid="history-none">选中一个模块，看最近改它的提交</p>
    <p v-else-if="status === 'loading'" class="empty" data-testid="history-loading">正在读提交记录…</p>
    <p v-else-if="status === 'design'" class="empty" data-testid="history-none">设计里没有提交记录：履历只在当前版本看</p>
    <p v-else-if="status !== 'ready'" class="empty" data-testid="history-failed">
      读不到提交记录<template v-if="desk.evolution.error.value">：{{ desk.evolution.error.value }}</template>
    </p>
    <p v-else-if="!files.size" class="empty" data-testid="history-nofiles">这个模块没有归属文件（codeRefs 没匹配到源码），没有可追的提交</p>
    <p v-else-if="!m || !m.changes" class="empty" data-testid="history-none">近 {{ stats?.days ?? '—' }} 天没有提交改过它</p>
    <template v-else>
      <p class="head" data-testid="history-head">
        最近改它的提交 <b>{{ shown }}</b> 次<span class="sub"
          >（近 {{ stats?.days }} 天<template v-if="truncated">，共 {{ m.changes }} 次，只列最近 {{ LIMIT }} 次</template>；缺陷修复 {{ m.fixes }} 次）</span
        >
      </p>
      <CopyRef :text="copyText" label="复制给智能体的引用" />
      <CommitList :hashes="m.commits" :limit="LIMIT" :module-files="files" />
    </template>
  </div>
</template>

<style scoped>
.history-doc {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 14px;
  font-size: 13px;
  overflow: auto;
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
