<script setup lang="ts">
/**
 * 「核对」里的对照清单（V24，ADR-0087；原型 2 号⑦、12 号⑧）：本层差异按处列出（新的在前、已登记的在后），每处写两端与差异条数；
 * 当前一处展开成成员、当前成员深色描边。单击一处停在那里（b:），单击成员选中它（r: / d:）。出自 facts.contrast（四处同源）。
 * 第二十八轮批 4（ADR-0096 决策 6、7，H4）：首层只用四类人话（缺代码依据 / 没写进描述 / 违反规则 / 暂时核不了），技术细分在悬停与「依据 ›」；
 * 当前一处写「本处另有 k 条暂时核不了」（不计入成员）、对应的核对件（PlaceTodos）与「这对模块的全部代码联系 ›」（切到只看依赖，主语不变）。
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
const tally = (r: ContrastRow) => r.classes.map(x => ({ t: `${x.label} ${x.count}`, c: x.cls }))
const isSel = (kind: string, id: string) => desk.selection.value?.kind === kind && desk.selection.value.id === id
import EvidenceLink from './EvidenceLink.vue'
import PlaceTodos from './PlaceTodos.vue'
import { UNJUDGED_HINT } from './contrastRows'
</script>

<template>
  <section v-if="c" class="contrast-places" data-testid="contrast-places" :data-places="rows.length">
    <h3>
      本层差异 {{ c.counts.places }} 处（成员 {{ c.counts.members }} 条）<span v-if="c.counts.unjudged" class="muted" :title="UNJUDGED_HINT"
        >· 另有 {{ c.counts.unjudged }} 条暂时核不了，不计入</span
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
            <span class="tag" :class="m.tone" :title="m.detail">{{ m.tag }}</span
            ><span v-if="m.alsoUndescribed" class="tag undescribed" title="这条依赖同时没写进描述">也没写进描述</span>
            <EvidenceLink :anchor="m.kind === 'relation' ? `r:${m.id}` : `d:${m.id}`" />
          </li>
        </ul>
        <div v-if="cur.place === i" class="place-foot">
          <p v-if="r.unjudged" class="muted" data-testid="place-unjudged" :title="UNJUDGED_HINT">
            本处另有 {{ r.unjudged }} 条暂时核不了（不计入成员，不算待修）
          </p>
          <PlaceTodos :place="r.key" />
          <button type="button" class="link" data-testid="place-all-deps" @click="desk.code.open('fact')">这对模块的全部代码联系 ›</button>
        </div>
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

.place-foot {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin: 2px 0 6px 22px;
  font-size: 12px;
}

.place-foot p {
  margin: 0;
}

.place-foot .link {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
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
.tag.unproven,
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
.tag.unjudged {
  color: var(--text-2);
}
</style>
