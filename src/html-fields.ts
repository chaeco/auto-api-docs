/** Typed editor for the subset of JSON Schema that can map to browser fields.
 * Schemas and examples come from the already-escaped reference markup once.
 * Nested or composite values retain an explicit JSON editor. No remote resolution.
 */
export const fieldScript = String.raw`
  const typeChoice = get('content-type');
  const mode = get('body-mode');
  const examples = get('example');
  const bodyFields = get('body-fields');
  const definitions = new Map();
  let bodySchema, values;
  const json = value => JSON.stringify(value, null, 2);
  function parsed(el) {
    try { return JSON.parse(el.textContent); } catch (_) { return {}; }
  }
  document.querySelectorAll('[data-schema]').forEach(el => definitions.set(el.dataset.schema, parsed(el)));
  function resolve(schema){
    const seen = new Set();
    while (typeof schema?.$ref === 'string' && schema.$ref.startsWith('#/components/schemas/') && !seen.has(schema)) {
      seen.add(schema);
      const name = schema.$ref.slice(21).replace(/~1/g, '/').replace(/~0/g, '~');
      if (!definitions.has(name)) break;
      schema = definitions.get(name);
    }
    return schema && typeof schema === 'object' ? schema : {};
  }

  function check(value, schema, name, depth = 0){
    schema = resolve(schema);
    const type = schema.type;
    const mismatch = () => { throw Error('Check ' + name + ' (' + (type || 'value') + ').'); };
    if (Array.isArray(schema.enum) && !schema.enum.some(v => json(v) === json(value))) mismatch();
    if (value === null && (schema.nullable || type === 'null')) return;
    if (type === 'integer' && !Number.isInteger(value)) mismatch();
    if (type === 'number' && !Number.isFinite(value)) mismatch();
    if (type === 'boolean' && typeof value !== 'boolean') mismatch();
    if (type === 'string' && typeof value !== 'string') mismatch();
    if (typeof value === 'number' && (value < schema.minimum || value > schema.maximum)) mismatch();
    if (typeof value === 'string' && (value.length < schema.minLength || value.length > schema.maxLength)) mismatch();
    if (depth > 12) return;
    if (type === 'array') {
      if (!Array.isArray(value) || value.length < schema.minItems || value.length > schema.maxItems) mismatch();
      value.forEach((item,i) => check(item, schema.items, name + '[' + i + ']', depth + 1));
    }
    if (type === 'object' || schema.properties) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) mismatch();
      for (const key of Array.isArray(schema.required) ? schema.required : []) {
        if (!Object.hasOwn(value,key) && !resolve(schema.properties?.[key]).readOnly) throw Error('Enter a value for ' + key + '.');
      }
      for (const [key, field] of Object.entries(schema.properties || {})) {
        if (Object.hasOwn(value,key)) check(value[key], field, key, depth + 1);
      }
    }
  }

  function control(parent, key, source, required, location, initial) {
    const schema = resolve(source);
    const file = location === 'file';
    const list = !file && (Array.isArray(schema.enum) ? schema.enum : (schema.type === 'boolean' ? [true,false] : null));
    const structured = schema.type === 'array' || schema.type === 'object' || schema.properties || schema.$ref;
    const el = document.createElement(list ? 'select' : !file && structured ? 'textarea' : 'input');
    el.dataset.key = key;
    el.dataset.in = location;
    el.autocomplete = 'off';
    el.spellcheck = false;
    el.required = required;
    if (file) {
      el.type = 'file';
      el.multiple = schema.type === 'array';
    } else if (list) {
      el.add(new Option('Choose…', ''));
      list.forEach(value => el.add(new Option(String(value), String(value))));
    } else if (structured) {
      el.rows = 2;
      el.placeholder = schema.type === 'array' ? 'JSON array: []' : 'JSON value';
    } else if (schema.type === 'integer' || schema.type === 'number') {
      el.type = 'number';
      el.step = schema.type === 'integer' ? '1' : 'any';
    } else if (schema.format === 'password') el.type = 'password';
    if (!file && initial !== undefined) el.value = structured ? JSON.stringify(initial) : String(initial);
    if (!el.placeholder && schema.example != null) el.placeholder = String(schema.example);
    const type = schema.type || (structured ? 'JSON' : '');
    const hint = [location, type, required ? 'required' : ''].filter(Boolean).join(' · ');
    addLabel(parent, key, el, hint);
    return function read(validate = true){
      if (file) {
        if (required && !el.files.length) throw Error('Choose a file for ' + key + '.');
        return Array.from(el.files);
      }
      if (el.validity?.badInput) throw Error('Check ' + key + '.');
      if (el.value === '') {
        if (required && validate) throw Error('Enter a value for ' + key + '.');
        return undefined;
      }
      let value = el.value;
      if (list) value = list[el.selectedIndex - 1];
      else if (structured) {
        try { value = JSON.parse(value); } catch (_) { throw Error('Enter valid JSON for ' + key + '.'); }
      } else if (el.type === 'number') value = Number(value);
      if (validate) check(value, schema, key);
      return value;
    };
  }

  function parameters(item){
    const readers = [];
    item.querySelectorAll('tr[data-in]').forEach(row => {
      const key = row.cells[0].textContent;
      const schema = resolve(parsed(row.cells[4].querySelector('code')));
      const where = row.dataset.in;
      if (where === 'cookie') {
        const notice = document.createElement('p');
        notice.className = 'muted';
        notice.textContent = key + ': cookie parameters are read-only.';
        params.append(notice);
        return;
      }
      const read = control(params,key,schema,row.hasAttribute('data-required'),where,schema.default);
      const input = params.lastElementChild.querySelector('[data-key]');
      const samples = row.querySelectorAll('[data-example]');
      if (samples.length) {
        const choice = document.createElement('select');
        choice.add(new Option('Load example…', ''));
        samples.forEach((sample,i) => choice.add(new Option(sample.dataset.example, String(i))));
        choice.onchange = () => {
          if (choice.value === '') return;
          const value = parsed(samples[Number(choice.value)]);
          input.value = typeof value === 'object' ? json(value) : String(value);
        };
        addLabel(params,key + ' example',choice);
      }
      readers.push(data => {
        const value = read();
        if (value === undefined) return;
        const vals = (Array.isArray(value) ? value : [value]).map(v =>
          data.redact ? 'REDACTED' : typeof v === 'object' ? JSON.stringify(v) : String(v));
        if (where === 'path') data.path.set(key, vals.map(encodeURIComponent).join(','));
        else if (where === 'header') putHeader(data.fields, key, vals.join(','));
        else if (where === 'query') {
          if (row.hasAttribute('data-joined')) data.url.searchParams.append(key, vals.join(','));
          else vals.forEach(v => data.url.searchParams.append(key, v));
        }
      });
    });
    return readers;
  }

  function multipart(){ return /^multipart\/form-data(?:;|$)/i.test(media); }
  function encoded(){ return /^application\/x-www-form-urlencoded(?:;|$)/i.test(media); }

  function setupBody(item){
    const sections = item.querySelectorAll('div[data-media]');
    typeChoice.replaceChildren();
    sections.forEach(el => typeChoice.add(new Option(el.dataset.media, el.dataset.media)));
    get('body-settings').hidden = get('payload').hidden || !sections.length;
    typeChoice.parentElement.hidden = sections.length < 2;
    if (get('body-settings').hidden) return;

    function load(){
      media = typeChoice.value;
      const section = sections[typeChoice.selectedIndex];
      bodySchema = resolve(parsed(section.querySelector('pre')));
      const properties = Object.entries(bodySchema.properties || {}).filter(([,p]) => !resolve(p).readOnly);
      const forms = properties.length && (multipart() || encoded() || isJson(media));
      const samples = [...section.querySelectorAll('[data-example]')];
      const base = bodySchema.default;
      examples.replaceChildren(new Option('Load example…', ''));
      samples.forEach((el,i) => examples.add(new Option(el.dataset.example, String(i))));
      if (bodySchema.example !== undefined) examples.add(new Option('Schema example','schema'));
      examples.parentElement.hidden = examples.options.length < 2;
      mode.parentElement.hidden = !forms || multipart() || encoded();
      mode.value = forms ? 'fields' : 'raw';
      get('media').textContent = media + (body.required ? ' · required' : '');
      get('body-help').textContent = multipart() ? 'Only files you choose are included when you send.' :
        bodySchema.$ref || bodySchema.oneOf || bodySchema.anyOf || bodySchema.allOf
          ? 'Composite or recursive schema: review the JSON against the reference.' : '';
      body.placeholder = isJson(media) ? (bodySchema.type === 'array' ? '[ ]' : '{ }') : 'Request text';

      function fill(seed){
        const object = seed && typeof seed === 'object' && !Array.isArray(seed) ? seed : {};
        bodyFields.replaceChildren();
        get('payload').hidden = mode.value === 'fields';
        const missing = new Set(Array.isArray(bodySchema.required) ? bodySchema.required : []);
        const readers = properties.map(([key, source]) => {
          const schema = resolve(source);
          const file = multipart() && (schema.format === 'binary' || resolve(schema.items).format === 'binary');
          const initial = Object.hasOwn(object,key) ? object[key] : schema.default;
          return [key, file, control(bodyFields,key,schema,missing.has(key),file ? 'file' : 'body',initial)];
        });
        if (mode.value === 'raw') bodyFields.replaceChildren();
        values = (validate, data) => {
          const draft = Object.assign(Object.create(null),object);
          const form = multipart() ? new FormData() : encoded() ? new URLSearchParams() : null;
          let count = 0;
          for (const [key,file,read] of readers) {
            const value = read(validate);
            if (value === undefined) { delete draft[key]; continue; }
            draft[key] = value;
            if (form) {
              for (const v of Array.isArray(value) ? value : [value]) {
                const part = file ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
                form.append(key, data.redact ? 'REDACTED' : part);
                count++;
              }
            }
          }
          if (form) return count ? form : undefined;
          return Object.keys(draft).length || body.required ? json(draft) : '';
        };
      }
      function populate(value){
        body.value = value === undefined ? '' : isJson(media) || typeof value === 'object' ? json(value) : String(value);
        fill(value);
      }
      populate(base);
      examples.onchange = () => {
        if (examples.value === '') return;
        populate(examples.value === 'schema' ? bodySchema.example : parsed(samples[Number(examples.value)]));
      };
      mode.onchange = () => {
        try {
          if (mode.value === 'raw') {
            body.value = values(false, {});
            bodyFields.replaceChildren();
            get('payload').hidden = false;
          } else {
            const seed = body.value.trim() ? JSON.parse(body.value) : {};
            if (!seed || Array.isArray(seed) || typeof seed !== 'object') throw Error('Expected object.');
            fill(seed);
          }
        } catch (_) {
          mode.value = mode.value === 'raw' ? 'fields' : 'raw';
          show('Check the JSON before changing editors.', true);
        }
      };
    }
    typeChoice.onchange = load;
    load();
  }

  let readParameters = [];
  function mountFields(item){
    readParameters = parameters(item);
    setupBody(item);
  }
  function resetFields(){
    values = bodySchema = null;
    readParameters = [];
    bodyFields.replaceChildren();
    examples.onchange = mode.onchange = typeChoice.onchange = null;
    get('body-settings').hidden = true;
  }

  function structuredBody(data){
    if (get('body-settings').hidden) return;
    if (mode.value === 'fields') {
      const result = values(true, data);
      if (multipart() || encoded()) {
        if (data.fields.has('content-type')) throw Error('Remove Content-Type so the browser can encode the form.');
        if (!result && body.required) throw Error('Fill in the required form.');
        if (result) data.options.body = result;
        data.handled = true;
        return;
      }
      data.source = result;
    }
    if (data.source && isJson(media)) {
      let value;
      try { value = JSON.parse(data.source); } catch (_) { throw Error('Check the JSON request body.'); }
      check(value, bodySchema, 'body');
    }
  }
`
