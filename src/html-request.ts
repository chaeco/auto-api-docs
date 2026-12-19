/** Generate just the browser features needed by this contract. Never emit this
 * module's scripts or controls for a read-only document. */
import type { ApiDoc } from './types'
import { accessScript } from './html-access'
import { fieldScript } from './html-fields'
import { snippetScript } from './html-snippets'

export function requestAssets(doc: ApiDoc) {
  const fields = doc.operations.some(op => op.parameters.length || op.requestBody)
  const access = Boolean(doc.servers?.length || doc.security?.length || doc.operations.some(op => op.security?.length || op.requiresAuth || op.servers?.length))
  return {
    ui: REQUEST_UI,
    css: REQUEST_CSS + (fields || access ? MENU_CSS : ''),
    script: `<script>${script(fields, access)}</script>`,
  }
}

// Keep request UI and code separate so read-only output omits both at build time.
const REQUEST_UI = `<dialog id="request" aria-labelledby="request-title">
  <div class="window-head">
    <h2 id="request-title"><code id="request-path"></code></h2>
    <button class="close" aria-label="Close request" autofocus>×</button>
  </div>
  <div class="workbench">
    <div class="composer">
      <fieldset>
        <legend>Request</legend>
        <div id="environments"></div>
        <label class="destination">Base URL<input id="server" type="url" spellcheck="false" autocomplete="off" placeholder="https://your-api.example" required></label>
        <div id="credentials"></div>
        <div id="params"></div>
        <label>Headers <small>One per line</small>
          <textarea id="headers" rows="2" autocomplete="off" spellcheck="false" placeholder="Accept: application/json"></textarea>
        </label>
        <div id="body-settings" hidden>
          <div class="choices">
            <label>Content type<select id="content-type"></select></label>
            <label>Example<select id="example"></select></label>
            <label>Body editor<select id="body-mode"><option value="fields">Fields</option><option value="raw">JSON</option></select></label>
          </div>
          <p id="body-help" class="muted"></p>
          <div id="body-fields"></div>
        </div>
        <label id="payload">Body <small id="media"></small>
          <textarea id="body" rows="5" autocomplete="off" spellcheck="false"></textarea>
        </label>
      </fieldset>
      <p id="notice" class="muted"></p>
      <div class="controls"><button id="send" class="primary">Send</button><button id="cancel" hidden>Cancel</button></div>
    </div>
    <div class="result">
      <h3>Response</h3>
      <p id="outcome" role="status" aria-live="polite"></p>
      <pre id="output" tabindex="0" hidden></pre>
      <details id="metadata" hidden><summary>Response headers</summary><pre tabindex="0"></pre></details>
      <div class="samples">
        <h3>Request code</h3>
        <button id="curl" aria-controls="code-view" aria-pressed="false">cURL</button>
        <button id="fetch-code" aria-controls="code-view" aria-pressed="false">fetch</button>
      </div>
      <div id="code-view" hidden>
        <p class="muted">Input values and files are redacted. Check the destination before sharing.</p>
        <textarea id="snippet" rows="9" readonly spellcheck="false" aria-label="Redacted request code"></textarea>
        <button id="copy-code">Copy</button>
      </div>
    </div>
  </div>
</dialog>`

// Decorative only: the native select handles every pointer and keyboard event.
function chevron(hex: string) {
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 9 6'%3E%3Cpath d='m1 1 3.5 3.5L8 1' fill='none' stroke='%23${hex}' stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`
}

// Do not ship select-only styles or sizing code to simple, parameter-free APIs.
const MENU_CSS = `.composer select{
  /* Keep the native menu. The 9px chevron starts 7px after the selected text. */
  appearance:none;field-sizing:content;width:auto;max-width:100%;justify-self:start;
  font:400 .84rem/1.4 system-ui;padding:4px 24px 4px 8px;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;
  background:var(--quiet) ${chevron('58616b')} no-repeat right 8px center/9px 6px
}
[data-theme=dark] .composer select{background-image:${chevron('b0b7c0')}}
@media(forced-colors:active){
  .composer select,[data-theme=dark] .composer select{appearance:auto;background-image:none;padding-right:6px}
}
.composer select:hover{border-color:var(--muted)}
@media(max-width:760px){.composer select{font-size:16px}}`

const MENU_SCRIPT = String.raw`
  // Older engines size a select for its longest option. Measure only the displayed
  // label; recompute after dependent selects have been recreated by the form.
  const contentSizing = window.CSS?.supports?.('field-sizing', 'content');
  function fitMenus(){
    if (!dialog.open) return;
    const ruler = contentSizing ? null : document.createElement('span');
    if (ruler) {
      ruler.style.cssText = 'position:fixed;visibility:hidden;white-space:pre';
      dialog.append(ruler);
    }
    dialog.querySelectorAll('select').forEach(menu => {
      const label = menu.selectedOptions[0]?.label || '';
      menu.title = label;
      if (!ruler || !menu.getClientRects().length) return;
      const style = getComputedStyle(menu);
      ruler.style.font = style.font;
      ruler.textContent = label;
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
      menu.style.width = Math.ceil(ruler.getBoundingClientRect().width + padding + borders) + 'px';
    });
    ruler?.remove();
  }
  dialog.addEventListener('change', e => { if (e.target.matches('select')) fitMenus(); });
  if (!contentSizing) window.addEventListener('resize', fitMenus);
`

const REQUEST_CSS = `.primary{padding:6px 13px;background:var(--accent);color:var(--paper);font-weight:600;border-radius:3px}
#request{width:min(1056px,95vw);max-height:92vh;max-height:92dvh}
.window-head{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:14px;padding:8px 18px;background:var(--paper);border-bottom:1px solid var(--line)}
.window-head h2{min-width:0;font-size:1rem;letter-spacing:0;max-height:4em;overflow:auto}
.window-head .close{margin-left:auto}
.workbench{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr)}
.composer,.result{padding:18px 20px;min-width:0}
.composer fieldset{margin:0;padding:0;border:0;min-width:0}
.composer legend,.result h3{padding:0;font:600 .94rem/1.4 system-ui;margin:0}
.composer label:not([hidden]){display:block;min-width:0;font-size:.82rem;font-weight:500;margin-top:11px}
.composer small{color:var(--muted);font-size:.76rem;font-weight:400;margin-left:6px}
.composer input,.composer textarea,.composer select,#snippet{
  display:block;min-width:0;width:100%;margin-top:4px;border:1px solid var(--edge);border-radius:3px;
  color:var(--ink);background-color:var(--paper);font:13px/1.5 ui-monospace,monospace;padding:5px 8px
}
.composer textarea,#snippet{resize:vertical}
.composer input,.composer select{min-height:32px}
.composer :is(input,textarea,select):focus,#snippet:focus{border-color:var(--accent);outline:1px solid var(--accent);outline-offset:0}
.composer :is(input,textarea)::placeholder{color:var(--muted);opacity:1}
.composer :is(input,textarea,select),.result :is(button,textarea,pre){scroll-margin-top:60px}
.composer label.destination,#environments label,#credentials label{
  display:grid;align-items:center;grid-template-columns:min(10rem,35%) minmax(0,1fr);
  column-gap:10px;margin-top:9px
}
#environments small:empty,#credentials small:empty{display:none}
.composer .destination input,#environments :is(select,input),#credentials :is(select,input){margin:0}
#params,#body-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,178px),1fr));gap:0 12px}
.choices{display:flex;gap:10px}
.choices label{flex:1}
.choices label:first-child{flex:1.5}
#notice,.controls,#metadata{margin-top:12px}
.controls{display:flex;align-items:center;gap:18px}
#cancel{color:var(--danger);font-weight:600}
.result{background:var(--quiet);border-left:1px solid var(--line)}
.samples{display:flex;align-items:center;gap:15px;padding-top:10px;margin-top:18px;border-top:1px solid var(--line)}
.samples h3{margin-right:auto}
.samples button,#copy-code{color:var(--accent);font:550 .82rem/1.4 system-ui;min-height:32px}
.samples button[aria-pressed=true],.samples button:hover,#copy-code:hover{text-decoration:underline;text-underline-offset:4px}
#copy-code{margin-top:4px}
#snippet{white-space:pre-wrap;overflow-wrap:anywhere}
#body-help:not(:empty),#credentials p,#code-view p{margin-top:6px}
#credentials input{font-family:system-ui}
.composer input[type=file]{white-space:normal}
#body-settings{margin-top:14px;border-top:1px solid var(--line)}
.result pre{background:transparent;white-space:pre-wrap;overflow-wrap:anywhere;border:0;border-radius:0;padding:2px 0}
#outcome{font-size:.86rem;margin-top:8px;color:var(--muted)}
.result:has(#output:not([hidden])) #outcome:not(.error){font:600 .86rem/1.55 ui-monospace,monospace;color:var(--accent)}
#outcome.error{color:var(--danger)}
#metadata summary{list-style:disclosure-closed inside;padding:3px 0;font-size:.82rem}
#metadata[open] summary{list-style:disclosure-open inside}
@media(min-width:761px){
  #request[open]{display:grid;grid-template-rows:auto minmax(0,1fr);overflow:hidden}
  .workbench{min-height:0}
  .composer,.result{overflow:auto;overscroll-behavior:contain;min-height:0}
}
@media(min-width:761px) and (max-width:960px){
  .choices{display:block}
  .composer .choices label:not([hidden]){display:grid;grid-template-columns:7.3rem minmax(0,1fr);gap:10px;align-items:center}
  .choices select{margin-top:0}
}
@media(max-width:760px){
  #request{width:100%;max-width:100%;max-height:100vh;max-height:100dvh;border:0;border-radius:0}
  .workbench,.choices{display:block}
  .window-head{padding:5px 12px}
  .window-head h2{font-size:.92rem}
  .composer,.result{padding:15px}
  .result{border-left:0;border-top:1px solid var(--line)}
  .composer label.destination,#environments label,#credentials label{display:block}
  .composer .destination input,#environments :is(select,input),#credentials :is(select,input){margin-top:4px}
  .composer input,.composer textarea,#snippet{font-size:16px}
  #server{font-family:system-ui}
  .composer input,.composer select,.samples button,#copy-code,.primary,#cancel{min-height:40px}
}
@media print{#request,.try{display:none}}`

function script(fields: boolean, access: boolean): string {
  return String.raw`(function(){
  const get = id => document.getElementById(id);
  const dialog = get('request');
  const server = get('server');
  const params = get('params');
  const body = get('body');
  const headers = get('headers');
  const send = get('send');
  const cancel = get('cancel');
  const metadata = get('metadata');
  const output = get('output');
  let method, route, media, pending;

  function addLabel(parent, text, input, hint){
    const label = document.createElement('label');
    const small = document.createElement('small');
    small.textContent = hint || '';
    label.append(text, small, input);
    parent.append(label);
  }
  ${fields ? fieldScript : ''}
  ${access ? accessScript : ''}
  ${snippetScript}

  ${fields || access ? MENU_SCRIPT : ''}
  // Changing destinations must not reuse free-form headers either.
  server.addEventListener('input', () => { headers.value = ''; });

  function show(message, error) {
    get('outcome').textContent = message;
    get('outcome').classList.toggle('error', !!error);
    if (error && dialog.open && window.matchMedia && window.matchMedia('(max-width: 760px)').matches) {
      get('outcome').scrollIntoView?.({block:'center'});
    }
  }

  function resetResponse(){
    metadata.hidden = output.hidden = true;
    metadata.open = false;
    metadata.querySelector('pre').textContent = output.textContent = '';
    show('No request sent.');
    dialog.querySelector('.result').scrollTop = 0;
  }

  function busy(value){
    const restore = document.activeElement === send || document.activeElement === cancel;
    dialog.querySelector('fieldset').disabled = send.disabled = value;
    cancel.hidden = !value;
    if (restore && dialog.open) (value ? cancel : send).focus({preventScroll:true});
  }

  function stop(){
    if (!pending) return;
    pending.abort();
    pending = null;
    busy(false);
    show('Request cancelled. The server may already have received it.');
  }

  function clear(){
    stop();
    params.replaceChildren();
    hideSnippet();
    ${fields ? 'resetFields();' : ''}
    ${access ? 'resetAccess();' : ''}
    server.value = body.value = headers.value = '';
    resetResponse();
  }

  function open(item){
    clear();
    method = item.querySelector('.badge').textContent;
    route = item.dataset.route || item.querySelector('.path').textContent;
    get('request-path').textContent = method + ' ' + route;
    server.value = document.querySelector('.base code').textContent;
    if (/^\/(?!\/)/.test(server.value) && /^https?:$/.test(location.protocol)) server.value = location.origin + server.value;
    media = '';
    get('payload').hidden = method === 'GET' || method === 'HEAD';
    body.required = item.hasAttribute('data-body-required');
    get('media').textContent = (media || 'JSON by default') + (body.required ? ' · required' : '');
    body.placeholder = !media || isJson(media) ? '{ }' : 'Request text';
    ${access ? 'setupAccess(item);' : ''}
    ${fields ? 'mountFields(item);' : ''}
    get('notice').textContent = (item.querySelector('.lock') ? 'Protected endpoint. ' : '') +
      'Sends a real request directly to this URL. No cookies or automatic credentials. Fields are cleared on close.';
    send.textContent = 'Send ' + method;
    dialog.showModal();
    ${fields || access ? 'fitMenus();' : ''}
    dialog.scrollTop = 0;
    dialog.querySelector('.composer').scrollTop = 0;
    dialog.querySelector('.result').scrollTop = 0;
  }

  function isJson(type) {
    return /[+/]json\s*(?:;|$)/i.test(type);
  }

  // Preserve the server's mount path. Route text never chooses a different host.
  function target(){
    const value = server.value.trim();
    let url;
    try { url = new URL(value); } catch (_) {}
    if (!url || !/^https?:\/\//i.test(value) || url.username || url.password || /[?#\\{}]/.test(value)) {
      throw Error('Enter an HTTP(S) base URL without credentials, query or fragment.');
    }
    return url;
  }

  function putHeader(fields, key, value) {
    if (/^(cookie2?|set-cookie|host|content-length|origin|referer|proxy-.*|sec-.*)$/i.test(key)) {
      throw Error('Browser-managed headers cannot be set here.');
    }
    try { fields.set(key, value); } catch (_) { throw Error('Check the header names and values.'); }
  }

  function request(redact = false){
    const url = target();
    const fields = new Headers();
    for (const line of headers.value.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const split = line.indexOf(':');
      const key = line.slice(0, split).trim();
      if (split < 1 || !key) throw Error('Use one Header: value pair per line.');
      putHeader(fields, key, line.slice(split + 1).trim());
    }
    const options = {method, headers:fields, credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer'};
    const path = new Map();
    const data = {url, fields, path, options, redact, source:body.value};
    ${fields ? 'readParameters.forEach(read => read(data)); structuredBody(data);' : ''}
    ${access ? 'authorize(data);' : ''}
    const filled = route.replace(/\{(\w+)\}/g, (_, key) => path.get(key) || '{' + key + '}');
    if (!filled.startsWith('/') || /[{}\\?#]/.test(filled) || /(^|\/)(\.|%2e){1,2}(\/|$)/i.test(filled)) {
      throw Error('This route has an unsupported path or unresolved parameters.');
    }
    url.pathname = url.pathname.replace(/\/+$/, '') + filled;
    if (method !== 'GET' && method !== 'HEAD' && !data.handled) {
      const raw = data.source;
      if (body.required && !raw.trim()) throw Error('Enter the required request body.');
      if (raw) {
        const type = fields.get('content-type') || media || 'application/json';
        if (media && type.split(';')[0].trim().toLowerCase() !== media.split(';')[0].trim().toLowerCase()) {
          throw Error('Use the declared content type: ' + media);
        }
        if (/^(multipart\/|image\/|audio\/|video\/|application\/octet-stream)/i.test(type)) {
          throw Error('Select a declared multipart form or use a text body.');
        }
        if (isJson(type)) {
          try { JSON.parse(raw); } catch (_) { throw Error('Check the JSON request body.'); }
        }
        putHeader(fields, 'Content-Type', type);
        options.body = redact ? redactedBody(raw,type) : raw;
      }
    }
    return {url:url.href, options};
  }

  // Bound the response preview, including for streaming endpoints.
  async function preview(response) {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '', remaining = 512 * 1024;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      text += decoder.decode(value.subarray(0, remaining), {stream:true});
      remaining -= value.length;
      if (remaining < 0) {
        await reader.cancel();
        return text + decoder.decode() + '\n… Preview limited to 512 KiB.';
      }
    }
    text += decoder.decode();
    if (isJson(response.headers.get('content-type') || '')) {
      try { return JSON.stringify(JSON.parse(text), null, 2); } catch (_) {}
    }
    return text;
  }

  send.onclick = async function(){
    if (pending || !dialog.open) return;
    resetResponse();
    let data;
    try { data = request(); }
    catch (error) { show(error.message, true); return; }
    const controller = new AbortController();
    pending = controller;
    busy(true);
    show('Sending…');
    const started = performance.now();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(data.url, {...data.options, signal:controller.signal});
      const text = await preview(response);
      if (controller !== pending) return;
      const ms = Math.round(performance.now() - started);
      show('HTTP ' + response.status + ' ' + response.statusText + ' · ' + ms + ' ms', !response.ok);
      output.textContent = text || 'Empty response body.';
      output.hidden = false;
      const lines = [];
      response.headers.forEach((v,k) => { if (k !== 'set-cookie') lines.push(k + ': ' + v); });
      metadata.querySelector('pre').textContent = lines.join('\n');
      metadata.hidden = !lines.length;
    } catch (_) {
      if (controller !== pending) return;
      show(controller.signal.aborted ? 'Timed out after 30 seconds.' :
        'Request failed. Check the server, browser CORS policy, HTTPS or a blocked redirect.', true);
    } finally {
      clearTimeout(timeout);
      if (controller === pending) {
        pending = null;
        busy(false);
        if (window.matchMedia && window.matchMedia('(max-width: 760px)').matches) {
          get('outcome').scrollIntoView?.({block:'center'});
        }
      }
    }
  };

  // Editing the target or body must not attribute the previous result to it.
  const invalidate = () => { if (!pending && !output.hidden) resetResponse(); };
  dialog.addEventListener('input', invalidate);
  dialog.addEventListener('change', invalidate);
  cancel.onclick = stop;
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { if (!dialog.open) clear(); });
  window.addEventListener('pagehide', () => { if (dialog.open) dialog.close(); clear(); });
  document.querySelectorAll('details.op').forEach(item => {
    if (/^(CONNECT|TRACE|TRACK)$/i.test(item.querySelector('.badge').textContent)) return;
    const button = document.createElement('button');
    button.className = 'primary try';
    button.textContent = 'Try it';
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = () => open(item);
    item.querySelector('.op-tools').prepend(button);
  });
})();`
}
