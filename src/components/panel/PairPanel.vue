<script setup lang="ts">
/**
 * 「束」面板（C3 的 b: 选中，ADR-0087）：当前层次两个视图节点之间全部种类的关系——这一对之间的交互（各自的承载判定）、依赖（未解释、违规与反查）、
 * 差异成员（对照态逐处导航停在这一处时「成员 m / n」走的就是它们）。单击交互、依赖选中它（r: / d:），承载链在交互的面板与画布上。
 * 判定出自 facts.contrast（四处同源）；没有代码事实时只列交互。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { moduleName } from '@/model'
import Section from './Section.vue'
import { UNJUDGED_TEXT, contrastRows, verdictText, viewNodeName } from './contrastRows'
import { RELATION_TYPE_LABELS } from '../shared/labels'
import EvidenceLink from './EvidenceLink.vue'

const props = defineProps<{ id: string }>()
const desk = useDesk()
const ends = computed(() => props.id.split('=>') as [string, string])
const name = (nodeId: string) => viewNodeName(desk.index.value, desk.view.value, nodeId)
const c = computed(() => desk.facts.contrast.value)
const placeNo = computed(() => {
  const i = c.value?.places.findIndex(p => p.key === props.id) ?? -1
  return i >= 0 ? i + 1 : null
})
const row = computed(() => (c.value ? (contrastRows(c.value).find(r => r.key === props.id) ?? null) : null))
/** 这一对之间的交互（视图边、共用件边、核心跨层边上的全部关系） */
const relations = computed(() => {
  const v = desk.view.value
  const [a, b] = ends.value
  // 审核 F2（ADR-0091）：画布上收成一束（或散开的一根）时，成员就是画布那一束的 relationIds（同一个函数）；不是收束时取这一对的投影边
  const bundled = desk.facts.pairRelations(props.id)
  const ids =
    bundled ?? [...(v?.edges ?? []), ...(v?.coreEdges ?? []), ...(v?.shelfEdges ?? [])].filter(e => e.from === a && e.to === b).flatMap(e => e.relationIds)
  return [...new Set(ids)].map(id => ({ id, rel: desk.index.value?.relations.get(id), claim: c.value?.claims.get(id) }))
})
/** 投影到这一对的模块依赖（键同 report.moduleDeps；视图状态层算） */
const deps = computed(() => desk.facts.pairDeps(props.id))
const depName = (key: string) =>
  key
    .split('->')
    .map(m => (desk.index.value ? moduleName(desk.index.value, m) : m))
    .join(' ┄▸ ')
const sel = computed(() => desk.selection.value)
const isSel = (kind: string, id: string) => sel.value?.kind === kind && sel.value.id === id
</script>

<template>
  <div class="pair-panel" data-testid="pair-panel" :data-pair="id">
    <header class="head id-card" data-sec="head">
      <h2 class="subject-name">{{ name(ends[0]) }} → {{ name(ends[1]) }}</h2>
      <div class="badges">
        <span class="badge">束</span>
        <span v-if="placeNo" class="badge place" data-testid="pair-place">第 {{ placeNo }} 处<template v-if="row?.known"> · 已登记</template></span>
        <span class="muted">交互 {{ relations.length }} · 依赖 {{ deps.length }}</span>
      </div>
      <!-- IA-20：这一处（本层一对模块）的结论一行 + 依据（b: 锚点，与 arch evidence 同源） -->
      <EvidenceLink :anchor="`b:${id}`" :summary="row ? `本处差异 ${row.members.length} 条` : '这一对没有差异'" data-testid="pair-evidence" />
    </header>
    <Section v-if="row" title="差异" :count="row.members.length" data-sec="pair.diff">
      <ul class="plain members">
        <li v-for="(m, i) in row.members" :key="`${m.kind}:${m.id}`">
          <button
            class="link"
            :class="{ cur: isSel(m.kind === 'relation' ? 'relation' : 'dep', m.id) }"
            @click="desk.select({ kind: m.kind === 'relation' ? 'relation' : 'dep', id: m.id })"
          >
            <span class="no">{{ i + 1 }}</span>
            <template v-if="m.kind === 'relation'">{{ relations.find(r => r.id === m.id)?.rel?.description?.slice(0, 40) ?? m.id }}</template>
            <template v-else>{{ depName(m.id) }}</template>
          </button>
          <span class="tag" :class="m.tone">{{ m.tag }}</span
          ><span v-if="m.alsoUndescribed" class="tag undescribed">未解释</span>
          <EvidenceLink :anchor="m.kind === 'relation' ? `r:${m.id}` : `d:${m.id}`" />
        </li>
      </ul>
    </Section>
    <Section title="交互" :count="relations.length" data-sec="pair.relations">
      <p v-if="!relations.length" class="muted">这一对之间没有交互（只有依赖）。</p>
      <ul class="plain">
        <li v-for="r in relations" :key="r.id" class="rel">
          <button class="link" @click="desk.select({ kind: 'relation', id: r.id })">
            <span v-if="r.rel" class="rel-chip" :class="`rel-${r.rel.type}`">{{ RELATION_TYPE_LABELS[r.rel.type] }}</span>
            {{ r.rel?.description?.slice(0, 48) ?? r.id }}
          </button>
          <span v-if="r.claim" class="verdict" :class="r.claim.verdict" :title="r.claim.reason ? UNJUDGED_TEXT[r.claim.reason] : undefined">{{
            verdictText(r.claim.verdict)
          }}</span>
          <EvidenceLink :anchor="`r:${r.id}`" />
          <p v-if="r.claim?.reason === 'ownership-conflict'" class="hint warn">{{ UNJUDGED_TEXT['ownership-conflict'] }}</p>
        </li>
      </ul>
    </Section>
    <Section v-if="deps.length" title="依赖" :count="deps.length" data-sec="pair.deps">
      <ul class="plain">
        <li v-for="d in deps" :key="d.key" class="rel">
          <button class="link" @click="desk.select({ kind: 'dep', id: d.key })">{{ depName(d.key) }}</button>
          <span v-if="d.violation" class="tag" :class="d.violation === 'known' ? 'known' : 'violation'"
            >违规{{ d.violation === 'known' ? '（已登记）' : '' }}</span
          >
          <span v-if="d.undescribed" class="tag undescribed">未解释</span>
          <span class="muted">承载链命中 {{ d.carries.length }} · 覆盖 {{ d.covers.length }}</span>
          <EvidenceLink :anchor="`d:${d.key}`" />
        </li>
      </ul>
    </Section>
  </div>
</template>

<style scoped>
.members li,
.rel {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  padding: 3px 0;
  font-size: 12.5px;
}

.link.cur {
  outline: 1.5px solid var(--text);
  border-radius: 4px;
  padding: 0 4px;
}

.no {
  color: var(--text-3);
  margin-right: 4px;
}

.tag,
.verdict {
  font-size: 11px;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--border);
  color: var(--text-2);
}

.tag.none,
.tag.violation,
.verdict.none {
  background: #fde8e6;
  border-color: #e5a39b;
  color: #b42318;
}

.tag.gap,
.verdict.partial {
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

.verdict.complete {
  border-color: #9fd3ae;
  color: #1f7a3a;
}

.verdict.unjudged {
  color: var(--text-3);
}

.hint {
  flex-basis: 100%;
  margin: 2px 0 0;
  font-size: 12px;
}

.hint.warn {
  color: var(--warning);
}
</style>
