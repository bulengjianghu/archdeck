import { page, bands, wires, actors, modTree, GREY } from './shell.mjs';
import fs from 'fs';
const OUT = process.argv[2];
const T = (s) => s;
const rootTree = (selIdx = -1) => modTree(['› 呈现层|15', '› 视图状态层|3', '› 接入层|4', '› 模型层|12', '架构师|', 'AI|'].map((x, i) => { const [n, c] = x.split('|'); return `      <button class="ti i1${i === selIdx ? ' sel' : ''}"><span class="nm">${n}</span>${c ? `<span class="cnt mut">${c}</span>` : ''}</button>`; }).join('\n'));
const B = '#2F6FE4';
const lbl = (x, y, t, c = '#1E4FB0') => `        <text x="${x}" y="${y}" font-size="11.5" font-weight="600" fill="${c}" paint-order="stroke" stroke="#F6F7F9" stroke-width="3">${t}</text>`;
const cnt = (pairs) => `        <g font-size="11" fill="#8B94A3" paint-order="stroke" stroke="#F6F7F9" stroke-width="3">${pairs.map(([x, y, t]) => `<text x="${x}" y="${y}">${t}</text>`).join('')}</g>`;
const blue = (d, dash = '') => `        <path d="${d}" stroke="${B}" stroke-width="2.6" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''} marker-end="url(#b)"></path>`;
const without = (...ds) => GREY.filter((g) => !ds.includes(g));

// ---------- Bundle
fs.writeFileSync(OUT + '/Bundle.dc.html', page({
  title: '束：呈现层与视图状态层', side: rootTree(), crumb: '根层：h5p-arch-desk',
  stage: [wires({ grey: without('M170 158V230'), extra: [blue('M170 158V230').replace('2.6', '3'), lbl(178, 198, '查询 68 · 委托 47 · ×115'), cnt([[494, 198, '×3'], [558, 198, '×2'], [360, 350, '×8'], [176, 348, '×74'], [526, 348, '×57']])].join('\n') }), actors({ arch: 'opacity:.5', ai: 'opacity:.5' }),
    bands({ present: { band: 'border-color:#2F6FE4' }, state: { band: 'border-color:#2F6FE4', n: { DeskState: 102, Layout: 8, 状态规则: 5 } }, access: { band: 'opacity:.45' }, model: { band: 'opacity:.45' } })].join('\n'),
  subj: '呈现层与视图状态层', kind: '两块之间的全部联系',
  body: `      <div class="sec"><h4>有多重</h4>
        <p class="lead">描述里 115 条关系，代码里 145 处依赖；方向全是呈现层 → 视图状态层。</p>
        <p class="mut" style="margin-top:6px">查询 68 · 委托 47　|　证据：只到模块级 109 · 落到代码行 6</p>
      </div>
      <div class="sec"><h4>主要在做什么 <span style="font-weight:400">· 按被找的那一边分</span></h4>
        <div class="grp">
          <div class="it"><b>DeskState · 102 条</b><span>读视图派生、调浏览动作（72）；编辑中的草图（11）；同步适配器（12）；对话、说与猜（5）…… <a href="#">展开 ▸</a></span></div>
          <div class="it"><b>Layout · 8 条</b><span>取坐标、走线与画布场景 <a href="#">展开 ▸</a></span></div>
          <div class="it"><b>状态规则 · 5 条</b><span>读纯规则（任务视角的 key 等） <a href="#">展开 ▸</a></span></div>
        </div>
        <p class="mut" style="margin-top:6px;font-size:12px">各组一句话由描述给出（E3），计数由关系端点算出</p>
      </div>
      <div class="sec"><h4>描述和代码对不上 <span style="font-weight:400">· 3 处 · 都是代码里有、描述没写</span></h4>
        <div class="lst">
          <div class="r"><span>改动页 <span class="mut">┄▸</span> 说与猜</span><a href="#" class="k">依据 ›</a></div>
          <div class="r"><span>属性面板 <span class="mut">┄▸</span> 原则派生</span><a href="#" class="k">依据 ›</a></div>
          <div class="r"><span>模块面板 <span class="mut">┄▸</span> 原则派生</span><a href="#" class="k">依据 ›</a></div>
        </div>
      </div>
      <div class="src">去哪看 <a href="#">全部 115 条关系 ›</a><a href="#">这对模块的全部代码联系 ›</a></div>`,
}));

// ---------- Interface
fs.writeFileSync(OUT + '/Interface.dc.html', page({
  title: '接口：模型端点', side: modTree(`      <button class="ti i1"><span class="nm">› 呈现层</span><span class="cnt mut">15</span></button>
      <button class="ti i1"><span class="nm">› 视图状态层</span><span class="cnt mut">3</span></button>
      <button class="ti i1"><span class="nm">▾ 接入层</span><span class="cnt mut">4</span></button>
      <button class="ti i2"><span class="nm">▾ ModelSource 插件</span></button>
      <button class="ti i2 sel" style="padding-left:56px"><span class="nm">◇ 模型端点</span><span class="cnt mut">接口</span></button>
      <button class="ti i2" style="padding-left:56px"><span class="nm">◇ 源码端点</span><span class="cnt mut">接口</span></button>
      <button class="ti i2"><span class="nm">agent 接口</span></button>
      <button class="ti i1"><span class="nm">› 模型层</span><span class="cnt mut">12</span></button>`),
  crumb: '根层：h5p-arch-desk',
  stage: [wires({ grey: without('M520 158V230', 'M552 230V158'), extra: [blue('M79 158V190H412V258'), blue('M183 158V180H424V258'), lbl(214, 174, '读 · 查询'), `        <path d="M438 265V172H195V154" stroke="#6B7585" stroke-width="1.6" fill="none" stroke-dasharray="5 3" marker-end="url(#g)"></path>`, lbl(300, 166, '推送 arch-model:changed', '#4D5767')].join('\n') }), actors({ arch: 'opacity:.5', ai: 'opacity:.5' }),
    bands({ present: { cls: { 项目列表主页: '', 项目视图: '' }, all: 'fade' }, state: { band: 'opacity:.45' }, access: { cls: { ModelSource: 'sel' }, all: 'fade' }, model: { band: 'opacity:.45' } }).replace('<button class="m fade"><span class="t">项目列表主页', '<button class="m on"><span class="t">项目列表主页').replace('<button class="m fade"><span class="t">项目视图', '<button class="m on"><span class="t">项目视图'),
    `      <span class="pill" style="left:380px;top:206px;height:22px;font-size:11px;padding:0 8px;border-color:#2F6FE4;color:#1E4FB0">◇ 模型端点</span>`].join('\n'),
  subj: '模型端点', kind: '接口',
  body: `      <div class="sec"><h4>提供什么</h4>
        <p class="lead">ModelSource 插件给页面的 HTTP 接口：读描述、写草图与设计，描述变了就推送。</p>
        <div class="lst" style="margin-top:8px">
          <div class="r"><span><span class="tg blue">读</span> 项目列表、当前描述、设计某一轮、设计草图、持久草图</span><span class="k">5</span></div>
          <div class="r"><span><span class="tg w">写</span> 持久草图、设计草图、按设计写回、新建设计</span><span class="k">4</span></div>
          <div class="r"><span><span class="tg">推送</span> arch-model:changed · 仅开发态</span><span class="k">1</span></div>
        </div>
      </div>
      <div class="sec"><h4>谁提供 · 谁在用</h4>
        <p style="font-size:12.5px"><b>ModelSource 插件</b> → 项目列表主页、项目视图 <span class="mut">（都是查询）</span></p>
      </div>
      <div class="sec"><h4>约束</h4>
        <div class="lst">
          <div class="r"><span>写端点只收同源 JSON</span><span class="k"></span></div>
          <div class="r"><span>实时从磁盘读，没有构建态输出</span><span class="k">ADR-0020</span></div>
        </div>
      </div>
      <div class="sec"><h4>完整定义 <span style="font-weight:400">· 10 个端点</span></h4>
        <p class="mono" style="font-size:11.5px;background:#F6F7F9;border-radius:6px;padding:6px 8px;line-height:1.7;color:#4D5767">GET projects.json → ProjectSummary[]<br>GET models/&lt;项目&gt;.json → ModelPayload<br>… 其余 8 个 <a href="#" style="font-family:inherit">展开 ▸</a></p>
      </div>
      <div class="src"><span>出处 modules/detail.yaml:1087 · 这是对外能力，没有实现者，不算端口</span></div>`,
}));
