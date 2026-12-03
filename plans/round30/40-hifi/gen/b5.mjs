import { page, bands, wires, actors, modTree, GREY } from './shell.mjs';
import fs from 'fs';
const OUT = process.argv[2];
const B = '#2F6FE4', G = '#6B7585';
const lbl = (x, y, t, c = '#1E4FB0', a = 'start') => `        <text x="${x}" y="${y}" text-anchor="${a}" font-size="11" font-weight="600" fill="${c}" paint-order="stroke" stroke="#F6F7F9" stroke-width="3">${t}</text>`;
const ln = (d, c = B, dash = '', w = 2, op = 1) => `        <path d="${d}" stroke="${c}" stroke-width="${w}" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''}${op < 1 ? ` opacity="${op}"` : ''} marker-end="url(#${c === B ? 'b' : 'g'})"></path>`;
const rootTree = () => modTree(['› 呈现层|15', '› 视图状态层|3', '› 接入层|4', '› 模型层|12', '架构师|', 'AI|'].map((x) => { const [n, c] = x.split('|'); return `      <button class="ti i1"><span class="nm">${n}</span>${c ? `<span class="cnt mut">${c}</span>` : ''}</button>`; }).join('\n'));
const DEFS = `        <defs>
          <marker id="b" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L8,4L0,8z" fill="${B}"></path></marker>
          <marker id="g" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" fill="${G}"></path></marker>
        </defs>`;

// ---------- AggLine (B3 聚合线)
const without = (...ds) => GREY.filter((g) => !ds.includes(g));
fs.writeFileSync(OUT + '/AggLine.dc.html', page({
  title: '聚合线：呈现层 → 接入层', side: rootTree(), crumb: '根层：h5p-arch-desk',
  stage: [wires({ grey: without('M520 158V230', 'M552 230V158'), greyColor: '#E1E5EB', extra: [ln('M520 158V230', B, '', 3), lbl(448, 198, '查询 ×3'), ln('M552 230V158', G, '5 3', 1.6), lbl(560, 198, '通知 ×2', '#4D5767'),
    `        <g font-size="11" fill="#8B94A3" paint-order="stroke" stroke="#F6F7F9" stroke-width="3"><text x="176" y="198">×115</text><text x="360" y="350">×8</text><text x="176" y="348">×74</text><text x="526" y="348">×57</text></g>`].join('\n') }),
    actors({ arch: 'opacity:.5', ai: 'opacity:.5' }),
    bands({ present: { band: 'border-color:#2F6FE4', cls: { 项目列表主页: 'on', 项目视图: 'on' }, all: 'fade' }, state: { band: 'opacity:.45' }, access: { band: 'border-color:#2F6FE4', cls: { ModelSource: 'on' }, all: 'fade' }, model: { band: 'opacity:.45' } })].join('\n'),
  subj: '呈现层 → 接入层', kind: '线 · 3 条关系',
  body: `      <div class="sec"><h4>合起来在干什么</h4>
        <p class="lead">呈现层向接入层取数据：项目摘要、描述原文、源码。</p>
        <p class="mut" style="margin-top:4px">全部是查询 · 异步 · 经 HTTP</p>
      </div>
      <div class="sec"><h4>由哪几条组成</h4>
        <div class="grp">
          <div class="gh"><span>项目列表主页 → ModelSource 插件</span><span class="mut" style="font-weight:400">1 条</span></div>
          <div class="it"><span>取各项目摘要与健康度画卡片 <span class="mono mut">GET projects.json</span> <a href="#">去那层 ›</a></span></div>
        </div>
        <div class="grp" style="margin-top:8px">
          <div class="gh"><span>项目视图 → ModelSource 插件</span><span class="mut" style="font-weight:400">2 条</span></div>
          <div class="it"><span>取本项目描述原文交给会话加载 <span class="mono mut">GET models/…</span> <a href="#">去那层 ›</a></span></div>
          <div class="it"><span>取源码清单、文件与导出 <span class="mono mut">GET source/…</span> <a href="#">去那层 ›</a></span></div>
        </div>
      </div>
      <div class="sec"><h4>反方向</h4>
        <div class="lst"><div class="r"><span>接入层 → 呈现层：描述变了就推送 <span class="tg">通知 · 2 条</span></span><a href="#" class="k">看这根线 ›</a></div></div>
      </div>`,
}));

// ---------- DrillAccess (A5 + G-4 悬停)
const mbox = (l, t, w, txt, st = '', h = 36) => `      <div class="m" style="position:absolute;left:${l}px;top:${t}px;width:${w}px;height:${h}px;${st}"><span class="t">${txt}</span></div>`;
const parts = ['描述读取', '描述写入', '源码读取', '依赖提取', '治理存储', '源码历史'];
fs.writeFileSync(OUT + '/DrillAccess.dc.html', page({
  title: '下钻接入层、选中子模块',
  side: modTree(`      <button class="ti i1"><span class="nm">› 呈现层</span><span class="cnt mut">15</span></button>
      <button class="ti i1"><span class="nm">› 视图状态层</span><span class="cnt mut">3</span></button>
      <button class="ti i1"><span class="nm">▾ 接入层</span><span class="cnt mut">4</span></button>
      <button class="ti i2"><span class="nm">ModelSource 插件</span></button>
      <button class="ti i2"><span class="nm">命令行校验</span></button>
      <button class="ti i2"><span class="nm">agent 接口</span></button>
      <button class="ti i2 sel"><span class="nm">存取件</span><span class="cnt mut">6</span></button>
      <button class="ti i1"><span class="nm">› 模型层</span><span class="cnt mut">12</span></button>`),
  crumb: '根层 › 接入层',
  stage: [`      <svg class="wires" viewBox="0 0 708 856" aria-hidden="true">
${DEFS}
${[
    ln('M120 54V186', G, '', 1.4, 0.35), ln('M600 54V186', G, '', 1.4, 0.35),
    ln('M190 190V170H540V186', G, '5 3', 1.4, 0.35), lbl(365, 164, '借用查询核心 · 已登记', '#8B94A3', 'middle'),
    ln('M155 226V270H200V326'), ln('M355 226V326'), ln('M555 226V270H520V326'),
    lbl(208, 300, '读写'), lbl(363, 300, '读'), lbl(512, 300, '读', '#1E4FB0', 'end'),
    ln('M355 452V576', G, '', 1.6), lbl(363, 520, '只能依赖模型层', '#4D5767'),
  ].join('\n')}
      </svg>
      <div style="position:absolute;left:40px;top:110px;width:628px;height:420px;border:1.5px solid #1C2330;border-radius:12px;background:#FFFFFF"></div>
      <div style="position:absolute;left:40px;top:110px;width:628px;height:32px;border-bottom:1px solid #DDE1E7;border-radius:12px 12px 0 0;background:#F3F5F9;display:flex;align-items:center;padding:0 12px;box-sizing:border-box;font-weight:600;gap:8px">接入层 <span class="mut" style="font-weight:400;font-size:12px">一份能力，多种入口：三个入口都经存取件读写</span></div>
${mbox(80, 190, 150, 'ModelSource 插件', 'border-color:#1C2330;box-shadow:inset 0 0 0 1px #1C2330')}
${mbox(280, 190, 150, '命令行校验', 'border-color:#1C2330;box-shadow:inset 0 0 0 1px #1C2330')}
${mbox(480, 190, 150, 'agent 接口', 'border-color:#1C2330;box-shadow:inset 0 0 0 1px #1C2330;box-shadow:0 0 0 3px #FDE68A')}
      <div style="position:absolute;left:140px;top:330px;width:430px;height:122px;border:2px solid #2F6FE4;border-radius:10px;background:#E6EEFC;box-sizing:border-box;padding:8px 12px">
        <div style="font-weight:600;color:#1E4FB0;font-size:12.5px;margin-bottom:8px">存取件 <span style="font-weight:400;color:#4D5767">· 6 件 · 一类磁盘或 git 对象一件</span></div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${parts.map((p) => `<span style="height:28px;border:1px solid #9DBBF1;border-radius:6px;background:#fff;font-size:12px;display:flex;align-items:center;justify-content:center">${p}</span>`).join('')}</div>
      </div>
${mbox(30, 20, 180, '呈现层', 'background:#F3F5F9;opacity:.5;height:34px', 34)}
      <span class="ac" style="left:576px;top:28px;opacity:.5">AI</span>
${mbox(255, 580, 200, '模型层', 'background:#F3F5F9', 34)}
      <div style="position:absolute;left:470px;top:232px;width:220px;background:#1C2330;color:#fff;border-radius:8px;padding:8px 10px;font-size:12px;line-height:1.5;box-shadow:0 4px 12px rgb(15 23 42 / 18%)">
        <div style="color:#B8C0CC;font-size:11px">悬停 · 归类问句（给维护者）</div>自身不读写磁盘吗？<b>是</b>，经存取件
      </div>
      <div class="legend"><span><i style="background:#2F6FE4;height:3px"></i>选中存取件：一跳的线</span><span>其余变淡 · 行按依赖深度排</span></div>`].join('\n'),
  subj: '存取件', kind: '接入层 · 子模块 · 被共用',
  body: `      <div class="sec"><h4>是什么</h4>
        <p class="lead">读写磁盘与 git 的代码，按对象分件放在一处；三个入口不各写一套。</p>
        <dl class="kv" style="margin-top:8px"><dt>被谁用</dt><dd>ModelSource 插件 · 命令行校验 · agent 接口</dd><dt>依赖</dt><dd>只能依赖模型层 <span class="tg g">✓ 架构检查守着</span></dd></dl>
      </div>
      <div class="sec"><h4>里面怎么组织 <span style="font-weight:400">· 6 件</span></h4>
        <p style="font-size:12.5px">描述读取 · 描述写入 · 源码读取 · 依赖提取 · 治理存储 · 源码历史</p>
      </div>
      <div class="sec"><h4>守住什么</h4><p style="font-size:12.5px">调用外部命令只经 execFileSync 调 git，不经 shell <a href="#">加检查 ›</a></p></div>
      <div class="vis">A5 判断标准：下钻到模块、选中子模块时，大图本身就说清「三个入口 → 存取件」，面板里不再需要结构小图（已裁不做）。</div>`,
}));

// ---------- NoWires (E2 提醒 + A4 空态)
let d = fs.readFileSync(OUT + '/DrillIn.dc.html', 'utf8');
d = d.split('\n').filter((l) => !(l.includes('stroke="#2F6FE4"') || (l.includes('<text') && l.includes('fill="#1E4FB0"')))).join('\n');
d = d.replaceAll('border-color:#2F6FE4', 'border-color:#C3C9D3;border-style:dashed');
d = d.replace(/<div style="position:absolute;left:170px;top:172px[^\n]*<\/div>/, '<div style="position:absolute;left:170px;top:172px;width:380px;font-size:12px;color:#8A5608;background:#FDF3E1;border:1px solid #EBCB91;border-radius:8px;padding:6px 10px;box-sizing:border-box">关系都挂在 ModelSource 本体上，子模块还没有声明关系</div>');
d = d.replace(/<div class="legend">[\s\S]*?<\/div>\n/, '<div class="legend"><span><i style="background:#6B7585;height:2px"></i>本体的关系，接到框的标题栏（A4）</span><span><i style="border:1px dashed #C3C9D3;background:#fff"></i>没接线的子模块</span></div>\n');
d = d.replace('<title>下钻 ModelSource</title>', '<title>子模块没接线</title>');
d = d.replace('<div class="mut">接入层 · 模块 · 已下钻</div>', '<div class="mut">接入层 · 模块 · 已下钻 · E1 补关系之前</div>');
d = d.replace(/<button class="tab on" role="tab">图解<\/button><button class="tab" role="tab">描述<\/button><button class="tab" role="tab">核对<\/button>/, '<button class="tab" role="tab">图解</button><button class="tab" role="tab">描述</button><button class="tab on" role="tab">核对 <span class="cnt">1</span></button>');
d = d.replace(/<div class="body" style="gap:14px">[\s\S]*?\n    <\/div>\n    <div class="dlg">/, `<div class="body" style="gap:14px">
      <div class="sec"><h4>要处理 <span style="font-weight:400">· 1 项</span></h4>
        <div class="grp">
          <div class="it"><b><span class="tg w">提醒</span> 新增子模块没接线</b><span>关系都挂在 ModelSource 插件本体上，3 个子模块一条都没有：原则端点 · 个人记录端点 · 常驻服务与冷启动量测</span><span class="mut">可能是新加子模块时漏写了关系；代码里它们经 HTTP 或运行时注入有往来，按 import 的代码事实看不到</span><span class="lk"><a href="#">让智能体补关系 ›</a><a href="#">在图上定位 ›</a></span></div>
        </div>
      </div>
      <div class="sec"><h4>代码事实 <span style="font-weight:400">· 按 import 算</span></h4>
        <p style="font-size:12.5px">与描述一致 <span class="tg g">✓</span> <span class="mut">HTTP 调用方是否算进代码事实，下一轮评估（E4）</span></p>
      </div>
      <div class="src"><span>规则：父模块有关系、子模块全为零（E2，编号实现时定）</span></div>
    </div>
    <div class="dlg">`);
fs.writeFileSync(OUT + '/NoWires.dc.html', d);

// ---------- canvas.json
const cp = OUT + '/canvas.json';
const c = JSON.parse(fs.readFileSync(cp, 'utf8'));
const add = (k, b, after) => { c.boards[k] = { w: 1440, h: 900, ...b }; if (!c.order.includes(k)) c.order.splice(c.order.indexOf(after) + 1, 0, k); };
add('AggLine.dc.html', { x: 0, y: 2040, page: 'describe', title: 'B3 · 聚合线：呈现层 → 接入层（合起来在干什么、反方向）' }, 'SketchInspect.dc.html');
add('NoWires.dc.html', { x: 3040, y: 0, page: 'lines', title: 'E2 + A4 · 子模块没接线：框内一行说明、核对给提醒' }, 'DrillIn.dc.html');
add('DrillAccess.dc.html', { x: 4560, y: 0, page: 'lines', title: 'A5 · 下钻接入层、选中存取件：大图代替结构小图；归类问句进悬停' }, 'NoWires.dc.html');
c.notes.tLines.text = '图的清晰度（A1–A5、E1–E2）';
c.notes.tLines.maxW = 5960;
fs.writeFileSync(cp, JSON.stringify(c, null, 1));
