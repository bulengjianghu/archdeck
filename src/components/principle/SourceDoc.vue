<script setup lang="ts">
/**
 * 资料标签「来源 · ADR-0019」（第二十九轮 ⑰ ⑱；AN-7、ADR-0101）：只读的来源文档按段看抽出的结论。
 * 每个锚定段落一块：标题路径、段落原文、抽出的结论（版本、状态）；段落改过（drift）标「来源改过，待复核」并给依据。
 * 悬停一段：它抽出的结论的落点在地图上亮外光晕（不改主语）。「占满阅读 ⤢」= 视图区占满（fill: view，Esc / 再点恢复，⑱）。
 * 来源不在界面上改；结论要变走设计。内容与 `arch anchor check --doc` / `arch anchor locate` 同源。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import type { DocRef } from '@/state/useDeskState'
import type { Selection } from '@/state/transition/types'
import { conclusionLabel } from '@/state/desk/browse/principles'
import { docTitle } from '../dock/docKinds'
import './principle.css'

const props = defineProps<{ doc: DocRef }>()
const desk = useDesk()
const P = desk.principles
const path = computed(() => (props.doc as { doc: string }).doc)
const check = computed(() => P.anchors(path.value))
const rows = computed(() => (check.value.status === 'ok' ? check.value.value.anchors.filter(a => a.anchor.startsWith(`sd:${path.value}`)) : []))
/** 同一段可能抽出多条结论（或给目标、原则作出处）：按锚点合并；原文由锚点检查直接带出 */
interface Para {
  anchor: string
  text: string | null
  owners: string[]
  drift: boolean
  todo?: string
}
const paras = computed<Para[]>(() => {
  const m = new Map<string, Para>()
  for (const r of rows.value) {
    const e = m.get(r.anchor) ?? { anchor: r.anchor, text: r.paragraph?.text ?? null, owners: [], drift: false }
    if (!e.owners.includes(r.owner)) e.owners.push(r.owner)
    if (r.status === 'drift' || r.status === 'missing') e.drift = true
    if (r.todo) e.todo ??= r.todo
    m.set(r.anchor, e)
  }
  return [...m.values()]
})
const headOf = (anchor: string) => {
  const h = anchor.replace(/^[^#]*#?/, '')
  const [title, para] = h.split('~')
  return `${title}${para ? ` · 第 ${para} 段` : ''}`
}
const total = computed(() => new Set(rows.value.map(r => r.owner).filter(o => o.startsWith('cl:'))).size)
const STATUS: Record<string, string> = { current: '现行', target: '目标', 'old-version': '已修订', superseded: '已取代' }
const KIND: Record<string, string> = { cl: '抽出', pr: '原则', go: '目标' }
const ownerOf = (o: string) => {
  const [k, ...rest] = o.split(':')
  const id = rest.join(':')
  const c = k === 'cl' ? P.conclusionById.value.get(id) : undefined
  return {
    kind: KIND[k] ?? k,
    sel: (k === 'cl' ? { kind: 'conclusion', id } : k === 'pr' ? { kind: 'principle', id } : { kind: 'goal', id }) as Selection,
    label: k === 'cl' ? conclusionLabel(id, c?.label) : id,
    name: P.nameOf(id),
    note: c ? [c.version > 1 ? `第 ${c.version} 版` : '', c.status !== 'current' ? STATUS[c.status] : ''].filter(Boolean).join(' · ') : '',
  }
}

/** 悬停的段落；它的结论往下追的模块（读取是异步的，所以按计算属性跟上） */
const hovered = ref<string | null>(null)
const hoverMods = computed(() => {
  const para = paras.value.find(x => x.anchor === hovered.value)
  if (!para) return null
  return [
    ...new Set(
      para.owners.flatMap(o => {
        const d = P.traceDown(o)
        return d.status === 'ok' ? d.value.modules.map(m => m.id) : []
      }),
    ),
  ]
})
watch(hoverMods, mods => {
  if (!mods) return P.setHover(null)
  P.setHover({ modules: mods, pill: `悬停段落的结论落在：${mods.map(m => desk.index.value?.modules.get(m)?.name ?? m).join(' · ') || '—'}` })
})
const hover = (anchor: string | null) => (hovered.value = anchor)
onBeforeUnmount(() => P.setHover(null))
watch(path, () => (hovered.value = null))
const wide = computed(() => desk.workspace.state.value.fill === 'view')
const toggleWide = () => desk.workspace.setFill(wide.value ? 'none' : 'view')
const openRaw = () => desk.workspace.open({ kind: 'source', path: path.value })
</script>

<template>
  <div class="pp body source-doc" :class="{ wide }" data-testid="source-doc" :data-doc="path" style="gap: 10px">
    <div class="row" style="justify-content: space-between; gap: 8px">
      <p class="subt" style="margin: 0">
        {{ docTitle(path) }} · 来源 · 只读<template v-if="check.status === 'ok'"> · 抽出 {{ total }} 条结论</template>
      </p>
      <span class="row" style="gap: 12px">
        <button class="link" data-testid="source-raw" @click="openRaw">原文 ›</button>
        <button class="link" data-testid="source-wide" :aria-pressed="wide" @click="toggleWide">{{ wide ? '退出占满' : '占满阅读 ⤢' }}</button>
      </span>
    </div>
    <p v-if="check.status === 'loading'" class="empty">正在读锚点…</p>
    <p v-else-if="check.status !== 'ok'" class="empty">还没有锚点检查的结果</p>
    <p v-else-if="!paras.length" class="empty">这篇还没有抽出结论</p>
    <div v-else class="paras" @mouseleave="hover(null)">
      <div v-for="p in paras" :key="p.anchor" class="para" :class="{ drift: p.drift }" :data-anchor="p.anchor" @mouseenter="hover(p.anchor)">
        <h4>{{ headOf(p.anchor) }}</h4>
        <p v-if="p.text" class="txt">{{ p.text }}</p>
        <div v-for="o in p.owners.map(ownerOf)" :key="o.label" class="li">
          <span class="k"
            ><span class="tg">{{ o.kind }}</span></span
          >
          <button class="link" style="text-align: left; color: var(--text); font-size: 12px" @click="desk.select(o.sel)">
            {{ o.label }} {{ o.name }}<span v-if="o.note" class="mut"> · {{ o.note }}</span>
          </button>
        </div>
        <p v-if="p.drift" class="warn">
          ⚠ 来源改过，挂在这段的结论待复核<template v-if="p.todo"> · <button class="link" @click="desk.basis.open(p.todo)">依据 ›</button></template>
        </p>
      </div>
    </div>
    <p class="mut" style="margin: 0">来源文档不在界面上改；结论要变，走设计（修订或取代），原文留作历史。段落改过会按指纹标出，挂在上面的结论进核对。</p>
  </div>
</template>

<style scoped>
.para {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.para:hover {
  box-shadow: 0 0 0 3px #fde68a;
}

.para.drift {
  border-color: #e9c98a;
}

.para h4 {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--text-2);
}

.txt {
  margin: 0 0 6px;
  font-size: 12.5px;
  line-height: 1.6;
}

.warn {
  margin: 6px 0 0;
  font-size: 12px;
  color: #8a5608;
}

.paras {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.source-doc.wide .txt {
  font-size: 14px;
  max-width: 68ch;
}
</style>
