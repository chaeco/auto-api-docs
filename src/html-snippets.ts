/** Clipboard operations are explicit. Previews never include entered values or files. */
export const snippetScript = String.raw`
  const code = get('snippet');
  const copy = get('copy-code');
  function hideSnippet() {
    get('curl').setAttribute('aria-pressed', 'false');
    get('fetch-code').setAttribute('aria-pressed', 'false');
    get('code-view').hidden = true;
    code.value = '';
    copy.textContent = 'Copy';
  }

  function redactedBody(text,type) {
    if (!isJson(type)) return 'REDACTED';
    try {
      const data = JSON.parse(text);
      // Keep the shape, not the payload. Only the form's declared keys qualify.
      const known = new Set(Array.from(get('body-fields').querySelectorAll('[data-key]'), el => el.dataset.key));
      if (!data || typeof data !== 'object' || Array.isArray(data)) return JSON.stringify('REDACTED');
      const structure = Object.create(null);
      for (const [name,value] of Object.entries(data)) {
        if (!known.has(name)) return JSON.stringify('REDACTED');
        structure[name] = Array.isArray(value) ? ['REDACTED'] : 'REDACTED';
      }
      return JSON.stringify(structure);
    } catch (_) { return 'REDACTED'; }
  }

  function snippet(curl) {
    hideSnippet();
    let data;
    try { data = request(true); }
    catch (error) { show(error.message, true); return; }

    const {url, options} = data;
    const values = {};
    options.headers.forEach((value, key) => {
      const format = key === 'content-type' && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(value);
      Object.defineProperty(values, key, {value:format ? value : 'REDACTED', enumerable:true});
    });
    const literal = JSON.stringify;
    const quote = value => "'" + value.replace(/'/g, "'\\''") + "'";
    const lines = [];
    if (curl) {
      const parts = ['curl -X ' + quote(method) + ' ' + quote(url)];
      for (const [key, value] of Object.entries(values)) parts.push('-H ' + quote(key + ': ' + value));
      if (options.body instanceof FormData) {
        for (const name of options.body.keys()) parts.push('--form-string ' + quote(name + '=REDACTED'));
      } else if (options.body) parts.push('--data-raw ' + quote(options.body instanceof URLSearchParams ? options.body.toString() : options.body));
      lines.push(parts.join(' \\\n  '));
    } else {
      const requestOptions = {method, credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', headers:values};
      if (options.body instanceof FormData) {
        lines.push('const body = new FormData();');
        for (const name of options.body.keys()) lines.push('body.append(' + literal(name) + ', "REDACTED");');
      } else if (options.body) requestOptions.body = options.body instanceof URLSearchParams ? options.body.toString() : options.body;
      const opts = literal(requestOptions, null, 2);
      lines.push('await fetch(' + literal(url) + ', ' + (lines.length ? '{body, ...' + opts + '}' : opts) + ');');
    }
    code.value = lines.join('\n');
    get('code-view').hidden = false;
    get(curl ? 'curl' : 'fetch-code').setAttribute('aria-pressed', 'true');
    code.scrollTop = 0;
    code.focus();
  }

  get('curl').onclick = () => snippet(true);
  get('fetch-code').onclick = () => snippet(false);
  copy.onclick = async function(){
    try {
      await navigator.clipboard.writeText(code.value);
      copy.textContent = 'Copied';
    } catch (_) {
      code.focus();
      code.select();
      copy.textContent = 'Select & copy manually';
    }
  };
  dialog.addEventListener('input', hideSnippet);
  dialog.addEventListener('change', hideSnippet);
`
