<script setup lang="ts">
/**
 * 对话里的机制图（DL-42，DA-6）：问答卡下与设计说明里共用。通过检查的图放进与图解同一机制的沙箱 iframe（explainerFrame：CSP、桥接脚本、引用按 EX-2 填），
 * 宽随资料区一列、高按 viewBox 比例，说明在图下；单击 data-arch——当前版本上同图解（revealModule，需要时换层次），草图里选中当前张的那个框。
 * 资料区不动（来源记为 'explainer'，选中的自动打开题解豁免，ADR-0061）。被拒的图（DL-41）只出「这张图没画出来」、原因与可展开的原文（DA-12）；
 * 对不上的 data-arch 当普通图形（不划掉、不可点）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDesk } from '@/state/inject'
import type { DiagramView, DialogueEntry } from '@/state/desk/dialogue'

type Anchor = DialogueEntry['anchor']
import { explainerSrcdoc, isExplainerMessage } from './explainerFrame'

/** anchor：这张图所在回答的锚点——给了且在设计的草图里时，图下给「存为图解」（EX-18，R1） */
const props = defineProps<{ view: DiagramView; anchor?: Anchor }>()
const desk = useDesk()
const frame = ref<HTMLIFrameElement | null>(null)

/** EX-18：存为图解——目标按锚点（框 / 设计图解）；写后给结果 */
const ex = desk.designExplainers
const canSave = computed(() => !!props.anchor && props.view.ok && ex.active.value)
const saveTarget = computed(() => (props.anchor ? ex.diagramTarget(props.anchor) : ''))
const saveNote = ref('')
async function saveAsExplainer() {
  const v = props.view
  if (!v.ok || !props.anchor) return
  const r = await ex.saveDiagram(v.svg, v.caption, props.anchor)
  saveNote.value = r.ok ? '已存为图解' : `没存成：${r.reasons.join('；')}`
}

/** iframe 文档：只有这张 SVG；颜色随宿主的明暗（SVG 里用 currentColor） */
const DOC_STYLE = `<style>:root{color-scheme:light dark}html,body{margin:0;background:transparent;color:CanvasText;font:13px/1.4 system-ui,sans-serif}svg{display:block;width:100%;height:auto;max-width:100%}</style>`
const srcdoc = computed(() =>
  props.view.ok
    ? explainerSrcdoc(
        `<!doctype html><html><head><meta charset="utf-8">${DOC_STYLE}</head><body>${props.view.svg}</body></html>`,
        props.view.refs,
        window.location.origin,
        { quiet: true },
      )
    : '',
)

function onMessage(e: MessageEvent) {
  if (!frame.value || e.source !== frame.value.contentWindow || !isExplainerMessage(e.data) || e.data.type !== 'arch:select') return
  const v = props.view
  const id = e.data.module
  if (!v.ok || !(id in v.refs)) return
  if (desk.edit.active.value) desk.select({ kind: 'module', id })
  else desk.revealModule(id)
}
onMounted(() => window.addEventListener('message', onMessage))
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<template>
  <figure v-if="view.ok" class="diagram" data-testid="diagram">
    <iframe
      ref="frame"
      class="frame"
      :style="{ aspectRatio: `1 / ${view.aspect}` }"
      :title="`机制图 · ${view.caption}`"
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      :srcdoc="srcdoc"
      data-testid="diagram-frame"
    />
    <figcaption data-testid="diagram-caption">
      {{ view.caption }}
      <template v-if="canSave">
        <span v-if="saveNote" class="save-note" data-testid="diagram-saved">· {{ saveNote }}</span>
        <button
          v-else
          class="save"
          data-testid="diagram-save-explainer"
          :title="`存为${saveTarget === '_design' ? '设计图解' : `「${ex.nameOf(saveTarget)}」的图解`}（设计里已有的会被替换）`"
          @click="saveAsExplainer"
        >
          存为图解 ›
        </button>
      </template>
    </figcaption>
  </figure>
  <div v-else class="diagram rejected" data-testid="diagram-rejected">
    这张图没画出来（{{ view.caption }}），文字照常：
    <ul>
      <li v-for="(r, n) in view.reasons" :key="n">{{ r }}</li>
    </ul>
    <!-- DA-12：被拒的原文可展开看 -->
    <details v-if="view.source" class="raw" data-testid="diagram-raw">
      <summary>看原文</summary>
      <pre>{{ view.source }}</pre>
    </details>
  </div>
</template>

<style scoped>
.diagram {
  margin: 6px 0 0;
}

.frame {
  display: block;
  width: 100%;
  max-width: 640px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  /* 与图解同：iframe 里的文档随宿主明暗（EX-3） */
  color-scheme: light dark;
}

figcaption {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-2);
}

.save {
  margin-left: 6px;
  padding: 0;
  border: none;
  background: none;
  color: var(--accent);
  font-size: 12px;
}

.save-note {
  color: var(--text-3);
}

.rejected {
  padding: 6px 8px;
  border: 1px dashed var(--warn, var(--border));
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-2);
}

.raw summary {
  cursor: pointer;
  color: var(--text-3);
}

.raw pre {
  max-height: 240px;
  overflow: auto;
  margin: 4px 0 0;
  padding: 6px;
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-all;
  background: var(--surface-2);
  border-radius: 4px;
}

.rejected ul {
  margin: 4px 0 0;
  padding-left: 18px;
}
</style>
