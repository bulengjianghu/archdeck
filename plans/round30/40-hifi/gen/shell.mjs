export const ICONS = {
  模块: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect>',
  场景: '<path d="M4 6h10M4 12h16M4 18h12"></path><path d="M17 4l3 2-3 2"></path>',
  原则: '<circle cx="12" cy="12" r="9"></circle><path d="M15.5 8.5l-2 5-5 2 2-5z"></path>',
  设计: '<path d="M4 20l4-1 11-11-3-3L5 16l-1 4z"></path><path d="M14 6l3 3"></path>',
  文件: '<path d="M6 3h8l4 4v14H6z"></path><path d="M14 3v4h4"></path>',
};
export const rail = (on) => `<nav class="rail" aria-label="竖栏">\n${Object.entries(ICONS).map(([k, p]) => `    <button class="rb${k === on ? ' on' : ''}" aria-label="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${p}</svg>${k}</button>`).join('\n')}\n  </nav>`;
export const DEF = {
  present: ['项目列表主页', '项目视图', '时序图', '画布', '属性面板', '+10 其他'],
  state: ['DeskState', '状态规则', 'Layout'],
  access: ['ModelSource', 'agent 接口', '+2 其他'],
  model: ['Projector', '场景投影', '架构治理', '加载流水线', '类型与Schema', '+7 其他'],
};
const BAND = {
  present: { name: '呈现层', n: 15, style: 'left:20px;top:80px;width:668px' },
  state: { name: '视图状态层', n: 3, style: 'left:20px;top:230px;width:320px', w: 90 },
  access: { name: '接入层', n: 4, style: 'left:368px;top:230px;width:320px', w: 90 },
  model: { name: '模型层', n: 12, style: 'left:20px;top:380px;width:668px' },
};
// o: {present:{cls:{name:'sel'}, band:'opacity:.5', note:'…'}, ...}
export function bands(o = {}) {
  return Object.entries(BAND).map(([k, b]) => {
    const c = o[k] || {};
    const mods = DEF[k].map((nm) => {
      const cls = ['m', nm.startsWith('+') ? 'more' : '', (c.cls || {})[nm] || c.all || ''].filter(Boolean).join(' ');
      const badge = (c.n || {})[nm] != null ? `<span class="n">${c.n[nm]}</span>` : '';
      return `<button class="${cls}"${b.w ? ` style="width:${b.w}px"` : ''}><span class="t">${nm}</span>${badge}</button>`;
    }).join('');
    return `      <div class="band2" style="${b.style}${c.band ? ';' + c.band : ''}">
        <div class="bh"><span${c.hd ? ` style="${c.hd}"` : ''}>${b.name}</span><span class="mut" style="font-weight:400">${c.note ?? b.n + ' 个模块'}</span></div>
        <div class="mods">${mods}</div>
      </div>`;
  }).join('\n');
}
export const GREY = ['M354 62V80', 'M170 158V230', 'M520 158V230', 'M552 230V158', 'M354 158V380', 'M170 308V380', 'M520 308V380', 'M340 270H368', 'M650 49H698V262H688'];
export function wires({ grey = GREY, greyColor = '#E1E5EB', extra = '' } = {}) {
  return `      <svg class="wires" viewBox="0 0 708 856" aria-hidden="true">
        <defs>
          <marker id="a" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" fill="#C9CFD8"></path></marker>
          <marker id="b" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L8,4L0,8z" fill="#2F6FE4"></path></marker>
          <marker id="g" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" fill="#6B7585"></path></marker>
        </defs>
        <g stroke="${greyColor}" stroke-width="1.4" fill="none" marker-end="url(#a)">${grey.map((d) => `<path d="${d}"></path>`).join('')}</g>
${extra}
      </svg>`;
}
export const actors = (o = {}) => `      <span class="ac" style="left:310px;top:36px;${o.arch ?? ''}">架构师</span>
      <span class="ac" style="left:606px;top:36px;${o.ai ?? ''}">AI</span>`;
export const head = (crumb, extra = '') => `<div class="head">
      <span class="crumb">${crumb}</span><span class="sp"></span>${extra}
      <button class="btn">代码 ▾ 关</button>
      <button class="btn">显示 ▾</button>
      <button class="btn">搜索 <span class="kbd">⌘K</span></button>
      <button class="btn" aria-label="更多">…</button>
    </div>`;
export const modTree = (sel) => `<div class="pg"><b>模块</b><button class="btn ghost" style="height:24px">筛选</button></div>
    <div class="tree">
      <button class="ti"><span class="nm">▾ h5p-arch-desk</span></button>
${sel}
    </div>`;
export function page({ title, rail: r = '模块', side, crumb, headExtra = '', stage, subj, kind, tabs = ['图解', '描述', '核对'], tabOn = '描述', body, chip, dlg = true }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="./hifi.css">
<link rel="stylesheet" href="./r30.css">
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
</style>
</helmet>
<div class="app">
  ${rail(r)}

  <aside class="side" aria-label="侧栏">
    <div class="sh"><div class="pn">h5p-arch-desk</div><div class="sub">当前版本 · c9b6d053</div></div>
    ${side}
  </aside>

  <main class="cv">
    ${head(crumb, headExtra)}
    <div class="stage">
${stage}
    </div>
  </main>

  <section class="dock" aria-label="视图区">
    <div class="subj"><div class="st">${subj}</div><div class="mut">${kind}</div></div>
    <div class="tabs" role="tablist">${tabs.map((t) => `<button class="tab${t.replace(/<[^>]+>/g, '').trim().startsWith(tabOn) ? ' on' : ''}" role="tab">${t}</button>`).join('')}</div>
    <div class="body" style="gap:14px">
${body}
    </div>
${dlg ? `    <div class="dlg">
      <div class="seg" role="group" aria-label="对话方式"><button class="on">问一问</button><button>说一说</button></div>
      <label class="sr" for="ask">问一问</label>
      <div class="inp"><textarea id="ask" rows="1" placeholder="问一问…"></textarea><button class="btn pri send" aria-label="发送"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"></path></svg></button></div>
      <span class="chip">关于：${chip ?? subj.replace(/<[^>]+>/g, '')}</span>
    </div>` : ''}
  </section>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":1440,"height":900}}'>
class Component extends DCLogic {
renderVals() { return {}; }
}
</script>
</body>
</html>
`;
}
