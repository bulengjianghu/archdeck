import { page, bands, wires, actors, GREY } from './shell.mjs';
import fs from 'fs';
const OUT = process.argv[2];
const B = '#2F6FE4';
const lbl = (x, y, t, c = '#1E4FB0') => `        <text x="${x}" y="${y}" font-size="11.5" font-weight="600" fill="${c}" paint-order="stroke" stroke="#F6F7F9" stroke-width="3">${t}</text>`;

// ---------- Scenario
const steps = [['① 选场景', 'pick'], ['② 进入回放', 'choose'], ['③ 算出这一层看到什么', 'open'], ['④ 一步步走', 'outline', '分支'], ['⑤ 后退', 'next']];
fs.writeFileSync(OUT + '/Scenario.dc.html', page({
  title: '场景：打开场景并回放', rail: '场景',
  side: `<div class="pg"><b>场景</b><span>2 个</span></div>
    <div class="tree">
      <button class="ti sel"><span class="nm">▾ 打开场景并回放</span><span class="cnt mut">主线</span></button>
${steps.map(([s, id, f]) => `      <button class="ti i1"><span class="nm">${s}</span>${f ? `<span class="tg w">${f}</span>` : `<span class="cnt mut mono" style="font-size:11px">${id}</span>`}</button>`).join('\n')}
      <button class="ti"><span class="nm">› 改描述后核对</span></button>
    </div>
    <p class="mut" style="font-size:12px;padding:8px 16px;line-height:1.55">步骤树按段分组；段由描述给出（E3），段内仍是 34 条消息</p>`,
  crumb: '根层：h5p-arch-desk', headExtra: '<span class="pill lens" style="position:static;height:26px">场景 · 打开场景并回放 <span class="mut">停在开头</span></span>',
  stage: [wires({ grey: GREY, extra: [`        <path d="M354 62V80" stroke="${B}" stroke-width="2.4" fill="none" marker-end="url(#b)"></path>`, `        <path d="M170 158V230" stroke="${B}" stroke-width="2.4" fill="none" marker-end="url(#b)"></path>`, `        <path d="M170 308V380" stroke="${B}" stroke-width="2.4" fill="none" marker-end="url(#b)"></path>`, `        <path d="M354 158V380" stroke="${B}" stroke-width="2.4" fill="none" marker-end="url(#b)"></path>`].join('\n') }),
    actors({ arch: 'border-color:#2F6FE4;background:#E6EEFC;color:#1E4FB0;font-weight:600', ai: 'opacity:.45' }),
    bands({
      present: { note: '参与 6 个模块', hd: 'color:#1E4FB0', band: 'border-color:#2F6FE4', cls: { 项目列表主页: 'fade', 画布: 'h2', 时序图: 'h2', 属性面板: 'fade', 项目视图: 'h2', '+10 其他': 'h2' } },
      state: { note: '参与 6 个模块', hd: 'color:#1E4FB0', band: 'border-color:#2F6FE4', cls: { DeskState: 'h2', 状态规则: 'h2', Layout: 'h2' } },
      access: { note: '不参与', band: 'opacity:.45' },
      model: { note: '参与 7 个模块', hd: 'color:#1E4FB0', band: 'border-color:#2F6FE4', cls: { Projector: 'h2', 场景投影: 'h2', 架构治理: 'fade', 加载流水线: 'fade', 类型与Schema: 'fade', '+7 其他': 'h2' } },
    }),
    `      <div class="legend"><span><i style="background:#DCE7FB;border:1px solid #2F6FE4"></i>参与这个场景</span><span>时序图 ›</span></div>`].join('\n'),
  subj: '打开场景并回放', kind: '场景 · 主线',
  body: `      <div class="sec"><h4>要做成什么</h4>
        <p class="lead">架构师想看某条执行链路这一次怎么走。</p>
        <p class="mut" style="margin-top:4px">发起：架构师 · 只由用户驱动，没有自动播放（ADR-0006）</p>
      </div>
      <div class="sec"><h4>分几段 <span style="font-weight:400">· 34 条消息 · 1 处分支</span></h4>
        <div class="grp">
          <div class="it"><b>① 选场景</b><span>侧栏切到「场景」页，列出并选定 <a href="#">从这里放 ›</a></span></div>
          <div class="it"><b>② 进入回放</b><span>保留当前层次、停在开头，侧栏列出步骤；地址写进浏览器历史 <a href="#">从这里放 ›</a></span></div>
          <div class="it"><b>③ 算出这一层看到什么</b><span>模型层展开步骤、投影本层消息、排时序图 <a href="#">从这里放 ›</a></span></div>
          <div class="it"><b>④ 一步步走 <span class="tg w">分支</span></b><span>每按一次「下一步」前进一条本层可见消息，交互图、时序图、步骤树同步高亮；到分支处展开全部选项 <a href="#">从这里放 ›</a></span></div>
          <div class="it"><b>⑤ 后退</b><span>在步骤树里点之前的一步：选中它，进度回退到那一步 <a href="#">从这里放 ›</a></span></div>
        </div>
        <p style="margin-top:6px"><a href="#">完整场景说明 ▸</a></p>
      </div>
      <div class="sec"><h4>谁参与 <span style="font-weight:400">· 除发起者外 19 个模块</span></h4>
        <div class="lst">
          <div class="r"><span>呈现层</span><a href="#" class="k">6 个模块 ▸</a></div>
          <div class="r"><span>视图状态层</span><a href="#" class="k">6 个模块 ▸</a></div>
          <div class="r"><span>模型层</span><a href="#" class="k">7 个模块 ▸</a></div>
        </div>
        <p class="mut" style="font-size:12px;margin-top:4px">按层计数，不表示顺序；顺序看分段和时序图</p>
      </div>
      <div class="sec"><h4>证据</h4><p style="font-size:12.5px">关联 5 份测试证据文件（验收 2 · 状态 1 · E2E 2） <a href="#">核对 ›</a></p><p class="mut" style="font-size:12px">是否已验证以核对结果为准</p></div>
      <div class="src">去哪看 <a href="#">时序图 ›</a><a href="#">引用与被引用 ▸</a></div>`,
}));

// ---------- design side (shared)
export const designSide = (compact = false) => `<div class="pg"><a href="#" style="font-size:12px">‹ 全部设计</a><span class="tg">起草中</span></div>
    <div style="padding:0 16px 12px;display:flex;flex-direction:column;gap:12px;overflow:auto">
      <div><div style="font-weight:600;font-size:14px">DeskState设计尝试</div>
        <p style="margin:4px 0 0;line-height:1.55">尝试梳理并调整当前的草图设计</p>
        <p class="mut" style="margin:4px 0 0;font-size:12px;line-height:1.55">改 DeskState › 编辑中的草图 的内部 · 1 张草图 · 6 个模块</p></div>
      <div><div class="mut" style="font-size:12px;font-weight:600;margin-bottom:6px">进度</div>
        <div style="display:flex;gap:3px">${['起草', '认可', '任务单', '实现', '归档'].map((s, i) => `<span style="flex:1;text-align:center;font-size:11px;padding:4px 0;border-radius:4px;${i === 0 ? 'background:#2F6FE4;color:#fff;font-weight:600' : 'background:#F1F3F6;color:#6B7585'}">${s}</span>`).join('')}</div>
        <p style="margin:8px 0 0;font-size:12.5px;line-height:1.55">认可前要处理 <b class="wn">23 处</b>，都来自基线过旧 <a href="#">看改动 ›</a></p></div>
      ${compact ? '' : `<div class="vis" style="border:1px solid #EBCB91;background:#FDF3E1;color:#8A5608">基线落后 <b>583 个提交</b>（02b0217 · 2026-11-08）。这个设计还没有改动，23 处分歧都因为当前版本后来改了这一块。<br><a href="#">把「对齐到当前版本」交给智能体 ›</a></div>
      <div><div class="mut" style="font-size:12px;font-weight:600;margin-bottom:6px">改了什么</div><p style="margin:0;font-size:12.5px">还没有改动：草图和基线相同</p></div>`}
      <div><div class="mut" style="font-size:12px;font-weight:600;margin-bottom:6px">草图 · 1</div>
        <button class="ti${compact ? ' sel' : ''}" style="padding:0 6px"><span class="nm">DeskState › 编辑中的草图</span><span class="cnt mut">6 个模块 ›</span></button>
        <p class="mut" style="margin:6px 0 0;font-size:12px">▸ 细节：实现前有效、不替换已有约束；设计记录暂无</p></div>
    </div>`;

// ---------- sketch stage
const box = (l, t, w, title, mods, note = '') => `      <div class="band2" style="left:${l}px;top:${t}px;width:${w}px">
        <div class="bh"><span>${title}</span><span class="mut" style="font-weight:400">${note}</span></div>
        <div class="mods">${mods}</div>
      </div>`;
const m = (n, cls = '', mk = '') => `<button class="m ${cls}" style="width:120px"><span class="t">${n}</span>${mk}</button>`;
const gone = '<span class="mk w">当前已去掉</span>';
export const sketchStage = (sel = '') => `      <svg class="wires" viewBox="0 0 708 856" aria-hidden="true">
        <defs><marker id="a" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" fill="#8B94A3"></path></marker></defs>
        <g stroke="#9AA3B0" stroke-width="1.4" fill="none" marker-end="url(#a)"><path d="M107 197V291"></path><path d="M107 327V421"></path></g>
        <path d="M167 441H270V181H171" stroke="#9AA3B0" stroke-width="1.4" fill="none" stroke-dasharray="5 3" marker-end="url(#a)"></path>
        <text x="278" y="330" font-size="11" fill="#6B7585">结果交还写入口</text>
      </svg>
      <div style="position:absolute;left:20px;top:56px;width:668px;height:560px;border:1.5px solid #1C2330;border-radius:12px;background:#FFFFFF"></div>
      <div style="position:absolute;left:36px;top:66px;font-weight:600">编辑中的草图 <span class="mut" style="font-weight:400;font-size:12px">· 草图 · 本张 · 6 个模块</span></div>
      <div class="pill" style="left:36px;top:94px;height:24px;font-size:11.5px;padding:0 10px;border-color:#EBCB91;background:#FDF3E1;color:#8A5608">文字说「切三件」，草图里还没声明这三组 · 下面的分组是按原则文字推的示意</div>
${box(36, 130, 200, '写入口', m('编辑操作', sel === '编辑操作' ? 'sel' : ''))}
${box(36, 260, 200, '派生 <span class="mut" style="font-weight:400">只读</span>', m('编辑会话的派生'))}
${box(36, 390, 200, '写回 <span class="mut" style="font-weight:400">只同步外界</span>', m('草图写回同步'))}
${box(320, 130, 352, '没归入', m('编辑会话', 'dim', gone) + m('AI 回合与撤回', 'dim', gone), '')}
      <div style="position:absolute;left:336px;top:206px;width:330px;font-size:12px;color:#6B7585;line-height:1.5">${m('对话会话', 'dim', gone).replace('class="m dim"', 'class="m dim" style="width:120px;position:relative"')}</div>
      <div class="legend"><span><i style="background:#F1F3F6;border:1px solid #E5E8ED"></i>当前版本已去掉、草图里还在</span><span>只许向下：写入口 → 派生 → 写回</span></div>`;

fs.writeFileSync(OUT + '/SketchInspect.dc.html', page({
  title: '草图检视', rail: '设计', side: designSide(true),
  crumb: '视图状态层 › DeskState › 编辑中的草图', headExtra: '<span class="tg w">草图 · DeskState设计尝试</span>',
  stage: sketchStage(),
  subj: '编辑中的草图 <span class="mut" style="font-weight:400;font-size:12px">草图 · 本张</span>', kind: '视图状态层 › DeskState › 编辑中的草图', chip: '编辑中的草图（草图）',
  body: `      <div class="sec"><h4>这张在设计什么</h4>
        <p class="lead">设计「DeskState设计尝试」<span class="tg">起草中</span> 里，<b>编辑中的草图</b> 的内部怎么组织</p>
        <p class="mut" style="margin-top:4px">目标：尝试梳理并调整当前的草图设计</p>
      </div>
      <div class="sec"><h4>和当前版本比</h4>
        <p style="font-size:12.5px">这张还没有改动。当前版本后来<b class="wn">去掉了其中 3 个模块</b>（AI 回合与撤回、对话会话、编辑会话），草图里还在 <a href="#">看改动 ›</a></p>
      </div>
      <div class="sec"><h4>里面怎么组织 <span style="font-weight:400">· 6 个模块</span></h4>
        <p style="font-size:12.5px">按角色切三件、只许向下：写入口 → 派生（只读）→ 写回（只同步外界、结果交还写入口）</p>
        <div class="lst" style="margin-top:6px">
          <div class="r"><span>写入口</span><span class="k">编辑操作</span></div>
          <div class="r"><span>派生</span><span class="k">编辑会话的派生</span></div>
          <div class="r"><span>写回</span><span class="k">草图写回同步</span></div>
          <div class="r"><span>没归入</span><span class="k">编辑会话 · AI 回合与撤回 · 对话会话 <span class="tg w">当前已去掉</span></span></div>
        </div>
        <p class="mut" style="font-size:12px;margin-top:4px">文字说「切三件」，草图里还没声明这三组</p>
      </div>
      <div class="sec"><h4>对外的约定 <span style="font-weight:400">· 上一层定的，本张不改 · 沿用当前版本</span></h4>
        <p style="font-size:12.5px">编辑会话的持有者：手势、撤销 / 重做、AI 回合与撤回都经它进入，是会话唯一的赋值处。 <a href="#">全文 ▸</a></p>
        <dl class="kv" style="margin-top:6px"><dt>不负责</dt><dd>视图状态（交给浏览组）· 直接发请求</dd><dt>可依赖</dt><dd>规则层、模型层</dd></dl>
      </div>
      <div class="src">去哪看 <a href="#">当前版本里的「编辑中的草图」›</a></div>`,
}));
