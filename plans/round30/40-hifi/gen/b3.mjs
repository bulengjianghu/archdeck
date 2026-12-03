import { page, bands, wires, actors, GREY } from './shell.mjs';
import { designSide, sketchStage } from './b2.mjs';
import fs from 'fs';
const OUT = process.argv[2];

// ---------- Files
const row = (ind, name, n, own, mark = '', sel = false) => `      <button class="ti${sel ? ' sel' : ''}" style="padding-left:${8 + ind * 14}px;min-height:28px;font-size:12.5px"><span class="nm" style="flex:1">${name}</span><span class="mut" style="font-size:11.5px;width:34px;text-align:right">${n}</span><span class="mut" style="font-size:11.5px;width:64px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${own}</span><span style="width:34px;text-align:right;font-size:11px;color:#8A5608">${mark}</span></button>`;
fs.writeFileSync(OUT + '/Files.dc.html', page({
  title: '文件页', rail: '文件',
  side: `<div class="pg"><b>文件</b><button class="btn ghost" style="height:24px">筛选 ▾</button></div>
    <div style="padding:0 16px 10px">
      <div style="font-size:13px;font-weight:600">651 个文件在描述范围内</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><span class="tg g">✓ 全部已归属</span><span class="tg">冲突 0</span><span class="tg w">超长 39 · &gt;500 行</span></div>
      <p class="mut" style="margin:6px 0 0;font-size:12px">另有 1271 个不在描述范围 <a href="#">见底部 ›</a></p>
    </div>
    <div style="display:flex;padding:4px 16px;font-size:11px;color:#6B7585;border-top:1px solid #EEF0F3;border-bottom:1px solid #EEF0F3"><span style="flex:1">名称</span><span style="width:34px;text-align:right">文件</span><span style="width:64px;padding-left:4px">归属</span><span style="width:34px;text-align:right">标记</span></div>
    <div class="tree" style="overflow:auto;flex:1;padding-top:4px">
${row(0, '▸ schema', 1, '类型与 Schema')}
${row(0, '▸ scripts', 61, '多个模块', '长 3')}
${row(0, '▸ skills', 4, 'agent 接口')}
${row(0, '▾ src', 542, '多个模块', '长 31')}
${row(1, '▸ components', 288, '呈现层', '长 7')}
${row(1, '▸ integration', 3, '类型与 Schema')}
${row(1, '▸ layout', 28, 'Layout', '长 5')}
${row(1, '▾ model', 154, '模型层', '长 13')}
${row(2, 'index.ts', '264 行', '模型层', '', true)}
${row(2, '<span class="mut">… 其余 153 个</span>', '', '')}
${row(1, '▸ state', 66, '视图状态层', '长 6')}
${row(1, '▸ 根文件 3 个', 3, '应用外壳')}
${row(0, '▸ vite', 39, '接入层', '长 5')}
${row(0, '▸ 根目录 4 个', 4, '多个模块')}
      <div style="margin-top:8px;padding:8px;border-top:1px solid #EEF0F3;font-size:12px;color:#6B7585;line-height:1.55">▸ 不在描述范围 · 1271 个<br>docs 119 · e2e 50 · model 295 · tests 794 · 根目录配置 13<br><a href="#">原则引用的文档 → 原则页 ›</a></div>
    </div>`,
  crumb: '根层：h5p-arch-desk',
  stage: [wires({ grey: GREY }), actors({ arch: 'opacity:.45', ai: 'opacity:.45' }),
    bands({ present: { band: 'opacity:.45' }, state: { band: 'opacity:.45' }, access: { band: 'opacity:.45' }, model: { band: 'border-color:#2F6FE4;background:#E6EEFC;box-shadow:0 0 0 3px #FDE68A', hd: 'color:#1E4FB0', note: '属于这里 · 已高亮' } }),
    `      <div class="legend"><span>单击文件 = 选中文件；所属模块在图上高亮</span></div>`].join('\n'),
  subj: 'index.ts <span class="gid">src/model/index.ts</span>', kind: '文件 · 264 行', chip: 'src/model/index.ts',
  tabs: ['描述', '源码', '核对'],
  body: `      <div class="sec"><h4>是什么</h4>
        <p class="lead">模型层的对外入口：外部只能从这里用模型层。</p>
        <p style="margin-top:6px;font-size:12.5px">属于 <a href="#">模型层 ›</a> <span class="mut">· 已在画布上高亮</span></p>
      </div>
      <div class="sec"><h4>对外给什么</h4>
        <div class="lst">
          <div class="r"><span><span class="mono">loadModel</span>：串起加载 → 校验 → 建索引，汇总问题</span><span class="k"></span></div>
          <div class="r"><span>其余按层再导出（契约、描述、解释、交付），自己不含知识</span><span class="k"></span></div>
        </div>
        <p style="margin-top:4px"><a href="#">全部导出 ▸</a></p>
      </div>
      <div class="sec"><h4>谁在用</h4>
        <p style="font-size:12.5px">约 216 个文件直接引用：呈现层 115 · 视图状态层 54 · 接入层 47</p>
        <p class="mut" style="font-size:12px;margin-top:2px">对入口文件来说，这就是模型层的影响面</p>
      </div>
      <div class="src">去哪看 <a href="#">源码预览 ›</a><a href="#">最近的提交 ›</a></div>`,
}));

// ---------- Changes
fs.writeFileSync(OUT + '/Changes.dc.html', page({
  title: '改动页', rail: '设计', side: designSide(true),
  crumb: '视图状态层 › DeskState › 编辑中的草图', headExtra: '<span class="tg w">草图 · DeskState设计尝试</span>',
  stage: sketchStage(),
  subj: 'DeskState设计尝试', kind: '设计 · 起草中', tabs: ['描述', '改动 <span class="cnt">23</span>', '核对'], tabOn: '改动',
  body: `      <div class="seg" role="group" aria-label="比较对象" style="align-self:stretch;display:flex"><button style="flex:1">我改了什么 · 相对基线</button><button class="on" style="flex:1">实现还差什么 · 相对当前版本</button></div>
      <div class="sec"><h4>改了什么</h4><p style="font-size:12.5px">还没有改动：草图和基线相同</p></div>
      <div class="sec"><h4>认可前要处理 23 处 <span style="font-weight:400">· 等你定 23 · 智能体在改 0</span></h4>
        <div class="vis" style="border:1px solid #EBCB91;background:#FDF3E1;color:#5C3D06">23 处都是同一个原因：<b>当前版本后来改了这一块</b>（基线落后 583 个提交），而草图还是旧样子。<br><a href="#">让智能体把草图对齐到当前版本 ›</a></div>
        <p class="mut" style="font-size:12px;margin-top:4px">原清单 31 项：8 条「校验」和「基线之后已变」是同一批关系，并进对应的那一处，标「接不上」</p>
      </div>
      <div class="sec"><h4>当前版本已去掉的模块 <span style="font-weight:400">· 3</span></h4>
        <p style="font-size:12.5px">AI 回合与撤回 · 对话会话 · 编辑会话 <span class="tg w">草图里还在</span></p>
      </div>
      <div class="sec"><h4>当前版本已去掉、草图还在的关系 <span style="font-weight:400">· 15</span></h4>
        <div class="lst">
          <div class="r"><span>AI 回合与撤回 → 确认、编辑会话、草图寻址、引用节点清理、草图布局 <span class="tg b">接不上</span>、草图核验</span><span class="k">6</span></div>
          <div class="r"><span>编辑操作 → 编辑会话、dispatch 与操作 <span class="tg b">接不上</span>、草图布局 <span class="tg b">接不上</span></span><span class="k">3</span></div>
          <div class="r"><span>编辑会话的派生 → 编辑会话、草图布局 <span class="tg b">接不上</span></span><span class="k">2</span></div>
          <div class="r"><span>其余 4 对 <a href="#">展开 ▸</a></span><span class="k">4</span></div>
        </div>
      </div>
      <div class="sec"><h4>两边写法不同的关系 <span style="font-weight:400">· 5</span></h4>
        <div class="grp">
          <div class="it"><b>→ 编辑操作 <span class="mut" style="font-weight:400">起点</span></b><span>当前：编辑层　草图：画布与手势 <span class="tg b">接不上</span></span><span>当前：面包屑　草图：身份区</span></div>
          <div class="it"><b>→ 改动项与恢复操作 <span class="mut" style="font-weight:400">起点</span></b><span>当前：编辑操作　草图：AI 回合与撤回</span></div>
          <div class="it"><span>对话会话 → 对话的模型；草图写回同步 → 草图写回 <span class="tg b">接不上</span> · 2</span><span class="mut">两边显示的名称一样，差别不在名称上 <a href="#">依据 ›</a></span></div>
        </div>
        <p class="mut" style="font-size:12px;margin-top:4px">单击一行 = 在图上定位；「依据」「复制引用」在悬停</p>
      </div>
      <div class="sec"><h4>认可前还要做</h4><p style="font-size:12.5px">说一说：用你的话把这个设计说一遍 <a href="#">去说 ›</a></p></div>
      <button class="btn off" style="align-self:stretch;justify-content:center">还有 23 处要先处理 · 设计认可</button>`,
}));

// ---------- DesignPage
const st = (n, s, d, on) => `<div class="it"${on ? ' style="background:#F5F8FE"' : ''}><b>${n} ${s}${on ? ' <span class="tg blue">在这一步</span>' : ''}</b><span class="mut">${d}</span></div>`;
fs.writeFileSync(OUT + '/DesignPage.dc.html', page({
  title: '设计页', rail: '设计', side: designSide(false),
  crumb: '视图状态层 › DeskState › 编辑中的草图', headExtra: '<span class="tg w">草图 · DeskState设计尝试</span>',
  stage: sketchStage(),
  subj: 'DeskState设计尝试', kind: '设计 · 起草中', tabs: ['描述', '改动 <span class="cnt">23</span>', '核对'], tabOn: '描述',
  body: `      <div class="sec"><h4>要做成什么</h4>
        <p class="lead">尝试梳理并调整当前的草图设计</p>
        <p class="mut" style="margin-top:4px">改 DeskState › 编辑中的草图 的内部 · 1 张草图 · 6 个模块</p>
      </div>
      <div class="sec"><h4>走到哪一步 <span style="font-weight:400">· 第 1 / 5 步</span></h4>
        <div class="grp">
          ${st('①', '起草', '在草图上改，智能体按你的话写入；卡在：认可前要处理 23 处', true)}
          ${st('②', '认可', '处理完分歧、说一遍设计后，由你认可')}
          ${st('③', '任务单', '认可后生成实现任务单')}
          ${st('④', '实现', '按任务单改代码')}
          ${st('⑤', '归档', '实现完成后归档')}
        </div>
      </div>
      <div class="sec"><h4>基于哪一版</h4>
        <p style="font-size:12.5px">基线 <span class="mono">02b0217</span> · 2026-11-08 · <b class="wn">落后 583 个提交</b></p>
        <p class="mut" style="font-size:12px;margin-top:2px">草图和基线相同，对齐一次就能清掉大部分分歧（Q3 推荐：对齐）</p>
      </div>
      <div class="sec"><h4>下一步要你做的</h4>
        <div class="lst">
          <div class="r"><span>把「对齐到当前版本」交给智能体</span><a href="#" class="k">交给智能体 ›</a></div>
          <div class="r"><span>或逐处定：保留草图写法 / 按当前版本更新</span><a href="#" class="k">看改动 ›</a></div>
        </div>
      </div>
      <div class="src"><span>▸ 细节：实现前有效、不替换已有约束；设计记录暂无</span></div>`,
}));
