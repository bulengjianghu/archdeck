<script setup lang="ts">
/**
 * 草图面板 · 本张的挂载模块（present.panel.sketch，F-40，X10、#3；第二十八轮 IA-33，ADR-0095）：没有选中时检视「本张」。
 * 名称与职责属上一层（上一层草图里职责为空时显示当前版本的文字并标「取自当前版本」）；原则（abstraction，对内的一面，属本张）。
 * 只读：写本张原则归智能体（sketch write）；本张没写原则时附当前版本的原则作参照。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

defineEmits<{ note: [text: string] }>()
const desk = useDesk()
const e = desk.edit
const p = computed(() => e.parent.value)
const own = computed(() => e.sketch.value?.abstraction ?? '')
</script>

<template>
  <div v-if="p" class="skp-body" data-testid="sketch-parent">
    <h3>{{ p.name }} <span class="muted small">本张 · 挂载模块</span></h3>
    <code class="cap">{{ p.id }}</code>
    <div class="f">
      <span class="lab">职责 <span class="muted">（属上一层）</span></span>
      <p class="ro">{{ p.responsibility || '（上一层没写）' }}<span v-if="p.fromCurrent" class="from" data-testid="from-current">取自当前版本</span></p>
    </div>
    <div class="f">
      <span class="lab">原则 <span class="muted">（对内的一面，属本张）</span></span>
      <p class="ro" data-name="mount-principle">
        {{ own || p.currentAbstraction || '还没写' }}<span v-if="!own && p.currentAbstraction" class="from">取自当前版本</span>
      </p>
    </div>
  </div>
</template>
