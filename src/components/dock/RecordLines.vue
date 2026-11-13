<script setup lang="ts">
/**
 * DL-67：一轮写进设计记录的（提议卡里一节；只写了记录的一轮单独成卡）——记了哪几条、没收下的原因；明细在设计面板「设计记录」
 */
import type { ProposalOutcome } from '@/state/desk/dialogue'

type TurnRecord = NonNullable<ProposalOutcome['record']>

defineProps<{ record: TurnRecord; alone?: boolean }>()
</script>

<template>
  <div class="record" :class="{ alone }" data-testid="proposal-record">
    <p class="head">{{ alone ? '这一轮只写了设计记录' : '设计记录' }} · 记了 {{ record.written.length }} 条<span class="muted"> · 明细见设计面板</span></p>
    <ul v-if="record.written.length">
      <li v-for="(w, n) in record.written" :key="n" data-testid="record-written">{{ w }}</li>
    </ul>
    <details v-if="record.skipped.length" class="skipped" open>
      <summary>{{ record.skipped.length }} 条没记下</summary>
      <ul>
        <li v-for="(r, n) in record.skipped" :key="n">{{ r }}</li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.record {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--border);
  font-size: 12px;
}
.record.alone {
  margin-top: 0;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}
.head {
  margin: 0 0 2px;
}
.muted {
  color: var(--text-3);
}
ul {
  margin: 2px 0;
  padding-left: 18px;
}
.skipped summary {
  color: var(--warning);
  cursor: pointer;
}
</style>
