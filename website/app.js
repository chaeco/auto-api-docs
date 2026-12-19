// The examples are static snapshots. Only an explicit user action advances one.
(() => {
  'use strict';
  const root = document.documentElement;
  const en = root.lang === 'en';
  const theme = document.querySelector('.theme');
  theme.value = root.dataset.theme || 'system';
  theme.hidden = false;
  theme.addEventListener('change', () => {
    if (theme.value === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme.value;
    try {
      if (theme.value === 'system') localStorage.removeItem('chaeco:theme');
      else localStorage.setItem('chaeco:theme', theme.value);
    } catch { /* Keep this choice for the current page only. */ }
  });

  const copy = document.querySelector('.copy-install');
  if (navigator.clipboard?.writeText) {
    copy.hidden = false;
    const original = copy.textContent;
    let timer;
    copy.addEventListener('click', async () => {
      const command = document.getElementById('command');
      try {
        await navigator.clipboard.writeText(command.textContent);
        copy.textContent = en ? 'Copied' : '已复制';
      } catch {
        const selection = window.getSelection();
        selection?.selectAllChildren(command);
        copy.textContent = en ? 'Copy manually' : '请手动复制';
      }
      clearTimeout(timer);
      timer = setTimeout(() => { copy.textContent = original; }, 2200);
    });
  }

  const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  function selectTab(tab) {
    for (const current of tabs) {
      const active = current === tab;
      current.tabIndex = active ? 0 : -1;
      current.classList.toggle('is-active', active);
      current.setAttribute('aria-selected', String(active));
      const panel = document.getElementById(current.getAttribute('aria-controls'));
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    }
  }
  tabs.forEach((tab, index) => {
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    tab.id = 'control-' + tab.dataset.tab;
    panel.setAttribute('aria-labelledby', tab.id);
    panel.tabIndex = 0;
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      tabs[next].focus();
      selectTab(tabs[next]);
    });
  });
  function revealPanel() {
    const matchingTab = tabs.find(tab => '#' + tab.getAttribute('aria-controls') === location.hash);
    if (matchingTab) {
      selectTab(matchingTab);
      document.getElementById(matchingTab.getAttribute('aria-controls')).scrollIntoView?.({ block: 'nearest' });
    }
  }
  if (tabs.length) {
    document.querySelector('.demo__tabs').hidden = false;
    selectTab(tabs[0]);
  }
  revealPanel();
  window.addEventListener('hashchange', revealPanel);
  const lang = document.querySelector('.nav__lang');
  if (lang?.getAttribute('href').startsWith('./')) {
    lang.addEventListener('click', () => {
      lang.hash = location.hash;
      try {
        localStorage.setItem('auto-api-docs:lang', lang.hreflang === 'en' ? 'en' : 'zh');
      } catch { /* The link works without storage. */ }
    });
  }

  const steps = JSON.parse(document.getElementById('terminalSteps').textContent);
  const next = document.querySelector('.terminal__next');
  let index = 0;
  function showExample(step) {
    document.getElementById('terminalCode').textContent = step.code;
    document.getElementById('termSql').textContent = step.sql;
    document.getElementById('termParams').textContent = step.params;
    document.getElementById('termResult').textContent = step.result;
    next.textContent = (en ? 'Next example' : '下一个示例') + ' · ' + (index + 1) + '/' + steps.length;
  }
  if (steps.length) showExample(steps[0]);
  next.hidden = steps.length < 2;
  next.addEventListener('click', () => {
    index = (index + 1) % steps.length;
    showExample(steps[index]);
  });
})();
