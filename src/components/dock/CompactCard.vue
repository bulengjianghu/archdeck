<script setup lang="ts">
/**
 * 对话里的紧凑卡（DA-23，第二十四轮 R9，ADR-0071）：提议、需要你做的事、没落、出错四类同一种外形——
 * 圆角 10、无投影；卡头左上色点 + 类别小字 + 一句结论，右侧一个动作；下面平铺分项（键 | 值 两列），原始文本收进「原文」折叠。
 */
defineProps<{ kind: 'proposal' | 'handoff' | 'dropped' | 'error'; label: string }>()
</script>

<template>
  <div class="cc" :class="`k-${kind}`" :data-kind="kind">
    <div class="cc-head">
      <span class="dot" aria-hidden="true" />
      <span class="concl"
        ><span class="kind">{{ label }}</span
        ><slot
      /></span>
      <span v-if="$slots.act" class="act"><slot name="act" /></span>
    </div>
    <div v-if="$slots.body" class="cc-body"><slot name="body" /></div>
  </div>
</template>

<style scoped>
.cc {
  font-size: 13px;
  background: var(--surface);
  border: 1px solid var(--card-border, var(--border));
  border-radius: 10px;
}

.cc-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 10px;
}

.dot {
  flex: none;
  width: 7px;
  height: 7px;
  margin-top: 7px;
  background: var(--k);
  border-radius: 50%;
}

.concl {
  flex: 1;
  min-width: 0;
  line-height: 1.5;
}

.kind {
  display: block;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--k);
}

.act {
  flex: none;
  font-size: 11.5px;
}

.cc-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 10px 8px;
  font-size: 12px;
  border-top: 1px solid var(--border);
}

.k-proposal {
  --k: var(--accent);
}

.k-handoff {
  --k: var(--actor, #8a5cc7);
}

.k-dropped {
  --k: var(--warning);

  background: color-mix(in srgb, var(--warning) 5%, var(--surface));
  border-color: color-mix(in srgb, var(--warning) 30%, var(--card-border, var(--border)));
}

.k-error {
  --k: var(--danger);

  background: color-mix(in srgb, var(--danger) 5%, var(--surface));
  border-color: color-mix(in srgb, var(--danger) 30%, var(--card-border, var(--border)));
}

/* 分项：键 | 值 两列；原文折叠（插槽内容共用） */
.cc :deep(.cc-row) {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  gap: 8px;
  align-items: baseline;
}

.cc :deep(.cc-row .k) {
  color: var(--text-3);
}

.cc :deep(.cc-row .k.warn) {
  color: var(--warning);
}

.cc :deep(.cc-row .v) {
  min-width: 0;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.cc :deep(.cc-row ul) {
  margin: 0;
  padding-left: 16px;
}

.cc :deep(details > summary) {
  font-size: 11.5px;
  color: var(--text-3);
  cursor: pointer;
  list-style: none;
}

.cc :deep(details > summary::-webkit-details-marker) {
  display: none;
}

.cc :deep(details > summary::before) {
  content: '▸ ';
  font-size: 9px;
}

.cc :deep(details[open] > summary::before) {
  content: '▾ ';
}

.cc :deep(pre) {
  max-height: 160px;
  margin: 4px 0 0;
  padding: 6px 8px;
  overflow-y: auto;
  font-family: var(--mono);
  font-size: 11px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--surface-2);
  border-radius: 6px;
}

.cc :deep(.linkbtn) {
  padding: 0;
  font: inherit;
  font-size: 11.5px;
  color: var(--accent);
  background: none;
  border: 0;
  cursor: pointer;
}

.cc :deep(.linkbtn:hover) {
  text-decoration: underline;
}

.cc :deep(.linkbtn:disabled) {
  color: var(--text-3);
  text-decoration: none;
  cursor: default;
}
</style>
