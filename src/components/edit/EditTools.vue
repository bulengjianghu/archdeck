<script setup lang="ts">
/**
 * 草图的编辑工具（Q1、X56，ADR-0089）：草图挂在浏览的画布上后，旧草图画布的编辑能力（除位置外）都在这里——
 *   右键菜单：模块「加关系…」「合并为新模块…」「拆分…」「降级为…的子模块」「升级到上一层」「移入层…」（根草图）「进入下一层」「编辑字段…」「删除」；
 *   关系「编辑字段…」「删除关系」；空白「在这里新建模块」（在带上时进那条带）/「新建一层」（根层）。
 *   面板与页头的请求（sketchRequest）：合并、拆分、删除、加关系、＋ 模块 / ＋ 层。
 * 撤掉的（Q1）：双击新建、连线柄、框选多选——「加关系」改为右键菜单与面板两个入口，进同一个新建关系对话框（ConnectPopover）；
 * 合并从右键一个模块起，在选择框里勾同层的其余模块（议 5）。AI 回合中与设计锁定时一律只读，点了给原因。
 * 画布（GraphCanvas）只把右键事件转过来；这里不读布局以外的东西，命令都走 desk.edit。
 */
import { computed, ref, watch } from 'vue'
import { ROOT_MOUNT } from '@/model'
import { useDesk } from '@/state/inject'
import SketchMenu, { type MenuItem } from '../shared/SketchMenu.vue'
import PartsDialog from '../sketch/PartsDialog.vue'
import ConnectPopover from '../sketch/ConnectPopover.vue'
import ReferencePicker from '../sketch/ReferencePicker.vue'
import { sketchRequest } from '../sketch/actions'
import { useOpenProps } from '../shared/openProps'
import { ask } from './useEditDialog'
import { localStratum } from './editDrag'

const desk = useDesk()
const e = desk.edit
const openProps = useOpenProps()

const notice = ref('')
function notify(msg: string) {
  notice.value = msg
  setTimeout(() => notice.value === msg && (notice.value = ''), 4000)
}
const lockReason = () => (e.locked.value ? (e.aiBusy.value ? 'AI 回合中不能改：等这一轮说完，或先停止' : '这份设计已锁定，不能改') : null)
const guard = (): boolean => {
  const why = lockReason()
  if (why) notify(why)
  return !why
}

const mount = computed(() => e.mount.value ?? ROOT_MOUNT)
const root = computed(() => mount.value === ROOT_MOUNT)
const view = computed(() => desk.positioned.value?.view ?? null)
/** 本层画着的模块（模块、核心、单成员层的带即它本身） */
const levelModules = computed(() =>
  (view.value?.nodes ?? []).filter(n => n.role === 'module' || n.role === 'core' || (n.role === 'layer' && !n.id.startsWith('s:'))).map(n => n.moduleId),
)
/** 加关系的目标：本层模块与框外芯片（引用）、参与者 */
const relationTargets = computed(() => [
  ...new Set([
    ...(view.value?.nodes ?? []).filter(n => n.role !== 'more' && n.role !== 'shared' && !n.id.startsWith('s:')).map(n => n.moduleId),
    ...e.references.value.map(r => r.id),
  ]),
])
const nameOf = (id: string) => e.nameOf(id) ?? desk.index.value?.modules.get(id)?.name ?? desk.index.value?.actors.get(id)?.name ?? id
/** 当前层的父模块：根草图在根层时为空（新建的是层），在某一层上时为那一层；其余为挂载点 */
const levelParent = computed(() => {
  const lvl = desk.levelId.value
  if (!root.value) return mount.value
  return lvl && lvl !== desk.index.value?.rootId ? lvl : undefined
})

// ── 右键菜单 ──
const menu = ref<{ x: number; y: number; items: MenuItem[]; node?: string; relations?: string[]; band?: { parent?: string; stratum?: string } } | null>(null)

function nodeMenu(ev: MouseEvent, id: string) {
  ev.preventDefault()
  desk.select({ kind: 'module', id })
  const ro = !!lockReason()
  const local = levelModules.value.includes(id)
  const items: MenuItem[] = [{ key: 'connect', label: '加关系…', disabled: ro }]
  if (local) {
    items.push(
      { key: 'merge', label: '合并为新模块…', disabled: ro || levelModules.value.length < 2 },
      { key: 'split', label: '拆分…', disabled: ro },
      { key: 'demote', label: '降级为…的子模块', disabled: ro || levelModules.value.length < 2 },
      { key: 'promote', label: '升级到上一层', disabled: ro || (root.value && !levelParent.value) },
    )
    if (root.value && levelParent.value) items.push({ key: 'move-in', label: '移入层…', disabled: ro })
    items.push({ key: 'open', label: '进入下一层' })
  }
  items.push({ key: 'form', label: '编辑字段…' }, { key: 'remove', label: local ? '删除' : '删除（连同它的关系）', danger: true, disabled: ro })
  menu.value = { x: ev.clientX, y: ev.clientY, items, node: id }
}

function edgeMenu(ev: MouseEvent, relations: string[]) {
  ev.preventDefault()
  if (!relations.length) return
  const ro = !!lockReason()
  const n = relations.length
  menu.value = {
    x: ev.clientX,
    y: ev.clientY,
    relations,
    items: [
      ...(n > 1 ? [] : [{ key: 'form', label: '编辑字段…' }]),
      { key: 'remove-edge', label: n > 1 ? `删除这 ${n} 条关系` : '删除关系', danger: true, disabled: ro },
    ],
  }
  if (n === 1) desk.select({ kind: 'relation', id: relations[0] })
}

/** 空白处右键：在带上时「在这条带里新建模块」，根层「新建一层」，其余「在这里新建模块」 */
function paneMenu(ev: MouseEvent, band: { layerId: string; stratum: string } | null) {
  ev.preventDefault()
  const ro = !!lockReason()
  const atRoot = root.value && !levelParent.value
  if (atRoot) {
    const items: MenuItem[] = [{ key: 'create-layer', label: '新建一层', disabled: ro }]
    if (band) items.push({ key: 'create', label: `在「${nameOf(band.layerId)}」里新建模块`, disabled: ro })
    menu.value = { x: ev.clientX, y: ev.clientY, items, band: band ? { parent: band.layerId } : undefined }
    return
  }
  menu.value = {
    x: ev.clientX,
    y: ev.clientY,
    items: [{ key: 'create', label: band ? '在这条带里新建模块' : '在这里新建模块', disabled: ro }],
    band: { parent: levelParent.value, ...(band ? { stratum: localStratum(band.stratum) } : {}) },
  }
}

async function onMenu(key: string) {
  const m = menu.value!
  menu.value = null
  if (key === 'form') return openProps()
  if (key === 'open') {
    const r = drill(m.node!)
    if (r) notify(r)
    return
  }
  if (!guard()) return
  if (key === 'create-layer') return void (creating.value = { kind: 'layer' })
  if (key === 'create') return void (creating.value = { kind: 'module', parent: m.band?.parent ?? levelParent.value, stratum: m.band?.stratum })
  if (key === 'remove-edge') return void removeIds(m.relations ?? [])
  const id = m.node!
  if (key === 'remove') return void removeIds([id])
  if (key === 'connect') return startConnect(id)
  if (key === 'split') return void (parts.value = { kind: 'split', ids: [id] })
  if (key === 'merge')
    return void (picking.value = {
      kind: 'merge',
      from: id,
      multi: true,
      title: `和「${nameOf(id)}」合并：勾选同层的其余模块`,
      options: levelModules.value.filter(x => x !== id),
    })
  if (key === 'demote')
    return void (picking.value = { kind: 'demote', from: id, title: `把「${nameOf(id)}」降级为谁的子模块`, options: levelModules.value.filter(x => x !== id) })
  if (key === 'move-in') {
    const layers = desk.index.value?.childrenOf.get(desk.index.value.rootId) ?? []
    return void (picking.value = { kind: 'move-in', from: id, title: `把「${nameOf(id)}」移入哪一层`, options: layers.filter(l => l !== levelParent.value) })
  }
  if (key === 'promote') return report(e.promote(id))
}

const report = (r: { ok: boolean; reason?: string }) => {
  if (!r.ok) notify(r.reason ?? '做不成')
}

/** 进入下一层：挂在它身上的草图；根草图里的层是层次（层不是草图，层的子模块画在根草图里），直接换层；返回失败原因 */
function drill(id: string): string | null {
  if (root.value && desk.index.value?.childrenOf.get(desk.index.value.rootId)?.includes(id)) {
    desk.edit.viewLayer(id)
    return null
  }
  const r = e.openChild(id)
  return r.ok ? null : r.reason
}

// ── 选择框（合并的其余模块、降级的目标、移入的层、加关系的目标） ──
const picking = ref<{ kind: 'merge' | 'demote' | 'move-in' | 'connect'; from: string; title: string; options: string[]; multi?: boolean } | null>(null)
const chosen = ref<string[]>([])
watch(picking, () => (chosen.value = []))
function toggleChoice(id: string) {
  const p = picking.value!
  chosen.value = p.multi ? (chosen.value.includes(id) ? chosen.value.filter(x => x !== id) : [...chosen.value, id]) : [id]
}
function confirmPick() {
  const p = picking.value!
  const got = chosen.value
  if (!got.length) return
  picking.value = null
  if (p.kind === 'merge') parts.value = { kind: 'merge', ids: [p.from, ...got] }
  else if (p.kind === 'demote') report(e.demote(p.from, got[0]))
  else if (p.kind === 'move-in') report(e.moveIn(p.from, got[0]))
  else if (p.kind === 'connect') connecting.value = { from: p.from, to: got[0] }
}

// ── 加关系（Q1：取代连线柄） ──
const connecting = ref<{ from: string; to: string } | null>(null)
function startConnect(from: string, to?: string) {
  if (!guard()) return
  if (to) {
    if (to === from) return notify('关系不能连自己')
    connecting.value = { from, to }
    return
  }
  picking.value = { kind: 'connect', from, title: `从「${nameOf(from)}」加关系到`, options: relationTargets.value.filter(x => x !== from) }
}

// ── 合并、拆分（名称 + ID） ──
const parts = ref<{ kind: 'merge' | 'split'; ids: string[]; error?: string } | null>(null)
const partsPrefix = computed(() => (parts.value ? parentOf(parts.value.ids[0]) : ''))
const parentOf = (id: string) => (id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : '')
async function onParts(rows: { name: string; id: string }[]) {
  const p = parts.value!
  if (p.kind === 'split' && !(await confirmSplit(p.ids[0], rows))) return
  const r = p.kind === 'merge' ? e.merge(p.ids, rows[0].name, rows[0].id) : e.split(p.ids[0], rows)
  if (!r.ok) return void (parts.value = { ...p, error: r.reason })
  parts.value = null
  if (p.kind === 'merge') notify('已合并：来源成为新模块的子模块')
  else if (e.pending.value.length) notify(`已拆分：${e.pending.value.length} 条关系待重连`)
}
/** X7k：拆分前的二次确认——原模块的下一层草图随拆分删除 */
async function confirmSplit(id: string, rows: { name: string; id: string }[]): Promise<boolean> {
  const pv = e.previewSplit(id, rows)
  if ('rejected' in pv) {
    parts.value = { ...parts.value!, error: pv.rejected }
    return false
  }
  if (!pv.sketches.length) return true
  const lines = pv.sketches.map(x =>
    x.derived
      ? `它的下一层（当前版本里 ${x.modules} 个模块）不再挂在它身上：子模块的去向请在拆分前用升级 / 降级安排，或交给 AI 按职责分配`
      : `拆分会删除它的下一层草图 ${x.mount}.yaml（${x.modules} 个模块）`,
  )
  return ask({ title: `拆分「${nameOf(id)}」？`, lines, ok: '拆分', danger: true })
}

// ── 新建 ──
const creating = ref<{ kind: 'layer' | 'module' | 'band'; parent?: string; stratum?: string; error?: string } | null>(null)
const createPrefix = computed(() => (creating.value?.kind === 'module' ? (creating.value?.parent ?? '') : ''))
function create(rows: { name: string; id: string }[]) {
  const c = creating.value!
  const short = rows[0].id.trim()
  if (c.kind === 'band') {
    // 非根层的「＋ 层」：在当前层的父模块下声明一条带（ADR-0052，排在最后）；位置由引擎排
    const parent = c.parent ?? mount.value
    const r = e.edit({ op: 'addStratum', parent, name: rows[0].name, ...(short ? { id: short } : {}) })
    if (!r.ok) return void (creating.value = { ...c, error: r.reason })
    creating.value = null
    return
  }
  if (c.kind === 'layer') {
    const r = e.addModule(rows[0].name, short)
    if (!r.ok) return void (creating.value = { ...c, error: r.reason })
    creating.value = null
    return
  }
  const parent = c.parent ?? (root.value ? undefined : mount.value)
  if (!parent) return void (creating.value = { ...c, error: '根层新建的是层；层的子模块在那一层里新建' })
  const id = `${parent}.${short}`
  const ops = [
    { op: 'edit' as const, sketch: mount.value, edit: { op: 'addModule' as const, parent, name: rows[0].name, id } },
    ...(c.stratum ? [{ op: 'edit' as const, sketch: mount.value, edit: { op: 'setStratum' as const, id, stratum: c.stratum } }] : []),
  ]
  const r = short ? e.run(ops) : { ok: false as const, reason: 'ID 短名不能为空（X7c：中文名请填英文短名）' }
  if (!r.ok) return void (creating.value = { ...c, error: r.reason })
  creating.value = null
  desk.select({ kind: 'module', id })
}

// ── 删除（有级联时二次确认并列出） ──
async function removeIds(ids: string[]) {
  const pv = e.previewRemove(ids)
  if ('rejected' in pv) return notify(pv.rejected)
  const extra = pv.removed.filter(x => !ids.includes(x))
  if (extra.length || pv.sketches.length) {
    const lines = [...(extra.length ? [`一并删除：${extra.join('、')}`] : []), ...(pv.sketches.length ? [`连同下一层草图：${pv.sketches.join('、')}`] : [])]
    if (!(await ask({ title: `删除 ${ids.join('、')}？`, lines, ok: '删除', danger: true }))) return
  }
  report(e.remove(ids))
}

// ── 引用外部模块（页头工具） ──
const referencing = ref(false)

// 面板与页头的请求
watch(sketchRequest, r => {
  if (!r) return
  sketchRequest.value = null
  if (r.kind === 'create') {
    if (!guard()) return
    creating.value = root.value && !levelParent.value ? { kind: 'layer' } : { kind: 'module', parent: levelParent.value }
  } else if (r.kind === 'create-band') {
    if (guard()) creating.value = { kind: 'band', parent: levelParent.value ?? mount.value }
  } else if (r.kind === 'reference') {
    if (guard()) referencing.value = true
  } else if (r.kind === 'connect') startConnect(r.ids[0], r.to)
  else if (!guard()) return
  else if (r.kind === 'remove') void removeIds(r.ids)
  else if (r.kind === 'merge' && r.ids.length < 2)
    picking.value = {
      kind: 'merge',
      from: r.ids[0],
      multi: true,
      title: `和「${nameOf(r.ids[0])}」合并：勾选同层的其余模块`,
      options: levelModules.value.filter(x => x !== r.ids[0]),
    }
  else if (r.kind === 'merge' || r.kind === 'split') parts.value = { kind: r.kind, ids: r.ids }
})

// 改动清单、提议卡单击一个号（changes.focusItem）：在画布上选中它（模块优先，没有模块选第一条关系）；在别的张上先切过去
watch(
  () => e.changes.focus.value,
  f => {
    if (!f) return
    const it = e.changes.items.value.find(x => x.n === f.n)
    if (!it) return
    if (it.mount !== mount.value) e.openMount(it.mount)
    const m = it.modules[0]
    const r = it.relations[0]
    if (m) desk.select({ kind: 'module', id: m })
    else if (r) desk.select({ kind: 'relation', id: r })
  },
)

defineExpose({ nodeMenu, edgeMenu, paneMenu, drill, reference: () => guard() && (referencing.value = true), notify })
</script>

<template>
  <div class="edit-tools">
    <SketchMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @choose="onMenu" @close="menu = null" />
    <div v-if="picking" class="et-backdrop" @click.self="picking = null">
      <form class="et-pick" role="dialog" :aria-label="picking.title" data-testid="edit-pick" @submit.prevent="confirmPick" @keydown.esc.stop="picking = null">
        <h3>{{ picking.title }}</h3>
        <ul>
          <li v-for="id in picking.options" :key="id">
            <label>
              <input
                :type="picking.multi ? 'checkbox' : 'radio'"
                name="edit-pick"
                :value="id"
                :checked="chosen.includes(id)"
                :data-option="id"
                @change="toggleChoice(id)"
              />
              {{ nameOf(id) }} <span class="sub">{{ id }}</span>
            </label>
          </li>
          <li v-if="!picking.options.length" class="sub">本层没有可选的模块</li>
        </ul>
        <div class="et-actions">
          <button type="button" @click="picking = null">取消</button>
          <button type="submit" class="pri" data-testid="edit-pick-ok" :disabled="!chosen.length">确定</button>
        </div>
      </form>
    </div>
    <PartsDialog
      v-if="creating"
      :title="creating.kind === 'module' ? '新建模块' : creating.kind === 'band' ? '新建一条带（层）' : '新建层'"
      :prefix="createPrefix"
      ok="新建"
      :error="creating.error"
      @submit="create"
      @close="creating = null"
    />
    <PartsDialog
      v-if="parts?.kind === 'merge'"
      title="合并为新模块"
      :prefix="partsPrefix"
      ok="合并"
      :error="parts.error"
      :hint="`来源 ${parts.ids.map(nameOf).join('、')} 成为新模块的子模块`"
      @submit="onParts"
      @close="parts = null"
    />
    <PartsDialog
      v-if="parts?.kind === 'split'"
      :title="`拆分「${nameOf(parts.ids[0])}」`"
      :prefix="partsPrefix"
      :rows="2"
      extendable
      ok="拆分"
      :error="parts.error"
      @submit="onParts"
      @close="parts = null"
    />
    <ConnectPopover v-if="connecting" :from="connecting.from" :to="connecting.to" @close="connecting = null" @done="connecting = null" />
    <ReferencePicker v-if="referencing" @close="referencing = false" @notice="notify" />
    <div v-if="notice" class="et-notice" role="status" data-testid="edit-notice">{{ notice }}</div>
  </div>
</template>

<style scoped>
.et-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: rgba(28, 35, 48, 0.12);
  display: flex;
  align-items: center;
  justify-content: center;
}
.et-pick {
  background: #fff;
  border: 1px solid #dde1e7;
  border-radius: 8px;
  padding: 12px 14px;
  min-width: 300px;
  max-width: 420px;
  font-size: 12.5px;
  color: #1c2330;
  box-shadow: 0 6px 24px rgba(28, 35, 48, 0.16);
}
.et-pick h3 {
  margin: 0 0 8px;
  font-size: 13px;
}
.et-pick ul {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 320px;
  overflow: auto;
}
.et-pick li {
  padding: 3px 0;
}
.sub {
  color: #667080;
  font-size: 11px;
}
.et-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}
.et-actions button {
  border: 1px solid #dde1e7;
  background: #fff;
  border-radius: 7px;
  padding: 4px 10px;
  font-size: 12px;
  color: #4d5767;
  font-family: inherit;
}
.et-actions .pri {
  background: #2f6fe4;
  border-color: #2f6fe4;
  color: #fff;
}
.et-notice {
  position: absolute;
  left: 50%;
  bottom: 48px;
  transform: translateX(-50%);
  background: #1c2330;
  color: #fff;
  border-radius: 14px;
  padding: 5px 12px;
  font-size: 12px;
  z-index: 8;
  pointer-events: none;
}
</style>
