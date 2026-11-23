<script setup lang="ts">
/**
 * 草图检视器 · 模块（present.panel.sketch，F-41，X7c、X10、X11、T1 裁决 10；第二十四轮 R7 按节点族骨架重排，X40–X44、ADR-0071）。
 * 身份卡：名称大字原地改；ID 小字、前缀灰显、只改短名，改名影响（X7d，previewRename 的真实结果）贴在 ID 下；徽标（变更、血缘、角色、所在层）；动作一行。
 * 分组卡：职责（正文、自动长高；对内的原则只读附在下面）→ 归属（层、角色用分段按钮，封闭用开关）→ 代码（落点、ADR 用可增删芯片）→ 对外接口（一行一个、行内添加，实现者用芯片）。
 * 字段默认阅读样式、点击即输入，失焦或回车提交一步、值未变不提交（X7g）；模型层拒绝时原因贴在字段下、值回到提交前。
 */
import { computed, reactive, ref } from 'vue'
import type { ModuleDef, ModuleRole } from '@/model'
import { useDesk } from '@/state/inject'
import { CHANGE_BADGES } from '../labels'
import { requestSketch } from '../actions'
import { ask } from '../../edit/useEditDialog'
import InsGroup from './ins/InsGroup.vue'
import RdText from './ins/RdText.vue'
import SegPick from './ins/SegPick.vue'
import ChipEdit from './ins/ChipEdit.vue'
import { changeBadge } from './ins/badges'

const props = defineProps<{ module: ModuleDef }>()
const emit = defineEmits<{ note: [text: string] }>()
const desk = useDesk()
const e = desk.edit
const m = computed(() => props.module)
const prefix = computed(() => m.value.id.slice(0, m.value.id.lastIndexOf('.') + 1))
const shortOf = (id: string) => id.slice(id.lastIndexOf('.') + 1)

/** X41：每个字段自己的错误（贴在字段下）；提交成功清掉 */
const errs = reactive<Record<string, string>>({})
function report(field: string, r: { ok: boolean; reason?: string }) {
  errs[field] = r.ok ? '' : (r.reason ?? '')
  return r.ok
}
function act(r: { ok: boolean; reason?: string }) {
  emit('note', r.ok ? '' : (r.reason ?? ''))
}

const commitName = (v: string) => report('name', e.updateModule(m.value.id, { name: v }))

/** X7d：改 ID 的影响（输入时即时预览，提交前有影响要确认）：级联改名的后代、受影响的关系、随之改名的下一层草图文件、当前版本里的引用 */
const typing = ref(shortOf(m.value.id))
const impact = computed(() => {
  const v = typing.value.trim()
  if (!v || v === shortOf(m.value.id)) return null
  const r = e.previewRename(m.value.id, v)
  return 'impact' in r ? r.impact : null
})
type Impact = NonNullable<typeof impact.value>
const sketchFile = (mount: string) => `sketches/${mount}.yaml`
function impactLines(x: Impact): string[] {
  return [
    `级联改名的后代模块：${x.descendants} 个`,
    `受影响的关系：${x.relations} 条`,
    ...(x.sketches.length
      ? [`随之改名的下一层草图：${x.sketches.map(k => `${sketchFile(k.from)} → ${sketchFile(k.to)}${k.file ? '' : '（会话里推出的）'}`).join('、')}`]
      : []),
    `当前版本里引用旧 ID 的：${x.current} 处（交给 AI 后按新 ID 改写）`,
  ]
}
async function commitId(v: string) {
  const x = impact.value
  if (x?.significant) {
    const go = await ask({ title: `把「${m.value.id}」改为「${x.to}」？`, lines: impactLines(x), ok: '改 ID' })
    if (!go) {
      typing.value = shortOf(m.value.id)
      return false
    }
  }
  const ok = report('id', e.rename(m.value.id, v))
  if (!ok) typing.value = shortOf(m.value.id)
  return ok
}
const commitResp = (v: string) => report('resp', e.updateModule(m.value.id, { responsibility: v || undefined }))

// ── 代码：落点（目录级）与 ADR，可增删芯片 ──
const split = (s: string) =>
  s
    .split(/[,，\s]+/)
    .map(x => x.trim())
    .filter(Boolean)
const codeRefs = computed(() => m.value.codeRefs ?? [])
/** 目录级（议，外部评审 D1）：看起来指向单个文件（有扩展名、不以 / 或 ** 结尾）的芯片变警示色、提示一句（照收） */
const fileLike = computed(() => codeRefs.value.filter(x => /\.[a-z0-9]+$/i.test(x) && !x.endsWith('**')))
const setCode = (list: string[]) => report('code', e.updateModule(m.value.id, { codeRefs: list.length ? list : undefined }))
const addCode = (text: string) => setCode([...new Set([...codeRefs.value, ...split(text)])])
const removeCode = (x: string) => void setCode(codeRefs.value.filter(y => y !== x))
/** E9：相关决策——ADR 编号（整数；写 ADR-0025、0025 也认），不是正整数的贴在字段下、不提交 */
const adrs = computed(() => (m.value.adrs ?? []).map(String))
const showAdr = (x: string) => `ADR-${x.padStart(4, '0')}`
function addAdrs(text: string): boolean {
  const parts = split(text).map(x => x.replace(/^ADR-?/i, ''))
  const bad = parts.filter(x => !/^\d+$/.test(x) || Number(x) < 1)
  if (bad.length) {
    errs.adrs = `ADR 编号要写正整数：${bad.join('、')}`
    return false
  }
  const now = [...new Set([...(m.value.adrs ?? []), ...parts.map(Number)])]
  if (now.join(',') === (m.value.adrs ?? []).join(',')) {
    errs.adrs = ''
    return true
  }
  return report('adrs', e.updateModule(m.value.id, { adrs: now }))
}
const removeAdr = (x: string) => {
  const now = (m.value.adrs ?? []).filter(n => String(n) !== x)
  report('adrs', e.updateModule(m.value.id, { adrs: now.length ? now : undefined }))
}

// ── 归属：层、角色、封闭 ──
const closed = computed(() => !!e.sketch.value?.closed?.includes(m.value.id))
/** SK-22（ADR-0027）：角色属对外的一面，写在本张草图；「普通」即不写 */
const ROLE_OPTIONS: { value: '' | ModuleRole; label: string; title?: string }[] = [
  { value: '', label: '普通' },
  { value: 'core', label: '核心' },
  { value: 'shared', label: '共用件' },
  { value: 'bus', label: '总线', title: '事件总线（共用件）' },
]
const roleLabel = computed(() => ROLE_OPTIONS.find(o => o.value === (m.value.role ?? ''))?.label ?? '普通')
const setRole = (v: string) => report('role', e.updateModule(m.value.id, { role: (v || undefined) as ModuleRole | undefined }))
const setClosed = (v: boolean) => report('closed', e.edit({ op: 'setClosed', id: m.value.id, closed: v }))
/** DL-44：所在层（父模块在本张声明了分层时）——写进该层的成员 */
const layers = computed(() => e.layersOf(m.value.id))
const stratumHints = computed(() => {
  const l = layers.value
  const list = l ? (e.sketch.value?.strata?.[l.parent] ?? []) : []
  return Object.fromEntries(list.map(x => [x.id, x.admits ?? x.asks ?? '']))
})
const layerOptions = computed(() => (layers.value?.layers ?? []).map(x => ({ value: x.id, label: x.name, title: stratumHints.value[x.id] || undefined })))
const layerName = computed(() => layers.value?.layers.find(x => x.id === layers.value?.current)?.name ?? null)
const setStratum = (v: string) => v && report('stratum', e.edit({ op: 'setStratum', id: m.value.id, stratum: v }))
const placeSummary = computed(() => [layerName.value, roleLabel.value, closed.value ? '封闭' : '不封闭'].filter(Boolean).join(' · '))

// ── 来历：变更、血缘、原则（只读，进徽标与职责组）──
const change = computed(() => changeBadge(e, 'module', m.value.id))
const lineage = computed(() => e.lineageOf(m.value.id))
const from = computed(() => (m.value.from ?? []).filter(x => x !== m.value.id))
const lineageText = computed(() => {
  if (!from.value.length && !lineage.value) return ''
  const kind = lineage.value ? CHANGE_BADGES[lineage.value].title.replace(/（.*）/, '') : ''
  const src = from.value.map(x => e.nameOf(x) ?? x).join('、')
  return [kind, src && `来自 ${src}`].filter(Boolean).join(' · ')
})
const lineageTitle = computed(() => (from.value.length ? `血缘：来自 ${from.value.join('、')}` : '血缘'))
const principle = computed(() => e.principleOf(m.value.id))

// ── 对外接口（X10）──
const ifaces = computed(() => e.lookup.interfaces(m.value.id))
const newIf = ref('')
function addIf() {
  const v = newIf.value.trim()
  if (v && report('ifaces', e.edit({ op: 'addInterface', owner: m.value.id, name: v }))) newIf.value = ''
}
const removeIf = (id: string) => report('ifaces', e.edit({ op: 'removeInterface', id }))
// ── X24：端口的实现者（写进接口的 implementedBy；画布上从模块拖线到端口记号同此）──
/** 候选：本层模块与引用节点，除了定义模块自己 */
const implCandidates = computed(() => [...e.sheetModules.value, ...e.references.value].filter(n => n.id !== m.value.id))
const picking = ref<string | null>(null)
function implement(iface: string, module: string, remove = false) {
  if (module) report('ifaces', e.edit({ op: 'implement', interface: iface, module, ...(remove ? { remove } : {}) }))
  picking.value = null
}
</script>

<template>
  <div class="ins" data-testid="sketch-module-form">
    <!-- 身份卡 -->
    <div class="ins-card ins-id">
      <RdText :value="m.name ?? ''" :commit="commitName" name="module-name" size="title" required label="名称" placeholder="（未命名）" :error="errs.name" />
      <span v-if="errs.name" class="ferr">{{ errs.name }}</span>
      <span class="idline" title="ID：前缀固定，只改短名；唯一">
        <span class="pre">{{ prefix }}</span>
        <RdText :value="shortOf(m.id)" :commit="commitId" name="module-id" size="inline" required label="ID 短名" :error="errs.id" @input="typing = $event" />
      </span>
      <span v-if="errs.id" class="ferr">{{ errs.id }}</span>
      <span v-if="impact?.significant" class="impact" data-testid="rename-impact">
        <template v-for="line in impactLines(impact)" :key="line">{{ line }}<br /></template>
      </span>
      <div class="badges">
        <span v-if="change" class="chip" :class="change.kind === 'added' ? 'ok' : 'warn'" :title="`相对当前版本：${change.title}`">{{ change.text }}</span>
        <span v-if="lineageText" class="chip" :title="lineageTitle" data-testid="module-lineage">{{ lineageText }}</span>
        <span v-if="m.role" class="chip accent">{{ roleLabel }}</span>
        <span v-if="layerName" class="chip">层 · {{ layerName }}</span>
      </div>
      <div class="acts">
        <button type="button" class="btn" @click="act(e.openChild(m.id))">进入下一层 →</button>
        <!-- Q1（ADR-0089）：撤掉连线柄后「加关系」的面板入口——选目标后进同一个新建关系对话框 -->
        <button type="button" class="btn" data-testid="panel-connect" @click="requestSketch({ kind: 'connect', ids: [m.id] })">加关系…</button>
        <button type="button" class="btn" @click="requestSketch({ kind: 'split', ids: [m.id] })">拆分…</button>
        <button type="button" class="btn danger" @click="requestSketch({ kind: 'remove', ids: [m.id] })">删除</button>
      </div>
    </div>

    <InsGroup title="职责" group="resp" :summary="m.responsibility ? '' : '未填'">
      <RdText
        :value="m.responsibility ?? ''"
        :commit="commitResp"
        name="module-responsibility"
        multiline
        label="职责"
        placeholder="它对外负责什么、不负责什么（对外的一面，属本张）"
        :error="errs.resp"
      />
      <span v-if="errs.resp" class="ferr">{{ errs.resp }}</span>
      <div v-if="principle" class="field">
        <span class="lab" title="对内的原则：属挂在它身上的下一层草图，在那一张里改">原则</span>
        <div class="val">
          <p class="ro-text">{{ principle.text }}</p>
          <span v-if="principle.from === 'current'" class="hint">取自当前版本</span>
        </div>
      </div>
    </InsGroup>

    <InsGroup title="归属" group="place" :summary="placeSummary">
      <div class="field">
        <span
          class="lab"
          :title="layers ? `「${e.nameOf(layers.parent) ?? layers.parent}」在本张声明的分层，从中选一层` : '父模块在本张声明了分层时，从中选一层'"
          >层</span
        >
        <div class="val">
          <template v-if="layers">
            <SegPick :options="layerOptions" :value="layers.current" name="module-stratum" label="层" @pick="setStratum" />
            <span v-if="!layers.current" class="fwarn">还没指定——认可前要指定</span>
            <span v-else-if="stratumHints[layers.current]" class="hint">判定问：{{ stratumHints[layers.current] }}</span>
          </template>
          <span v-else class="ro-line">「{{ e.nameOf(prefix.slice(0, -1)) ?? '父模块' }}」没有声明分层</span>
          <span v-if="errs.stratum" class="ferr">{{ errs.stratum }}</span>
        </div>
      </div>
      <div class="field">
        <span class="lab" title="对外的一面，写在本张草图；普通即不写">角色</span>
        <div class="val">
          <SegPick :options="ROLE_OPTIONS" :value="m.role ?? ''" name="module-role" label="角色" @pick="setRole" />
          <span v-if="errs.role" class="ferr">{{ errs.role }}</span>
        </div>
      </div>
      <div class="field">
        <span class="lab" title="封闭：直接子模块必须与下一层草图相等">封闭</span>
        <div class="val">
          <button type="button" class="sw" :class="{ on: closed }" role="switch" :aria-checked="closed" data-name="module-closed" @click="setClosed(!closed)">
            <span class="knob" /><span>{{ closed ? '封闭' : '不封闭' }}</span>
          </button>
          <span v-if="errs.closed" class="ferr">{{ errs.closed }}</span>
        </div>
      </div>
    </InsGroup>

    <InsGroup
      title="代码"
      group="code"
      :summary="
        codeRefs.length || adrs.length
          ? [codeRefs.length && `${codeRefs.length} 处`, adrs.length && `${adrs.length} 个 ADR`].filter(Boolean).join(' · ')
          : '未填'
      "
    >
      <div class="field">
        <span class="lab" title="目录级代码落点（如 src/state/desk/**）；细到文件由 AI 补">落点</span>
        <div class="val">
          <ChipEdit :items="codeRefs" :add="addCode" :remove="removeCode" :warn="fileLike" name="module-code" placeholder="＋ 目录" label="代码落点" />
          <span v-if="fileLike.length" class="fwarn">像是文件：{{ fileLike.join('、') }}——草图只写目录级，细到文件由 AI 补</span>
          <span v-if="errs.code" class="ferr">{{ errs.code }}</span>
        </div>
      </div>
      <div class="field">
        <span class="lab" title="相关决策：ADR 编号，写 25 或 ADR-0025 都认">ADR</span>
        <div class="val">
          <ChipEdit :items="adrs" :add="addAdrs" :remove="removeAdr" :show="showAdr" name="module-adrs" placeholder="＋ 编号" label="相关决策" />
          <span v-if="errs.adrs" class="ferr" data-testid="adrs-error">{{ errs.adrs }}</span>
        </div>
      </div>
    </InsGroup>

    <InsGroup title="对外接口" group="ifaces" :summary="ifaces.length ? `${ifaces.length} 个` : '没有'">
      <ul class="rows">
        <li v-for="x in ifaces" :key="x.id" :data-interface="x.id">
          <div class="row1">
            <strong>{{ x.name }}</strong
            ><code class="id">{{ x.id }}</code>
            <button type="button" class="rm" :title="`删除接口 ${x.id}`" :aria-label="`删除接口 ${x.id}`" @click="removeIf(x.id)">✕</button>
          </div>
          <div class="impl">
            实现者
            <span v-for="im in x.implementedBy ?? []" :key="im" class="chip"
              >{{ e.nameOf(im) ?? im }}<button type="button" class="x" :aria-label="`撤销 ${im} 的实现声明`" @click="implement(x.id, im, true)">✕</button></span
            >
            <button
              type="button"
              class="chip add"
              :aria-expanded="picking === x.id"
              :aria-label="`为 ${x.name} 加实现者`"
              @click="picking = picking === x.id ? null : x.id"
            >
              ＋
            </button>
          </div>
          <div v-if="picking === x.id" class="chips" data-testid="implementer-pick">
            <button
              v-for="c in implCandidates.filter(c => !(x.implementedBy ?? []).includes(c.id))"
              :key="c.id"
              type="button"
              class="chip toggle"
              :title="c.id"
              @click="implement(x.id, c.id)"
            >
              {{ c.name }}
            </button>
            <span v-if="!implCandidates.length" class="hint">本张没有别的模块</span>
          </div>
        </li>
      </ul>
      <div class="add-row">
        <span class="plus">＋</span>
        <input v-model="newIf" name="interface-name" placeholder="接口名，回车添加" aria-label="新接口名" @keydown.enter.prevent="addIf" />
      </div>
      <span v-if="errs.ifaces" class="ferr">{{ errs.ifaces }}</span>
    </InsGroup>
  </div>
</template>
