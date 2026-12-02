<script setup lang="ts">
/**
 * ⑯「方案」（第二十九轮 SY-45）：资料区的一个标签——设计目标在上，每条未作废的决定一段：问题 → 选择、理由，
 * 段尾是依据记号（基于 SP / 结论、修订、新结论、⚠ 无根）。选中一段列出它的落点模块，悬停点亮、点击定位。
 * 只读；内容来自设计记录（desk.record）与依据视图（basisView）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { liveDecisions } from '@/model'
import Markdown from '../panel/Markdown.vue'
import { UNROOTED_TEXT } from '@/state/desk/browse/basisView'

const props = defineProps<{ doc: { kind: 'plan'; design: string } }>()
const desk = useDesk()
const rec = desk.record
const same = computed(() => rec.design === props.doc.design)
const rows = computed(() => (same.value ? liveDecisions(rec.notes.value).map(d => ({ d, b: rec.basis.value.get(d.id)! })) : []))
const picked = ref<string | null>(null)
const unrootedN = computed(() => rows.value.filter(r => r.b?.unrooted).length)
</script>

<template>
  <article class="plan-doc" data-testid="plan-doc">
    <header>
      <h3>方案 · {{ doc.design }}</h3>
      <span class="muted">{{ rows.length }} 条决定</span>
      <span v-if="unrootedN" class="warn-chip" data-testid="plan-unrooted">⚠ 无根 {{ unrootedN }}</span>
    </header>
    <p v-if="!same" class="muted">打开这份设计的草图后才能看它的方案。</p>
    <template v-else>
      <section class="goal">
        <h4>目标</h4>
        <Markdown v-if="rec.goal.value" :text="rec.goal.value" />
        <p v-else class="muted">design.yaml 还没写目标。</p>
      </section>
      <p v-if="!rows.length" class="muted">还没有决定。讨论里定下的取舍，智能体会记进设计记录，这里每条一段。</p>
      <section
        v-for="r in rows"
        :key="r.d.id"
        class="para"
        :class="{ on: picked === r.d.id, unrooted: r.b?.unrooted }"
        data-testid="plan-para"
        :data-id="r.d.id"
        @click="picked = picked === r.d.id ? null : r.d.id"
      >
        <p class="q">
          <code>{{ r.d.id }}</code> {{ r.d.question }} → <b>{{ r.d.choice }}</b>
        </p>
        <p v-if="r.d.why" class="why">{{ r.d.why }}</p>
        <p class="chips">
          <span v-for="p in r.b?.principles ?? []" :key="p.ref" class="chip" :title="p.text">基于 {{ p.label }}{{ p.text ? ` ${p.text}` : '' }}</span>
          <span v-for="c in r.b?.constraints ?? []" :key="c.ref" class="chip" :title="c.text">基于 {{ c.label }}</span>
          <span v-for="c in r.b?.targets ?? []" :key="c.ref" class="chip target" :title="c.text">基于 {{ c.label }}（目标）</span>
          <span v-for="g in r.d.basis?.conclusion?.for ?? []" :key="g" class="chip goal">为了 {{ g }}</span>
          <span v-for="x in r.b?.chips ?? []" :key="x.kind" class="chip" :class="x.kind" data-testid="plan-chip">{{ x.text }}</span>
        </p>
        <p v-if="r.b?.unrooted" class="warn small">{{ UNROOTED_TEXT }}</p>
        <div v-if="picked === r.d.id" class="lands" data-testid="plan-lands" @click.stop>
          <span class="muted small">落点：</span>
          <span v-if="!r.b?.modules.length" class="muted small">依据还没有落到模块</span>
          <button
            v-for="m in r.b?.modules ?? []"
            :key="m"
            class="link"
            :data-ref-module="m"
            @mouseenter="desk.setHover({ kind: 'module', id: m })"
            @mouseleave="desk.setHover(null)"
            @click="desk.revealModule(m)"
          >
            {{ m }}
          </button>
        </div>
      </section>
    </template>
  </article>
</template>

<style scoped>
.plan-doc {
  padding: 12px 14px;
  overflow: auto;
  font-size: 13px;
  line-height: 1.7;
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
h3 {
  margin: 0;
  font-size: 14px;
}
h4 {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--text-2);
}
.goal {
  margin-bottom: 10px;
}
.para {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  margin-bottom: 8px;
  cursor: pointer;
}
.para.on {
  border-color: var(--accent);
  background: var(--accent-soft, var(--surface-2));
}
.para.unrooted {
  border-left: 3px solid var(--warn, #c80);
}
.q,
.why,
.chips {
  margin: 0 0 4px;
}
.why {
  color: var(--text-2);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.chip {
  padding: 0 8px;
  border-radius: 9px;
  font-size: 11px;
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.chip.target {
  border-style: dashed;
}
.chip.goal {
  color: var(--accent);
}
.chip.unrooted,
.warn-chip {
  color: var(--warn, #c80);
  border: 1px solid var(--warn, #c80);
  padding: 0 8px;
  border-radius: 9px;
  font-size: 11px;
}
.warn {
  color: var(--warn, #c80);
}
.small {
  font-size: 12px;
}
.muted {
  color: var(--text-3);
}
.lands {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.link {
  font-size: 12px;
}
</style>
