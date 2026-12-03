<script setup lang="ts">
/**
 * 根层面板的「意图」清单（SK-4、X4；ADR-0059 起是核对卡的折叠清单，带计数）：每张活动草图一行——谁、持久 / 归档、一致或偏差计数与「查看偏差 ›」（第二十八轮：打开那份设计的草图或那张持久草图，偏差在「改动 / 任务单」页；不再去 GIX，PO-1）。
 * 活动草图 = 持久草图 + 对本版本有约束力的设计草图；草图版本自己是尺子，没有这一节。
 * 偏差怎么判（缺模块、封闭子树多出子模块、字段不一致为错误；关系与接口没有对应为提醒，可在设计面板认可）是讲解，在标题悬停（PC-13）。
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useDesk } from '@/state/inject'
import Section from './Section.vue'

const desk = useDesk()
const router = useRouter()
/** 偏差在哪看：设计 → 它的草图（改动 / 任务单页）；持久草图 → 那张草图 */
const whereOf = (c: { sketch: string; design?: string }) =>
  c.design
    ? { name: 'design', params: { project: desk.project!, design: c.design, revision: 'sketch' } }
    : { name: 'intent', params: { project: desk.project!, intent: c.sketch } }
const checks = computed(() => desk.intent.checks.value)
const who = (c: { sketch: string; design?: string }) => (c.design ? `设计「${c.design}」的草图` : `持久草图「${c.sketch}」`)
const open = (c: { counts: { error: number; warning: number } }) => c.counts.error + c.counts.warning
const HINT = '草图是架构师的意图：缺模块、封闭子树多出子模块、字段不一致为错误；关系与接口没有对应为提醒，可在设计面板认可'
</script>

<template>
  <Section v-if="checks.length" title="意图（草图）" :count="checks.length" fold data-sec="intent">
    <ul class="plain sketches" :title="HINT">
      <li v-for="c in checks" :key="`${c.design ?? ''}:${c.sketch}`" class="sketch" :class="{ bad: c.counts.error, warn: !c.counts.error && c.counts.warning }">
        <span class="who">{{ who(c) }}</span>
        <span class="life muted">{{ c.lifetime === 'persistent' ? '持久' : '实现一致后归档' }}{{ c.supersedes ? ` · 替换 ${c.supersedes}` : '' }}</span>
        <span v-if="open(c)" class="devs" :title="`错误 ${c.counts.error} · 提醒 ${c.counts.warning}${c.counts.info ? ` · 已认可 ${c.counts.info}` : ''}`">
          偏差 {{ open(c) }}
        </span>
        <span v-else class="ok">一致{{ c.counts.info ? `（已认可 ${c.counts.info}）` : '' }}</span>
        <button v-if="open(c)" class="link see" data-testid="intent-see" @click="router.push(whereOf(c))">查看偏差 ›</button>
      </li>
    </ul>
  </Section>
</template>

<style scoped>
.sketch {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  padding: 3px 0;
  font-size: 13px;
}

.life {
  font-size: 11.5px;
}

.devs {
  font-weight: 600;
  color: var(--warning);
}

.sketch.bad .devs {
  color: var(--danger);
}

.ok {
  color: var(--diff-added);
}
</style>
