/** Static reader styles and browser logic. No API traffic or third-party assets. */

export const CSS = `:root{
  color-scheme:light;--bg:#fff;--paper:#fff;--quiet:#f6f7f8;--ink:#1c232b;--muted:#58616b;
  --line:#dfe3e6;--edge:#a5adb6;--wash:#e9f4ef;--accent:#056445;--danger:#ae3028;
  --post:#175da9;--put:#92510c;--patch:#713ba7
}
[data-theme="dark"]{
  color-scheme:dark;--bg:#151719;--paper:#191c1f;--quiet:#202428;--ink:#eceff2;--muted:#b0b7c0;
  --line:#373c42;--edge:#6b737d;--wash:#1b382f;--accent:#7cebb1;--danger:#ff9a91;
  --post:#89bfff;--put:#f8bc75;--patch:#cbabff
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.55 system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}
h1,h2,h3,h4,p,pre{margin:0}
h1,h2,h3{line-height:1.28;letter-spacing:-.02em}
h1{font-size:1.06rem;display:flex;align-items:baseline;gap:10px;min-width:0}
h2{font-size:clamp(1.3rem,2.2vw,1.63rem)}
h3{font-size:1.1rem;display:flex;align-items:baseline;gap:12px;margin-bottom:10px}
h4{font-size:.92rem;margin:16px 0 8px}
code,pre,kbd,.badge{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
button,input{font:inherit;color:inherit}
button{border:0;background:none;padding:0;cursor:pointer}
button:disabled{opacity:.55;cursor:default}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
header{background:var(--paper);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:3}
.bar,.layout{max-width:1380px;margin:auto;padding-inline:clamp(14px,3vw,44px)}
.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:54px;padding-block:6px}
.version,.count,.muted,.base,.stats,footer,#results{color:var(--muted);font-size:.82rem;letter-spacing:normal;font-weight:400}
.version{font-family:ui-monospace,monospace}
#theme{display:flex;flex-shrink:0;gap:14px;font-size:.82rem;color:var(--muted)}
#theme button{min-height:32px;font-weight:500}
#theme button:hover,#theme [aria-pressed="true"]{color:var(--ink);text-decoration:underline;text-underline-offset:5px;text-decoration-color:var(--accent);text-decoration-thickness:2px}
.layout{display:grid;grid-template-columns:258px minmax(0,1fr);gap:clamp(22px,3vw,42px)}
aside{border-right:1px solid var(--line);padding-right:14px;min-width:0}
.groups{position:sticky;top:56px;max-height:calc(100vh - 56px);overflow:auto;padding:28px 4px 8px}
.groups strong{display:block;font-size:.82rem;font-weight:500;color:var(--muted);margin:0 8px 8px}
.chips{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
.chip{display:flex;justify-content:space-between;align-items:center;gap:8px;text-align:left;padding:7px 8px;border-radius:3px;font-weight:550}
.chip[aria-pressed=true],nav a[aria-current]{color:var(--accent);background:var(--wash)}
.chip span{color:var(--muted);font-size:.77rem;font-weight:400;font-variant-numeric:tabular-nums}
main{min-width:0;padding-block:30px}
.intro{display:flex;align-items:baseline;justify-content:space-between;gap:8px 16px;flex-wrap:wrap}
.stats{display:flex;gap:14px;flex-wrap:wrap;font-variant-numeric:tabular-nums}
.stats b{color:var(--ink);font-weight:550}
.base{margin-top:10px}
.base code{color:var(--ink);margin-left:6px}
.description{margin-top:8px;max-width:76ch;color:var(--muted)}
.toolbar{display:flex;align-items:center;gap:16px;margin-block:22px}
.search{display:flex;align-items:center;gap:8px;flex:1;color:var(--muted);background:var(--paper);padding-inline:9px;border:1px solid var(--edge);border-radius:3px}
.search:focus-within{border-color:var(--accent);outline:1px solid var(--accent)}
#search{min-width:0;width:100%;height:36px;background:none;border:none;outline:none;color:var(--ink)}
#search::placeholder{color:var(--muted)}
#expand,#reset{font-weight:550;color:var(--accent);min-height:36px}
#expand:hover,#reset:hover{text-decoration:underline}
section.tag{margin-top:28px}
.path-group{border-top:1px solid var(--line)}
details.op{border-bottom:1px solid var(--line);scroll-margin-top:78px}
summary{cursor:pointer;list-style:none;padding:12px 8px}
summary::-webkit-details-marker{display:none}
summary:hover,.chip:hover,details.op[open]>summary{background:var(--quiet)}
.row{display:grid;grid-template-columns:62px minmax(0,1fr) minmax(0,1fr) auto 14px;gap:12px;align-items:center}
.row:after{content:'';width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
details[open] .row:after{transform:rotate(225deg)}
.badge{color:var(--muted);font-size:.79rem;font-weight:700;line-height:1.5}
.badge[data-method=GET]{color:var(--accent)}
.badge[data-method=POST]{color:var(--post)}
.badge[data-method=PUT]{color:var(--put)}
.badge[data-method=PATCH]{color:var(--patch)}
.badge[data-method=DELETE]{color:var(--danger)}
.path{font-size:.9rem;font-weight:600}
.op-summary{color:var(--muted);font-size:.88rem}
.flags{display:flex;gap:10px;align-items:center;color:var(--muted)}
.lock{position:relative;border:1.5px solid currentColor;width:13px;height:10px;border-radius:2px;margin-top:5px}
.lock:before{content:'';position:absolute;bottom:100%;left:1.5px;width:6px;height:6px;border:1.5px solid currentColor;border-bottom:none;border-radius:6px 6px 0 0}
.deprecated{color:var(--danger);font-size:.8rem}
.op-body{padding:0 8px 20px}
.op-desc{padding-top:12px}
.table-wrap,pre{overflow:auto;max-height:28rem;border:1px solid var(--line);border-radius:3px}
pre{background:var(--quiet);padding:12px;font-size:13px;margin-top:8px}
table{width:100%;border-collapse:collapse;font-size:.85rem}
th,td{text-align:left;vertical-align:top;padding:8px 10px}
th{background:var(--quiet);white-space:nowrap;color:var(--muted);font-weight:550}
td{border-top:1px solid var(--line)}
td code{white-space:pre-wrap;font-size:.8rem}
td:first-child{font-weight:600}
.table-wrap[aria-label="Parameters"] td:nth-child(2){white-space:nowrap}
.empty{padding:32px 0;text-align:center}
footer{padding:18px 0;border-top:1px solid var(--line);margin-top:32px}
@media (prefers-reduced-motion:no-preference){
  summary,button{transition:background .16s,color .16s}
  .row:after{transition:transform .18s}
  details[open] .op-body{animation:reveal .18s ease-out}
  @keyframes reveal{from{opacity:0;transform:translateY(-4px)}}
}
@media(min-width:981px){.path.full{grid-column:2/4}}
@media(max-width:980px){
  .layout{grid-template-columns:220px minmax(0,1fr)}
  .row{grid-template-columns:70px minmax(0,1fr) auto 12px;gap:8px}
  .row:after{grid-area:1/4}
  .op-summary{grid-row:2;grid-column:2/-1}
  .toolbar{flex-wrap:wrap;gap:8px}
  .search{flex-basis:100%}
  #expand{margin-left:auto;border:0}
}
.bar h1{margin-right:auto}
.layout.wide{display:block}
#menu,.fold,.close{display:grid;place-items:center;border-radius:3px;width:34px;min-height:34px;flex:none}
#menu{color:var(--muted)}
#menu:hover,.fold:hover,.close:hover,nav a:hover{background:var(--quiet)}
.branch{display:flex;align-items:center;gap:4px}
.branch .chip{flex:1;min-width:0}
.fold:before{content:'';width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
.fold[aria-expanded=true]:before{transform:rotate(45deg)}
nav{border-left:1px solid var(--line);padding-left:6px;margin:0 0 8px 10px}
nav a{display:flex;align-items:baseline;gap:8px;padding:6px 5px;font:12px/1.55 ui-monospace,monospace;border-radius:3px;text-decoration:none;color:var(--ink)}
nav .badge{font-size:11px;min-width:47px}
.op-tools{display:flex;align-items:center;gap:18px;padding-top:14px;font-size:.9rem}
.op-tools a{color:var(--accent);text-underline-offset:3px}
dialog{color:inherit;background:var(--paper);border:1px solid var(--edge);padding:0;border-radius:5px}
dialog::backdrop{background:rgb(13 18 24 / .36)}
body:has(dialog[open]){overflow:hidden}
#drawer{margin:0;width:min(340px,92vw);height:100%;max-height:100%;border-radius:0;padding:14px}
#drawer .groups{position:static;max-height:none;padding-top:10px}
#drawer .close{margin-left:auto}
.close{font-size:24px}
@media(prefers-reduced-motion:no-preference){
  .fold:before{transition:transform .15s}
  dialog[open]{animation:reveal .16s ease-out}
  #drawer[open]{animation:slide .15s ease-out}
  @keyframes slide{from{transform:translateX(-24px);opacity:.65}}
}
@media(max-width:760px){
  header{position:static}
  .bar{flex-wrap:wrap;gap:0 8px}
  #theme button,#menu,.close,.fold,.chip{min-height:40px}
  #search{height:40px;font-size:16px}
  .layout{display:block}
  aside{border-right:0;padding:0}
  .groups{position:static;max-height:none;padding:16px 0 0}
  kbd{display:none}
  #theme{margin-left:auto}
  main{padding-block:20px}
  .toolbar{margin:16px 0 8px}
  section.tag{margin-top:14px}
  .op-body,summary{padding:12px 4px}
  .op-body{padding-top:1px}
  .row{grid-template-columns:58px minmax(0,1fr) 10px}
  .row:after{grid-area:1/3}
  .flags{grid-area:2/1;flex-direction:column;gap:2px}
  .flags:empty{display:none}
  .op-summary{align-self:center}
  .deprecated{font-size:.7rem}
  .table-wrap{font-size:13px}
  .table-wrap table{min-width:440px}
}
@media(max-width:360px){
  .bar{display:grid;grid-template-columns:auto minmax(0,1fr)}
  #theme{grid-column:2;margin-left:0}
}
.versions{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;font-size:.82rem;color:var(--muted);margin-bottom:12px}
.versions a,#versions-found a{color:var(--accent);text-underline-offset:3px}
.versions a[aria-current]{color:var(--ink);font-weight:600;text-decoration:none}
#versions-found,#schemas{margin-top:22px}
#versions-found a:not([hidden]){display:block;padding-block:6px}
#schemas details,.aux{border-top:1px solid var(--line);margin-top:12px}
.aux summary,#schemas summary{padding:9px 4px}
.tag+.aux{border:0}
.aux summary:before,#schemas summary:before{content:'▸ ';color:var(--accent)}
.aux[open]>summary:before,#schemas [open]>summary:before{content:'▾ '}
.aux pre{white-space:pre-wrap}
.media-name{display:block;font-weight:600}
.media-name:not(:first-child){margin-top:12px}
@media print{
  header{position:static}
  #theme,.toolbar,aside,#menu,.op-tools,dialog{display:none}
  .layout{display:block}
  details.op{break-inside:avoid}
  pre,.table-wrap{max-height:none;overflow:visible;white-space:pre-wrap}
}`

/** Resolve the preference before CSS is parsed; storage may be unavailable on file: URLs. */
export const THEME_INIT = `(function(){
  var mode = 'system';
  try { mode = localStorage.getItem('api-docs-theme'); } catch (_) {}
  if (mode !== 'dark' && mode !== 'light') mode = 'system';
  var root = document.documentElement;
  root.dataset.mode = mode;
  root.dataset.theme = mode === 'system'
    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : mode;
})();`

/** Use the same navigation tree in the sidebar and the native mobile dialog. */
const NAVIGATION = `  var panel = document.getElementById('sidebar');
  var rail = panel.querySelector('.groups');
  var menu = document.getElementById('menu');
  var drawer = document.getElementById('drawer');
  var mobile = window.matchMedia && window.matchMedia('(max-width: 760px)');
  var collapsed = false;

  function layout() {
    var narrow = mobile && mobile.matches;
    if (!narrow && drawer.open) drawer.close();
    if (narrow && rail.parentNode !== drawer) drawer.append(rail);
    if (!narrow && rail.parentNode !== panel) panel.append(rail);
    panel.hidden = !!narrow || collapsed;
    panel.parentNode.classList.toggle('wide', panel.hidden);
    menu.setAttribute('aria-controls', narrow ? 'drawer' : 'sidebar');
    menu.setAttribute('aria-expanded', String(narrow ? drawer.open : !collapsed));
    menu.title = menu.getAttribute('aria-expanded') === 'true' ? 'Hide navigation' : 'Show navigation';
    menu.setAttribute('aria-label', menu.title);
  }
  menu.onclick = function(){
    if (mobile && mobile.matches) drawer.showModal();
    else collapsed = !collapsed;
    layout();
  };
  drawer.querySelector('button').onclick = function(){ drawer.close(); };
  drawer.addEventListener('close', layout);
  if (mobile && mobile.addEventListener) mobile.addEventListener('change', layout);
  layout();

  // The rail and the operation permalink share one stable fragment. Only send
  // focus into an operation after an explicit navigation, never while filtering.
  groups.forEach(function(group, index){
    var chip = chips[index + 1];
    var links = document.createElement('nav');
    var fold = document.createElement('button');
    var branch = document.createElement('div');
    var label = group.el.dataset.group;
    links.id = 'links-' + index;
    links.setAttribute('aria-label', label);
    fold.className = 'fold';
    fold.setAttribute('aria-controls', links.id);
    fold.setAttribute('aria-label', 'Endpoints in ' + label);
    function reveal(open) {
      links.hidden = !open;
      fold.setAttribute('aria-expanded', String(open));
    }
    fold.onclick = function(){ reveal(links.hidden); };
    chip.addEventListener('click', function(){ reveal(true); });
    branch.className = 'branch';
    chip.before(branch);
    branch.append(chip, fold);
    branch.after(links);
    reveal(index === 0 || groups.length < 5);
    group.items.forEach(function(item){
      var link = document.createElement('a');
      var path = item.querySelector('.path').textContent;
      var method = item.querySelector('.badge').cloneNode(true);
      link.href = '#' + encodeURIComponent(item.id);
      link.title = item.querySelector('.op-summary')?.textContent || path;
      link.append(method, document.createTextNode(path));
      links.append(link);
      var actions = document.createElement('div');
      var anchor = document.createElement('a');
      actions.className = 'op-tools';
      anchor.href = link.hash;
      anchor.textContent = 'Permalink';
      actions.append(anchor);
      item.querySelector('.op-body').prepend(actions);
      function repeat() {
        if (drawer.open) drawer.close();
        if (location.hash === link.hash) follow();
      }
      link.onclick = anchor.onclick = repeat;
    });
  });

  function follow(){
    var item;
    try { item = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (_) {}
    if (!item || !item.matches('details.op')) {
      rail.querySelectorAll('a[aria-current]').forEach(function(link){ link.removeAttribute('aria-current'); });
      return;
    }
    if (!visible.includes(item)) {
      selected = chips[0];
      search.value = '';
      apply();
    }
    rail.querySelectorAll('a').forEach(function(link){
      if (link.hash === location.hash) {
        if (link.parentNode.hidden) link.parentNode.previousElementSibling.querySelector('.fold').click();
        link.setAttribute('aria-current', 'location');
      } else link.removeAttribute('aria-current');
    });
    item.open = true;
    item.querySelector('summary').focus({preventScroll:true});
    if (item.scrollIntoView) item.scrollIntoView({block:'start'});
    updateExpand();
  }
  window.addEventListener('hashchange', follow);
  follow();`

export const SCRIPT = `(function(){
  var root = document.documentElement;
  var media = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  var modes = document.querySelectorAll('#theme button');
  function updateTheme() {
    var mode = root.dataset.mode;
    root.dataset.theme = mode === 'system' ? (media && media.matches ? 'dark' : 'light') : mode;
    modes.forEach(function(button){
      button.setAttribute('aria-pressed', String(mode === button.dataset.mode));
    });
  }
  modes.forEach(function(button){
    button.addEventListener('click', function(){
      root.dataset.mode = button.dataset.mode;
      updateTheme();
      try { localStorage.setItem('api-docs-theme', root.dataset.mode); } catch (_) {}
    });
  });
  if (media && media.addEventListener) media.addEventListener('change', updateTheme);
  updateTheme();

  var search = document.getElementById('search');
  var empty = document.getElementById('empty');
  var results = document.getElementById('results');
  var expand = document.getElementById('expand');
  var chips = document.querySelectorAll('.chip');
  var selected = chips[0];
  var matches = document.getElementById('versions-found');
  var schemas = document.getElementById('schemas');
  var index = new Map();
  function searchable(item) {
    if (!index.has(item)) {
      var extra = Array.from(item.querySelectorAll('td,h4,.media-name,.auth-info'), function(el){
        return el.textContent;
      });
      index.set(item, [item.dataset.search, document.querySelector('.version').textContent].concat(extra).join(' ').toLowerCase());
    }
    return index.get(item);
  }
  var visible = [];
  var groups = Array.from(document.querySelectorAll('section.tag'), function(section){
    return {
      el: section, count: section.querySelector('.count'),
      items: Array.from(section.querySelectorAll('details.op'))
    };
  });

  function count(n) { return n + (n === 1 ? ' endpoint' : ' endpoints'); }
  function updateExpand() {
    expand.disabled = visible.length === 0;
    expand.textContent = !expand.disabled && visible.every(function(el){return el.open;})
      ? 'Collapse all' : 'Expand all';
  }

  function apply() {
    var q = search.value.trim().toLowerCase();
    var terms = q.split(/\\s+/);
    function test(text) { return terms.every(function(word){ return text.includes(word); }); }
    visible = [];
    chips.forEach(function(chip){
      chip.classList.toggle('active', chip === selected);
      chip.setAttribute('aria-pressed', String(chip === selected));
    });
    groups.forEach(function(group){
      var total = 0;
      var active = selected === chips[0] || group.el.dataset.group === selected.dataset.tag;
      group.items.forEach(function(item){
        var show = active && (!q || test(searchable(item)));
        item.style.display = show ? '' : 'none';
        if (show) { visible.push(item); total++; }
      });
      group.el.style.display = total ? '' : 'none';
      group.count.textContent = count(total);
    });
    var others = 0;
    [matches, schemas].forEach(function(section){
      if (!section) return;
      var n = 0;
      section.querySelectorAll('[data-index]').forEach(function(node){
        node.hidden = (!q && section === matches) || (!!q && !test(node.dataset.index + (section === schemas ? " " + node.textContent.toLowerCase() : "")));
        if (!node.hidden) n++;
      });
      section.hidden = !n;
      if (q) others += n;
    });
    empty.hidden = visible.length !== 0 || others !== 0;
    results.textContent = count(visible.length);
    updateExpand();
  }

  chips.forEach(function(chip){
    chip.addEventListener('click', function(){
      if (drawer.open) drawer.close();
      selected = chip;
      apply();
      // The sticky group rail may have been used far below the first result.
      if (search.getBoundingClientRect().top < 0 && search.scrollIntoView) {
        search.scrollIntoView({block:'center'});
      }
    });
  });
  search.addEventListener('input', apply);
  document.addEventListener('keydown', function(event){
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || document.querySelector('dialog[open]')) return;
    if (event.key === '/' && event.target !== search) {
      event.preventDefault();
      search.focus();
    } else if (event.key === 'Escape' && event.target === search) {
      search.value = '';
      apply();
    }
  });
  document.getElementById('reset').addEventListener('click', function(){
    selected = chips[0];
    search.value = '';
    apply();
    search.focus();
  });
  expand.addEventListener('click', function(){
    var open = visible.some(function(item){return !item.open;});
    visible.forEach(function(item){item.open = open;});
    updateExpand();
  });
  // Opening a large group emits one toggle per row. Recount at most once per frame.
  var queued = false;
  document.addEventListener('toggle', function(event){
    if (!window.requestAnimationFrame) return updateExpand();
    if (event.target.matches('details.op') && !queued) {
      queued = true;
      window.requestAnimationFrame(function(){ queued = false; updateExpand(); });
    }
  }, true);

  apply();
  window.addEventListener('pageshow', apply);
${NAVIGATION}
})();`
