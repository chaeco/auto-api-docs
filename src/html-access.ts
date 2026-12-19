/** Explicit server choice, and supported header credentials scoped to one dialog. */
export const accessScript = String.raw`
  const credentials = get('credentials');
  const environments = get('environments');
  function resetAccess(){
    credentials.replaceChildren();
    environments.replaceChildren();
  }

  function setupAccess(item){
    const schemes = item.querySelector('[data-security]');
    const alternatives = schemes ? JSON.parse(schemes.dataset.security) : [];
    if (alternatives.length) {
      const choice = document.createElement('select');
      choice.id = 'scheme';
      choice.add(new Option('No automatic credentials', ''));
      alternatives.forEach((set, n) => {
        if (!set.length) return;
        const option = new Option(set.map(s => s.text).join(' + '), String(n));
        option.disabled = set.some(s => s.type === 'unsupported');
        choice.add(option);
      });
      if (choice.options.length > 1) {
        const fields = document.createElement('div');
        choice.onchange = () => {
          fields.replaceChildren();
          if (!choice.value) return;
          for (const spec of alternatives[Number(choice.value)]) {
            if (spec.type === 'unsupported') continue;
            const input = document.createElement('input');
            input.type = 'password';
            input.setAttribute('autocomplete', 'off');
            input.spellcheck = false;
            input.dataset.header = spec.key;
            input.dataset.scheme = spec.type;
            addLabel(fields, spec.text, input);
          }
        };
        addLabel(credentials, 'Authentication', choice);
        credentials.append(fields);
        if (alternatives.some(set => set.some(s => s.type === 'unsupported'))) {
          const note = document.createElement('p');
          note.className = 'muted';
          note.textContent = 'Cookie, query-key and OAuth flows are documentation only. No credentials are collected for them.';
          credentials.append(note);
        }
      }
    }

    const choices = JSON.parse(item.dataset.servers || document.querySelector('.base').dataset.servers || '[]');
    if (!choices.length) return;
    const list = document.createElement('select');
    list.id = 'environment';
    choices.forEach((entry, i) => list.add(new Option(entry.description || entry.url, String(i))));
    const variables = document.createElement('div');
    addLabel(environments, 'Environment', list);
    environments.append(variables);
    function choose(){
      variables.replaceChildren();
      const entry = choices[Number(list.value)];
      const vars = new Map();
      function refresh(){
        const raw = entry.url.replace(/\{([^{}]+)\}/g, (match, name) => vars.get(name)?.value || match);
        server.value = raw.startsWith('/') && !raw.startsWith('//') && /^https?:$/.test(location.protocol)
          ? location.origin + raw : raw;
        forgetCredentials();
      }
      for (const [key, variable] of Object.entries(entry.variables || {})) {
        const input = document.createElement(variable.enum?.length ? 'select' : 'input');
        if (variable.enum?.length) variable.enum.forEach(value => input.add(new Option(value, value)));
        input.value = variable.default;
        input.autocomplete = 'off';
        input.oninput = refresh;
        vars.set(key, input);
        addLabel(variables, key, input);
      }
      refresh();
    }
    list.onchange = choose;
    choose();
  }

  function forgetCredentials(){
    headers.value = '';
    credentials.querySelectorAll('input').forEach(input => { input.value = ''; });
    params.querySelectorAll('[data-in="header"]').forEach(input => { input.value = ''; });
  }
  server.addEventListener('input', forgetCredentials);

  function authorize(data){
    for (const input of credentials.querySelectorAll('input')) {
      const {header, scheme} = input.dataset;
      if (!input.value.trim() && !data.redact) throw Error('Enter the selected credential or choose no credentials.');
      if (data.fields.has(header)) throw Error('Declare authentication only once.');
      if (!data.redact && data.url.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(data.url.hostname)) {
        throw Error('Credential fields require HTTPS or a local development server.');
      }
      putHeader(data.fields, header, (scheme === 'bearer' ? 'Bearer ' : '') + (data.redact ? 'REDACTED' : input.value.trim()));
    }
  }
`
