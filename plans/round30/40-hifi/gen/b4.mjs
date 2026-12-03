import { page, bands, wires, actors, modTree } from './shell.mjs';
import fs from 'fs';
const OUT = process.argv[2];
const B = '#2F6FE4', G = '#6B7585';
const lbl = (x, y, t, c = '#1E4FB0', a = 'start') => `        <text x="${x}" y="${y}" text-anchor="${a}" font-size="11" font-weight="600" fill="${c}" paint-order="stroke" stroke="#F6F7F9" stroke-width="3">${t}</text>`;
const ln = (d, c = B, dash = '', w = 2) => `        <path d="${d}" stroke="${c}" stroke-width="${w}" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''} marker-end="url(#${c === B ? 'b' : 'g'})"></path>`;
const accessTree = (selMS) => modTree(`      <button class="ti i1"><span class="nm">› 呈现层</span><span class="cnt mut">15</span></button>
      <button class="ti i1"><span class="nm">› 视图状态层</span><span class="cnt mut">3</span></button>
      <button class="ti i1"><span class="nm">▾ 接入层</span><span class="cnt mut">4</span></button>
      <button class="ti i2${selMS ? ' sel' : ''}"><span class="nm">${selMS === 'open' ? '▾ ' : '› '}ModelSource 插件</span><span class="cnt mut">3</span></button>
${selMS === 'open' ? ['原则端点', '个人记录端点', '常驻服务与冷启动量测'].map((n) => `      <button class="ti i2" style="padding-left:56px"><span class="nm">${n}</span></button>`).join('\n') : ''}
      <button class="ti i2"><span class="nm">命令行校验</span></button>
      <button class="ti i2"><span class="nm">agent 接口</span></button>
      <button class="ti i2"><span class="nm">存取件</span><span class="cnt mut">6</span></button>
      <button class="ti i1"><span class="nm">› 模型层</span><span class="cnt mut">12</span></button>`);

// ---------- SelectedLines
const faint = ['M354 62V80', 'M170 158V230', 'M354 158V380', 'M170 308V380'];
fs.writeFileSync(OUT + '/SelectedLines.dc.html', page({
  title: '选中 ModelSource 的线', side: accessTree(true), crumb: '根层：h5p-arch-desk',
  stage: [wires({ grey: faint, greyColor: '#EEF0F3', extra: [
    ln('M79 147V200H410V258'), lbl(84, 214, '查询 ×1'),
    ln('M175 147V186H424V258'), lbl(250, 181, '查询 ×2'),
    ln('M438 265V170H195V152', G, '5 3', 1.6), lbl(446, 196, '推送 ×2', '#4D5767'),
    ln('M340 281H375', G, '', 1.6), lbl(342, 274, '×1', '#4D5767'),
    ln('M440 297V318H522V301', G, '5 3', 1.6), lbl(448, 330, '借用 ×2 · 已登记', '#4D5767'),
    ln('M410 297V340H608V301', G, '', 1.6), lbl(560, 352, '×8', '#4D5767'),
    ln('M396 297V376', G, '', 1.6), lbl(388, 366, '×6', '#4D5767', 'end'),
    // straight-run ticks (annotation)
    `        <g stroke="#17663A" stroke-width="1" fill="none"><path d="M404 236H400M404 258H400M404 236V258"></path><path d="M201 152H205M201 170H205M201 152V170"></path></g>`,
    `        <text x="398" y="250" text-anchor="end" font-size="10" fill="#17663A">≥12</text>`,
  ].join('\n') }), actors({ arch: 'opacity:.4', ai: 'opacity:.4' }),
    bands({ present: { cls: { 项目列表主页: 'on', 项目视图: 'on' }, all: 'fade' }, state: { band: 'opacity:.55' }, access: { cls: { ModelSource: 'sel', 'agent 接口': '', '+2 其他': '' } }, model: { band: 'border-color:#6B7585', all: 'fade' } }),
    `      <div class="pills"><span class="pill lens" style="padding-right:12px">量具 · 选中态 ✓ 0 违反</span><span class="pill" style="padding-right:12px">箭头前直段 ≥12 px</span><span class="pill" style="padding-right:12px">同一边按端口错开</span></div>
      <div class="legend"><span><i style="background:#2F6FE4;height:3px"></i>进 · 查询</span><span><i style="background:#6B7585;height:2px"></i>出</span><span><i style="border-top:2px dashed #6B7585;height:0;border-radius:0"></i>推送 / 已登记的例外</span><span style="color:#17663A">┤ 直段标记（示意，非界面元素）</span></div>`].join('\n'),
  subj: 'ModelSource 插件', kind: '接入层 · 模块', tabs: ['图解', '描述', '核对'], tabOn: '图解',
  body: `      <div class="sec"><h4>一跳关系 <span style="font-weight:400">· 进 4 · 出 18</span></h4>
        <div class="lst">
          <div class="r"><span>呈现层 → 这里 <span class="mut">查询：项目摘要、描述原文、源码</span></span><span class="k">3</span></div>
          <div class="r"><span>视图状态层 → 这里</span><span class="k">1</span></div>
          <div class="r"><span>这里 → 呈现层 <span class="mut">推送 arch-model:changed</span></span><span class="k">2</span></div>
          <div class="r"><span>这里 → 存取件</span><span class="k">8</span></div>
          <div class="r"><span>这里 → 模型层</span><span class="k">6</span></div>
          <div class="r"><span>这里 → agent 接口 <span class="mut">借用查询核心，已登记</span></span><span class="k">2</span></div>
        </div>
        <p class="mut" style="font-size:12px;margin-top:4px">计数取第二十九轮走查时的本体关系（W-5）</p>
      </div>
      <div class="sec"><h4>这张图的线怎么画 <span style="font-weight:400">· A1–A3</span></h4>
        <div class="grp">
          <div class="it"><b>箭头前留直段</b><span>每个箭头前至少 12 px 直线，转角离端口至少一段距离；违反记为新的几何类别</span></div>
          <div class="it"><b>按端口错开</b><span>ModelSource 顶边三条线各占一个端口（两进一出），汇合点离开节点边；底边三条出线同样分开</span></div>
          <div class="it"><b>量选中态</b><span>量具除了静息态，再量每层最密节点的选中态；这张就是接入层最密的那个</span></div>
        </div>
      </div>`,
}));

// ---------- DrillIn
const box = (l, t, w, txt, st = '') => `      <div class="m" style="position:absolute;left:${l}px;top:${t}px;width:${w}px;height:34px;${st}"><span class="t">${txt}</span></div>`;
fs.writeFileSync(OUT + '/DrillIn.dc.html', page({
  title: '下钻 ModelSource', side: accessTree('open'), crumb: '根层 › 接入层 › ModelSource 插件',
  stage: [`      <svg class="wires" viewBox="0 0 708 856" aria-hidden="true">
        <defs>
          <marker id="b" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L8,4L0,8z" fill="${B}"></path></marker>
          <marker id="g" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" fill="${G}"></path></marker>
        </defs>
${[
    ln('M330 58V126', G, '', 1.6), lbl(336, 100, '查询 ×3', '#4D5767'),
    ln('M390 130V62', G, '5 3', 1.6), lbl(396, 84, '推送 ×2', '#4D5767'),
    ln('M90 200V158H146', G, '', 1.6), lbl(96, 186, '×1', '#4D5767'),
    ln('M150 140H24V556H246', G, '', 1.6), lbl(30, 532, '×6', '#4D5767'),
    ln('M570 140H640V216', G, '5 3', 1.6), lbl(600, 134, '借用 ×2', '#4D5767'),
    ln('M570 154H692V296', G, '', 1.6), lbl(698, 230, '×8', '#4D5767', 'end'),
    ln('M132 239H176'), lbl(154, 230, 'HTTP', '#1E4FB0', 'middle'),
    ln('M132 319H176'), lbl(154, 310, 'HTTP', '#1E4FB0', 'middle'),
    ln('M310 237H596'), lbl(450, 229, '原则出口 ArchService', '#1E4FB0', 'middle'),
    ln('M620 540V407H554'), lbl(626, 480, 'npm run serve', '#1E4FB0'),
  ].join('\n')}
      </svg>
      <div style="position:absolute;left:150px;top:130px;width:420px;height:330px;border:1.5px solid #1C2330;border-radius:12px;background:#FFFFFF"></div>
      <div style="position:absolute;left:150px;top:130px;width:420px;height:32px;border-bottom:1px solid #DDE1E7;border-radius:12px 12px 0 0;background:#F3F5F9;display:flex;align-items:center;padding:0 12px;box-sizing:border-box;font-weight:600;gap:8px">ModelSource 插件 <span class="mut" style="font-weight:400;font-size:12px">本体：项目列表、描述、源码、写入、推送</span></div>
      <div style="position:absolute;left:170px;top:172px;width:380px;font-size:11.5px;color:#6B7585;border:1px dashed #C3C9D3;border-radius:8px;padding:4px 8px;box-sizing:border-box">E1 考虑：把本体的端点拆成子模块（描述 · 源码 · 写入 · 推送），下钻后的组成才对得上职责</div>
${box(180, 220, 130, '原则端点', 'border-color:#2F6FE4')}
${box(180, 300, 130, '个人记录端点', 'border-color:#2F6FE4')}
${box(380, 390, 170, '常驻服务与冷启动量测', 'border-color:#2F6FE4')}
      <div style="position:absolute;left:40px;top:200px;width:100px;height:150px;border:1px solid #D5DBE4;border-radius:10px;background:#F3F5F9"></div>
      <div style="position:absolute;left:48px;top:204px;font-size:11px;font-weight:600;color:#4D5767">视图状态层</div>
${box(48, 222, 84, '原则派生')}
${box(48, 302, 84, '说与猜')}
${box(250, 24, 220, '呈现层 · 项目列表主页、项目视图', 'background:#F3F5F9')}
${box(600, 220, 80, 'agent 接口')}
${box(600, 300, 100, '存取件 · 6 件')}
${box(250, 540, 200, '模型层', 'background:#F3F5F9')}
      <span class="ac" style="left:600px;top:540px">人</span>
      <div class="legend"><span><i style="background:#2F6FE4;height:3px"></i>子模块的关系（E1 新补）</span><span><i style="background:#6B7585;height:2px"></i>本体的关系，接到框的标题栏（A4）</span></div>`].join('\n'),
  subj: 'ModelSource 插件', kind: '接入层 · 模块 · 已下钻', tabs: ['图解', '描述', '核对'], tabOn: '图解',
  body: `      <div class="sec"><h4>这一层看到什么</h4>
        <p class="lead">本体的关系画成接到框标题栏的线；三个子模块各自接上线，不再是孤岛。</p>
      </div>
      <div class="sec"><h4>本体的关系 <span style="font-weight:400">· 接到标题栏</span></h4>
        <div class="lst">
          <div class="r"><span>呈现层 → 本体 · 查询</span><span class="k">3</span></div>
          <div class="r"><span>本体 → 呈现层 · 推送</span><span class="k">2</span></div>
          <div class="r"><span>视图状态层 → 本体</span><span class="k">1</span></div>
          <div class="r"><span>本体 → 存取件</span><span class="k">8</span></div>
          <div class="r"><span>本体 → 模型层</span><span class="k">6</span></div>
          <div class="r"><span>本体 → agent 接口 · 借用</span><span class="k">2</span></div>
        </div>
      </div>
      <div class="sec"><h4>子模块的关系 <span style="font-weight:400">· E1 补进描述</span></h4>
        <div class="grp">
          <div class="it"><b>原则端点</b><span>← 原则派生：经 src/state/sync/principles.ts 请求 /api/principles</span><span>→ agent 接口：ArchService 的原则出口</span></div>
          <div class="it"><b>个人记录端点</b><span>← 说与猜：经 src/state/sync/personal.ts 请求 /me/&lt;项目&gt;/…；自己写本机的 me.jsonl</span></div>
          <div class="it"><b>常驻服务与冷启动量测</b><span>← 人：npm run serve；定时查健康检查端点，拉起开发服务器</span></div>
        </div>
        <p class="mut" style="font-size:12px;margin-top:4px">都走 HTTP 或运行时注入，代码事实按 import 算不进来；是否算进来另行评估（E4，下一轮）</p>
      </div>
      <div class="sec"><h4>校验 <span style="font-weight:400">· E2</span></h4><p style="font-size:12.5px">父模块有关系、子模块全为零时提醒「新增子模块没接线」</p></div>`,
}));
