import { page, bands, wires, actors, modTree, GREY } from './shell.mjs';
import fs from 'fs';
const OUT = process.argv[2];
const B = '#2F6FE4', G = '#6B7585';
const lbl = (x, y, t, c = '#1E4FB0', a = 'start') => `        <text x="${x}" y="${y}" text-anchor="${a}" font-size="11" font-weight="600" fill="${c}" paint-order="stroke" stroke="#F6F7F9" stroke-width="3">${t}</text>`;
const ln = (d, c = B, dash = '', w = 2) => `        <path d="${d}" stroke="${c}" stroke-width="${w}" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''} marker-end="url(#${c === B ? 'b' : 'g'})"></path>`;
const DEFS = `        <defs>
          <marker id="b" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L8,4L0,8z" fill="${B}"></path></marker>
          <marker id="g" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" fill="${G}"></path></marker>
        </defs>`;

// ---------- ModuleSelected：ModelSource 插件（有子模块）
const sl = fs.readFileSync(OUT + '/SelectedLines.dc.html', 'utf8');
let stage = sl.slice(sl.indexOf('<div class="stage">') + '<div class="stage">'.length, sl.indexOf('</main>'));
stage = stage.slice(0, stage.lastIndexOf('</div>'));
stage = stage.replace(/\s*<g stroke="#17663A"[\s\S]*?<\/g>/, '').replace(/\s*<text x="398" y="250"[^\n]*<\/text>/, '').replace(/<div class="pills">[\s\S]*?<\/div>/, '').replace(/<span style="color:#17663A">[^<]*<\/span>/, '');
const accessTree = modTree(`      <button class="ti i1"><span class="nm">› 呈现层</span><span class="cnt mut">15</span></button>
      <button class="ti i1"><span class="nm">› 视图状态层</span><span class="cnt mut">3</span></button>
      <button class="ti i1"><span class="nm">▾ 接入层</span><span class="cnt mut">4</span></button>
      <button class="ti i2 sel"><span class="nm">› ModelSource 插件</span><span class="cnt mut">3</span></button>
      <button class="ti i2"><span class="nm">命令行校验</span></button>
      <button class="ti i2"><span class="nm">agent 接口</span></button>
      <button class="ti i2"><span class="nm">存取件</span><span class="cnt mut">6</span></button>
      <button class="ti i1"><span class="nm">› 模型层</span><span class="cnt mut">12</span></button>`);
fs.writeFileSync(OUT + '/ModuleSelected.dc.html', page({
  title: '选中模块：ModelSource 插件', side: accessTree, crumb: '根层：h5p-arch-desk', stage,
  subj: 'ModelSource 插件', kind: '接入层 · 模块 · 3 个子模块', tabs: ['图解', '描述', '核对'], tabOn: '描述',
  body: `      <div class="sec"><h4>是什么</h4>
        <p class="lead" style="font-weight:600">以同源端点提供描述与源码，并按项目推送变更。 <a href="#" style="font-weight:400;font-size:12px">全文 ▸</a></p>
        <dl class="kv" style="margin-top:8px">
          <dt>不负责</dt><dd>解析描述（交给模型层）· 读写磁盘（交给存取件；个人记录端点例外，只写本机 me.jsonl）</dd>
          <dt>依赖</dt><dd>存取件 · 模型层 <span class="tg g">✓ 架构检查守着</span><br><span class="mut">另借用 agent 接口的查询核心，层内引用，已登记</span></dd>
          <dt>被谁用</dt><dd>项目列表主页、项目视图经「模型端点」查询；描述变了推送给它们</dd>
        </dl>
      </div>
      <div class="sec"><h4>里面怎么组织 <span style="font-weight:400">· 本体 + 3 个子模块</span></h4>
        <p>本体把各存取件挂成同源端点并推送变更；原则、个人记录、常驻服务各是一个子模块，挂法在子模块里。</p>
        <div class="grp" style="margin-top:8px">
          <div class="gh"><span>本体 · 端点</span><span class="mut" style="font-weight:400">关系都挂在这里</span></div>
          <div class="it"><span>项目列表（分两段）· 描述与设计 · 源码与代码事实 · 写入（同源 JSON）· 推送 · GIX 转发 · 健康检查</span></div>
        </div>
        <div class="grp" style="margin-top:8px">
          <div class="gh"><span>子模块 · 3</span><span class="mut" style="font-weight:400">还没有声明关系 · <a href="#">核对 ›</a></span></div>
          <div class="it"><b>原则端点</b><span>把原则与结论的命令行出口挂成页面只读端点</span></div>
          <div class="it"><b>个人记录端点</b><span>只本机地读写说一说、猜一猜与回忆的个人记录</span></div>
          <div class="it"><b>常驻服务与冷启动量测</b><span>守护开发服务器常驻、崩了拉起，并量冷启动各阶段耗时</span></div>
        </div>
      </div>
      <div class="sec"><h4>守住什么 <span style="font-weight:400">· 3 条</span></h4>
        <div class="lst">
          <div class="r"><span>写端点只收同源的 JSON POST：异源 403、非 JSON 415</span><a href="#" class="k">写端点的安全边界 ›</a></div>
          <div class="r"><span>自身不读写磁盘，都委托给存取件（个人记录端点例外）</span><span class="k"></span></div>
          <div class="r"><span>变更推送按项目区分，载荷只带项目名</span><span class="k"></span></div>
        </div>
        <p class="mut" style="font-size:12px;margin-top:4px">有没有检查守着，以核对结果为准</p>
      </div>
      <div class="sec"><h4>为什么这样设计</h4>
        <div class="lst">
          <div class="r"><span>源码实时读，不做快照：本地开发工具，改了就推送</span><a href="#" class="k">源码实时读不做快照 ›</a></div>
          <div class="r"><span>写入之后经重新加载，页面不自己改内存里的描述</span><a href="#" class="k">写后经重新加载 ›</a></div>
        </div>
      </div>
      <div class="src">去哪看 <a href="#">代码 5 个文件 ›</a><a href="#">模型端点 ›</a><a href="#">下钻 ›</a><span class="sp"></span><span>出处 modules/detail.yaml:84</span></div>`,
}));

// ---------- ModuleLeaf：版本对比（叶子模块，在模型层下钻里选中）
const mods = [['返工清单', '', 50, 180], ['Projector 层次投影', '', 210, 180], ['场景投影', '', 370, 180], ['架构治理', '', 530, 180],
  ['源码归属', '', 50, 270], ['演化事实', '', 210, 270], ['版本对比', 'sel', 370, 270], ['意图', 'on', 530, 270],
  ['加载流水线', '', 50, 360], ['场景语义', '', 210, 360], ['确认', '', 370, 360], ['类型与 Schema', 'on', 530, 360]];
const mb = ([n, c, l, t]) => `      <button class="m ${c || 'fade'}" style="position:absolute;left:${l}px;top:${t}px;width:140px;height:36px"><span class="t">${n}</span></button>`;
fs.writeFileSync(OUT + '/ModuleLeaf.dc.html', page({
  title: '选中模块：版本对比',
  side: modTree(`      <button class="ti i1"><span class="nm">› 呈现层</span><span class="cnt mut">15</span></button>
      <button class="ti i1"><span class="nm">› 视图状态层</span><span class="cnt mut">3</span></button>
      <button class="ti i1"><span class="nm">› 接入层</span><span class="cnt mut">4</span></button>
      <button class="ti i1"><span class="nm">▾ 模型层</span><span class="cnt mut">12</span></button>
${mods.map(([n]) => `      <button class="ti i2${n === '版本对比' ? ' sel' : ''}"><span class="nm">${n}</span></button>`).join('\n')}`),
  crumb: '根层 › 模型层',
  stage: `      <svg class="wires" viewBox="0 0 708 856" aria-hidden="true">
${DEFS}
${[ln('M510 288H526'), lbl(518, 262, '按血缘读改 ID', '#1E4FB0', 'middle'),
    ln('M480 306V330H600V356'), lbl(540, 324, '逐字段比对', '#1E4FB0', 'middle'),
    ln('M355 64V250H420V266'), lbl(363, 236, '切换对比基线时重算', '#1E4FB0'),
    ln('M360 500V326H400V310'), lbl(368, 486, '摘要草图相对上次提交的改动', '#1E4FB0')].join('\n')}
      </svg>
      <div style="position:absolute;left:20px;top:110px;width:668px;height:360px;border:1.5px solid #1C2330;border-radius:12px;background:#FFFFFF"></div>
      <div style="position:absolute;left:20px;top:110px;width:668px;height:32px;border-bottom:1px solid #DDE1E7;border-radius:12px 12px 0 0;background:#F3F5F9;display:flex;align-items:center;padding:0 12px;box-sizing:border-box;font-weight:600;gap:8px">模型层 <span class="mut" style="font-weight:400;font-size:12px">12 个模块</span></div>
${mods.map(mb).join('\n')}
      <div class="m" style="position:absolute;left:250px;top:30px;width:210px;height:34px;background:#F3F5F9"><span class="t">视图状态层 · 版本与对比基线</span></div>
      <div class="m" style="position:absolute;left:280px;top:500px;width:170px;height:34px;background:#F3F5F9"><span class="t">接入层 · 描述读取</span></div>
      <div class="legend"><span><i style="background:#2F6FE4;height:3px"></i>选中版本对比：一跳的线</span><span>其余变淡</span></div>`,
  subj: '版本对比', kind: '模型层 · 模块', tabs: ['图解', '描述', '核对'], tabOn: '描述',
  body: `      <div class="sec"><h4>是什么</h4>
        <p class="lead" style="font-weight:600">逐字段比出设计版本相对对比基线的增删改。</p>
        <dl class="kv" style="margin-top:8px">
          <dt>怎么做</dt><dd>只按 ID 逐字段比对两份索引，输出差异与涉及数</dd>
          <dt>不负责</dt><dd>读文件 · 解释变更原因</dd>
        </dl>
      </div>
      <div class="sec"><h4>和谁打交道 <span style="font-weight:400">· 被 2 个用 · 用 2 个</span></h4>
        <div class="grp">
          <div class="gh"><span>谁用它</span></div>
          <div class="it"><span><b>版本与对比基线</b> <span class="mut">视图状态层</span>：切换对比基线或重新加载时重算差异</span></div>
          <div class="it"><span><b>描述读取</b> <span class="mut">接入层</span>：摘要草图相对上次提交的改动</span></div>
        </div>
        <div class="grp" style="margin-top:8px">
          <div class="gh"><span>它用谁</span></div>
          <div class="it"><span><b>类型与 Schema</b>：按索引类型逐字段比对两版</span></div>
          <div class="it"><span><b>意图 › 草图核验与生命周期</b>：按血缘读出改 ID、合并、拆分、移动</span></div>
        </div>
        <p class="mut" style="font-size:12px;margin-top:4px">全部是查询；每行写「为了什么」，单击在图上定位</p>
      </div>
      <div class="sec"><h4>为什么这样设计</h4>
        <div class="lst">
          <div class="r"><span>设计只有两个对比：相对基线看改了什么，相对当前版本看实现差什么</span><a href="#" class="k">两个对比 ›</a></div>
        </div>
      </div>
      <div class="src">去哪看 <a href="#">src/model/diff.ts ›</a><a href="#">领域规则 X4 · X17 ›</a><span class="sp"></span><span>没有写约束 · 出处 modules/detail.yaml</span></div>`,
}));

// ---------- GoalSupport：目标「感知」的支撑
const H = (n) => (n >= 30 ? 'h5' : n >= 20 ? 'h4' : n >= 10 ? 'h3' : n >= 5 ? 'h2' : n >= 1 ? 'h1' : 'h0');
const heat = (o) => ({ cls: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, H(v)])), n: o });
const mn = fs.readFileSync(OUT + '/Main.dc.html', 'utf8');
let side = mn.slice(mn.indexOf('<div class="pg"><b>目标</b>'), mn.indexOf('</aside>')).trimEnd();
side = side.replace('<button class="ti"><span class="nm">感知</span></button>', '<button class="ti sel"><span class="nm">感知</span><span class="cnt">13 待复核</span></button>').replace('<button class="ti i1 sel"><span class="nm">心智模型优先</span>', '<button class="ti i1"><span class="nm">心智模型优先</span>');
const prin = [['心智模型优先', 110], ['有限带宽', 144], ['事实不可隐藏', 90], ['求全·求准·求少', 37]];
fs.writeFileSync(OUT + '/GoalSupport.dc.html', page({
  title: '目标的支撑：感知', rail: '原则', side, crumb: '根层：h5p-arch-desk',
  stage: [`      <div class="pills">
        <span class="pill lens">感知 · 主要落在 Layout 33 · 画布 31 · DeskState 26<button class="btn ghost" style="height:22px;padding:0 6px;color:#1E4FB0" aria-label="关闭透镜">✕</button></span>
        <span class="pill w">待复核 13</span>
      </div>`, wires({ grey: GREY, greyColor: '#C9CFD8' }), actors(),
    bands({
      present: heat({ 项目列表主页: 2, 项目视图: 21, 时序图: 5, 画布: 31, 属性面板: 25, '+10 其他': 34 }),
      state: heat({ DeskState: 26, 状态规则: 22, Layout: 33 }),
      access: heat({ ModelSource: 1, 'agent 接口': 3, '+2 其他': 12 }),
      model: heat({ Projector: 13, 场景投影: 10, 架构治理: 26, 加载流水线: 6, 类型与Schema: 10, '+7 其他': 29 }),
    }),
    `      <div class="legend"><span><i style="background:#2F6FE4"></i>落点多</span><span><i style="background:#DCE7FB;border:1px solid #2F6FE4"></i>落点少</span><span>数字 = 落在这里的现行结论条数</span></div>`].join('\n'),
  subj: '感知 <span class="gid">GO1</span>', kind: '目标 · 系统为了什么', tabs: ['支撑', '履历', '核对 <span class="cnt">13 待复核</span>'], tabOn: '支撑', chip: '感知（目标）',
  body: `      <p class="lead" style="font-size:14px;font-weight:600">让架构师在有限认知带宽内维持正确的系统心智模型</p>
      <p class="mut" style="margin:0">不是：把全部信息摆出来让人自己过滤</p>
      <div class="sec"><h4>靠这 4 条原则 <span style="font-weight:400">· 各支撑多少条现行结论 · 点一条，地图只亮它的落点</span></h4>
        <div style="display:flex;flex-direction:column">
${prin.map(([n, c]) => `          <div class="tb"><span class="nm">${n}</span><span class="bar" style="width:${Math.round((c / 144) * 100)}%"></span><span class="num">${c}</span></div>`).join('\n')}
        </div>
        <p class="mut" style="margin-top:6px;font-size:12px">合计 354 条（一条结论可以基于几条原则）</p>
      </div>
      <div class="sec"><h4>13 个模块待复核</h4>
        <p style="font-size:12.5px">你确认过它们的描述之后，描述又改了，而且牵涉这个目标下的结论 <a href="#">去核对 ›</a></p>
      </div>
      <div class="src">出处 docs/system/README.md · 2. 目标 <a href="#">原文 ›</a></div>`,
}));

// ---------- canvas.json
const cp = OUT + '/canvas.json';
const c = JSON.parse(fs.readFileSync(cp, 'utf8'));
const free = (pg) => { const used = new Set(Object.values(c.boards).filter((b) => b.page === pg).map((b) => b.x + ',' + b.y)); for (let y = 0; ; y += 1020) for (let x = 0; x <= 4560; x += 1520) if (!used.has(x + ',' + y)) return { x, y }; };
const add = (k, pg, title, after) => { if (!c.boards[k]) c.boards[k] = { ...free(pg), w: 1440, h: 900, page: pg, title }; else c.boards[k].title = title; if (!c.order.includes(k)) c.order.splice(c.order.indexOf(after) + 1, 0, k); };
add('GoalSupport.dc.html', 'principle', 'D1 · 选中目标「感知」：靠哪几条原则、地图按分量', 'Main.dc.html');
add('ModuleSelected.dc.html', 'describe', 'B1 · 选中模块（有子模块）：ModelSource 插件', 'ModuleDescribe.dc.html');
add('ModuleLeaf.dc.html', 'describe', 'B1 · 选中模块（叶子）：版本对比，没有的块不占位', 'ModuleSelected.dc.html');
fs.writeFileSync(cp, JSON.stringify(c, null, 1));
console.log(c.boards['GoalSupport.dc.html'], c.boards['ModuleSelected.dc.html'], c.boards['ModuleLeaf.dc.html']);
