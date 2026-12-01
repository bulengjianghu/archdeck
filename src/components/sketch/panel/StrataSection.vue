<script setup lang="ts">
/**
 * 草图面板 · 分层（present.panel.sketch，X25，ADR-0066；第二十八轮 IA-33，ADR-0095）：没有选中时、非根草图里列本张对子模块的分层——
 * 每层：名称、成员数、问题（asks）、判定问（admits）、原则（abstraction）、可依赖的层；底部没归层的子模块。只读：改分层归智能体（sketch write）。
 * 层是分类不是节点（ADR-0052）：这里不画框、不下钻。
 */
import { computed, ref } from 'vue'
import type { StratumDef } from '@/model'
import { useDesk } from '@/state/inject'

defineEmits<{ note: [text: string] }>()
const desk = useDesk()
const e = desk.edit
const key = computed(() => e.mount.value)
const list = computed<StratumDef[]>(() => (key.value ? (e.sketch.value?.strata?.[key.value] ?? []) : []))
const kids = computed(() => (e.sketch.value?.modules ?? []).map(m => ({ id: m.id, name: m.name, stratum: m.stratum })))
const loose = computed(() => kids.value.filter(k => !list.value.some(s => s.members?.includes(k.id) || s.id === k.stratum)))
const open = ref<string | null>(null)
const count = (s: StratumDef) => kids.value.filter(k => s.members?.includes(k.id) || k.stratum === s.id).length
const nameOf = (id: string) => list.value.find(x => x.id === id)?.name ?? id
</script>

<template>
  <section v-if="key" class="skp-body" data-testid="sketch-strata">
    <h3>
      分层 <span class="muted small">「{{ e.nameOf(key) ?? key }}」对子模块的分类</span>
    </h3>
    <p v-if="!list.length" class="cap">本张没有声明分层。</p>
    <ol class="strata">
      <li v-for="s in list" :key="s.id" :data-stratum="s.id">
        <div class="row">
          <span class="nm">{{ s.name }}</span>
          <span class="muted small">{{ count(s) }} 个</span>
          <button class="mini" :aria-expanded="open === s.id" @click="open = open === s.id ? null : s.id">{{ open === s.id ? '收起' : '详情' }}</button>
        </div>
        <dl v-if="open === s.id" class="detail">
          <dt>问题</dt>
          <dd>{{ s.asks || '还没写' }}</dd>
          <dt>判定问</dt>
          <dd>{{ s.admits || '还没写' }}</dd>
          <dt>原则</dt>
          <dd>{{ s.abstraction || '还没写' }}</dd>
          <dt>可依赖</dt>
          <dd>{{ (s.mayDependOn ?? []).map(nameOf).join('、') || '不依赖别的层' }}</dd>
        </dl>
      </li>
    </ol>
    <p v-if="list.length && loose.length" class="cap warn" data-testid="strata-loose">没归层：{{ loose.map(k => k.name).join('、') }}</p>
  </section>
</template>

<style scoped>
.strata {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.row .nm {
  flex: 1;
  min-width: 0;
}
.detail {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 10px;
  margin: 6px 0 2px;
  font-size: 12px;
}
.detail dt {
  color: var(--text-2);
}
.detail dd {
  margin: 0;
}
.warn {
  color: var(--warning, var(--text-2));
}
</style>
