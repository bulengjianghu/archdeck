<script setup lang="ts">
/**
 * 「核对」里的对照清单（V24，ADR-0087；原型 2 号⑦、12 号⑧）：本层差异按处列出（新的在前、已登记的在后），每处写两端与差异条数；
 * 当前一处展开成成员、当前成员深色描边。单击一处停在那里（b:），单击成员选中它（r: / d:）。出自 facts.contrast（四处同源）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'
import { contrastRows, viewNodeName, type ContrastRow } from './contrastRows'

const desk = useDesk()
const c = computed(() => desk.facts.contrast.value)
const rows = computed(() => (c.value ? contrastRows(c.value) : []))
const cur = computed(() => desk.facts.place.value)
const name = (nodeId: string) => viewNodeName(desk.index.value, desk.view.value, nodeId)
const memberName = (m: ContrastRow['members'][number]) => {
  const idx = desk.index.value
  if (m.kind === 'relation') {
    const r = idx?.relations.get(m.id)
    return r && idx ? `${moduleName(idx, r.from)} → ${moduleName(idx, r.to)}${r.description ? ` · ${r.description.slice(0, 24)}` : ''}` : m.id
  }
  return m.id
    .split('->')
    .map(x => (idx ? moduleName(idx, x) : x))
    .join(' ┄▸ ')
}
const tally = (r: ContrastRow) =>
  [
    r.violations - r.knownViolations ? { t: `违规 ${r.violations - r.knownViolations}`, c: 'violation' } : null,
    r.none ? { t: `无承载 ${r.none}`, c: 'none' } : null,
    r.partial ? { t: `缺段 ${r.partial}`, c: 'gap' } : null,
    r.undescribed ? { t: `未解释 ${r.undescribed}`, c: 'undescribed' } : null,
    r.knownViolations ? { t: `违规 ${r.knownViolations}（已登记）`, c: 'known' } : null,
  ].filter((x): x is { t: string; c: string } => !!x)
const isSel = (kind: string, id: string) => desk.selection.value?.kind === kind && desk.selection.value.id === id
import EvidenceLink from './EvidenceLink.vue'
</script>

<template>
  <section v-if="c" class="contrast-places" data-testid="contrast-places" :data-places="rows.length">
    <h3>
      本层差异 · {{ c.counts.unproven + c.counts.undescribed + c.counts.violations }} 条（{{ rows.length }} 处）<span class="muted"
        >· 对得上的（含模块级、外部）安静画 · 不判定 {{ c.counts.unjudged }} 条灰显、不计</span
      >
    </h3>
    <ol class="places">
      <li v-for="(r, i) in rows" :key="r.key" :class="{ cur: cur.place === i, known: r.known }" :data-place="r.key">
        <button class="place" @click="desk.select({ kind: 'pair', id: r.key })">
          <span class="no">{{ r.no }}</span>
          <span class="ends">{{ name(r.from) }} → {{ name(r.to) }}</span>
          <span class="tally">
            <span v-for="x in tally(r)" :key="x.t" class="tag" :class="x.c">{{ x.t }}</span>
          </span>
        </button>
        <EvidenceLink :anchor="`b:${r.key}`" />
        <ul v-if="cur.place === i" class="members">
          <li v-for="m in r.members" :key="`${m.kind}:${m.id}`">
            <button
              class="member"
              :class="{ on: isSel(m.kind === 'relation' ? 'relation' : 'dep', m.id) }"
              @click="desk.select({ kind: m.kind === 'relation' ? 'relation' : 'dep', id: m.id })"
            >
              {{ memberName(m) }}
            </button>
            <span class="tag" :class="m.tone">{{ m.tag }}</span
            ><span v-if="m.alsoUndescribed" class="tag undescribed">未解释</span>
            <EvidenceLink :anchor="m.kind === 'relation' ? `r:${m.id}` : `d:${m.id}`" />
          </li>
        </ul>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.contrast-places {
  padding: 8px 12px 4px;
  border-bottom: 1px solid var(--border);
}

h3 {
  margin: 0 0 6px;
  font-size: 12.5px;
  font-weight: 600;
}

h3 .muted {
  font-weight: 400;
}

.places {
  margin: 0;
  padding: 0;
  list-style: none;
}

.places > li {
  border-radius: 6px;
}

.places > li.cur {
  background: var(--surface-2);
}

.places > li.known .ends {
  color: var(--text-3);
}

.place,
.member {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 5px 6px;
  border: 0;
  background: none;
  text-align: left;
  font-size: 12.5px;
  color: var(--text);
  cursor: pointer;
}

.place:hover {
  background: var(--surface-2);
}

.no {
  width: 16px;
  color: var(--text-3);
}

.ends {
  flex: 1;
}

.tally {
  display: inline-flex;
  gap: 4px;
}

.members {
  margin: 0 0 4px 22px;
  padding: 0;
  list-style: none;
}

.members li {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.member {
  width: auto;
  flex: 1;
  padding: 3px 6px;
  font-size: 12px;
  border: 1px solid transparent;
  border-radius: 6px;
}

.member.on {
  border-color: var(--text);
}

.tag {
  font-size: 11px;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--border);
  white-space: nowrap;
}

.tag.none,
.tag.violation {
  background: #fde8e6;
  border-color: #e5a39b;
  color: #b42318;
}

.tag.gap {
  background: #fff4e0;
  border-color: #e0b44b;
  color: #7a5200;
}

.tag.known {
  border-color: #efc9c4;
  color: #c97f78;
}

.tag.undescribed {
  background: #eef1f6;
  border-color: #9aa3b0;
  color: #2c3440;
}
</style>
