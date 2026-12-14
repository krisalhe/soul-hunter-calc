(() => {
  'use strict';

  const STORAGE_KEY = 'shk_i18n_lang';
  const SCRIPT_SRC = document.currentScript ? document.currentScript.src : '';
  const KO_REGEX = /[\uAC00-\uD7A3]/;
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'SVG']);
  const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'alt', 'aria-label'];
  const SUPPORTED_LANGS = ['pt-BR', 'en', 'ko'];

  function getSavedLang() {
    const saved = localStorage.getItem(STORAGE_KEY);
    return SUPPORTED_LANGS.includes(saved) ? saved : 'pt-BR';
  }

  const state = {
    lang: getSavedLang(),
    cache: new Map(), // lang -> { exactMap, termMap, termRegex, patterns }
    activeDict: null,
    origText: new WeakMap(),
    lastOut: new WeakMap(),
    origTitle: document.title,
    pendingNodes: new Set(),
    rafId: null,
    observer: null,
    untranslatedSeen: new Set(),
  };

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function normalizeEntry(val) {
    if (typeof val === 'string') return val;
    if (val && typeof val === 'object' && typeof val.en === 'string') return val.en;
    return null;
  }

  function compileGlossary(bundles) {
    const exactMap = new Map();
    const termMap = new Map();
    const patterns = [];

    for (const data of bundles) {
      if (!data || typeof data !== 'object') continue;

      if (Array.isArray(data.patterns)) {
        for (const p of data.patterns) {
          if (p && p.regex && typeof p.replace === 'string') {
            try {
              patterns.push({
                re: new RegExp(p.regex, p.flags || 'g'),
                replace: p.replace,
              });
            } catch (e) {
              console.warn('[SHK i18n] Invalid pattern:', p.regex, e);
            }
          }
        }
      }

      const entries = data.entries && typeof data.entries === 'object' ? data.entries : data;
      for (const [k, rawVal] of Object.entries(entries)) {
        if (k.startsWith('_') || k === 'patterns' || k === 'entries') continue;
        const translated = normalizeEntry(rawVal);
        if (translated === null) continue;
        const key = k.trim();
        if (!key) continue;

        exactMap.set(key, translated);
        // Only add 2+ char Korean terms to substring map so 1-char words (like '불')
        // never corrupt unrelated Korean words (like '불러와지지')
        if (KO_REGEX.test(key) && key.length >= 2 && key.length <= 60) {
          termMap.set(key, translated);
        }
      }
    }

    const sortedTerms = [...termMap.keys()].sort((a, b) => b.length - a.length);
    const termRegex = sortedTerms.length > 0
      ? new RegExp(sortedTerms.map(escapeRegex).join('|'), 'g')
      : null;

    return { exactMap, termMap, termRegex, patterns };
  }

  async function loadLanguage(lang) {
    if (lang === 'ko') {
      state.activeDict = null;
      return true;
    }
    if (state.cache.has(lang)) {
      state.activeDict = state.cache.get(lang);
      return true;
    }

    const glossaryRoot = SCRIPT_SRC
      ? new URL('./glossary/', SCRIPT_SRC)
      : new URL('i18n/glossary/', window.location.href);
    const langBase = new URL(`${lang}/`, glossaryRoot);

    try {
      const manifestRes = await fetch(new URL('manifest.json', langBase), { cache: 'no-cache' });
      if (!manifestRes.ok) throw new Error(`HTTP ${manifestRes.status}`);
      const manifest = await manifestRes.json();
      const files = Array.isArray(manifest.files) ? manifest.files : [];
      const bundles = await Promise.all(
        files.map(async (f) => {
          const r = await fetch(new URL(f, langBase), { cache: 'no-cache' });
          if (!r.ok) {
            console.warn(`[SHK i18n] Failed to load ${lang}/${f}`);
            return null;
          }
          return r.json();
        })
      );
      const compiled = compileGlossary(bundles);
      state.cache.set(lang, compiled);
      state.activeDict = compiled;
      return true;
    } catch (err) {
      // Fallback for file:// protocol using pre-generated multi-language bundle
      const offline = window.__SHK_GLOSSARY_BY_LANG__ && window.__SHK_GLOSSARY_BY_LANG__[lang];
      if (Array.isArray(offline)) {
        const compiled = compileGlossary(offline);
        state.cache.set(lang, compiled);
        state.activeDict = compiled;
        return true;
      }
      console.warn(`[SHK i18n] Could not load glossary for "${lang}":`, err);
      return false;
    }
  }

  function translateString(raw) {
    const dict = state.activeDict;
    if (!dict || !raw || !KO_REGEX.test(raw)) return raw;

    const leadMatch = raw.match(/^\s*/);
    const trailMatch = raw.match(/\s*$/);
    const lead = leadMatch ? leadMatch[0] : '';
    const trail = trailMatch ? trailMatch[0] : '';
    const trimmed = raw.trim();
    if (!trimmed) return raw;

    const normalizedSpaces = trimmed.replace(/\s+/g, ' ');
    if (dict.exactMap.has(trimmed)) {
      return lead + dict.exactMap.get(trimmed) + trail;
    }
    if (dict.exactMap.has(normalizedSpaces)) {
      return lead + dict.exactMap.get(normalizedSpaces) + trail;
    }

    let out = normalizedSpaces;

    // Accurate Korean '만' (10k), '억' (100M), '조' (1T) unit conversions
    out = out.replace(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(만|억|조)(\s*배|\s*개)?(?!점)/g, (_, numStr, mult, unit) => {
      const base = parseFloat(numStr.replace(/,/g, ''));
      const factor = mult === '조' ? 1e12 : mult === '억' ? 1e8 : 1e4;
      const val = base * factor;
      let formatted;
      if (val >= 1e12) formatted = +(val / 1e12).toFixed(2) + 'T';
      else if (val >= 1e9) formatted = +(val / 1e9).toFixed(2) + 'B';
      else if (val >= 1e6) formatted = +(val / 1e6).toFixed(2) + 'M';
      else formatted = +(val / 1e3).toFixed(1) + 'k';
      if (unit && unit.includes('배')) return formatted + '×';
      return formatted;
    });

    for (const p of dict.patterns) {
      out = out.replace(p.re, p.replace);
    }

    if (KO_REGEX.test(out) && dict.termRegex) {
      out = out.replace(dict.termRegex, (m) => dict.termMap.get(m) ?? m);
    }

    if (KO_REGEX.test(out)) {
      for (const p of dict.patterns) {
        out = out.replace(p.re, p.replace);
      }
    }

    if (KO_REGEX.test(out) && trimmed.length <= 200) {
      state.untranslatedSeen.add(normalizedSpaces);
    }

    return lead + out + trail;
  }

  function isInsideTranslatorUI(node) {
    let el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    while (el) {
      if (el.id === 'shk-i18n-bar') return true;
      if (SKIP_TAGS.has(el.tagName)) return true;
      el = el.parentElement;
    }
    return false;
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    if (isInsideTranslatorUI(node)) return;

    const current = node.nodeValue;
    if (!current || !current.trim()) return;

    if (state.lang === 'ko') {
      if (state.origText.has(node)) {
        const orig = state.origText.get(node);
        if (current !== orig) node.nodeValue = orig;
      }
      return;
    }

    let orig = state.origText.get(node);
    const prevOut = state.lastOut.get(node);
    if (orig === undefined) {
      if (!KO_REGEX.test(current)) return;
      orig = current;
      state.origText.set(node, orig);
    } else if (current !== orig && current !== prevOut && KO_REGEX.test(current)) {
      // Underlying app actually updated the text node with new Korean content
      orig = current;
      state.origText.set(node, orig);
    }

    const translated = translateString(orig);
    state.lastOut.set(node, translated);
    if (translated !== current) {
      node.nodeValue = translated;
    }
  }

  function processElementAttrs(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
    if (el.id === 'shk-i18n-bar' || SKIP_TAGS.has(el.tagName)) return;

    for (const attr of TRANSLATABLE_ATTRS) {
      const val = el.getAttribute(attr);
      if (val === null) continue;
      const origKey = `data-i18n-orig-${attr}`;
      const lastKey = `data-i18n-last-${attr}`;

      if (state.lang === 'ko') {
        const orig = el.getAttribute(origKey);
        if (orig !== null && val !== orig) el.setAttribute(attr, orig);
      } else {
        let orig = el.getAttribute(origKey);
        const lastOut = el.getAttribute(lastKey);
        if (orig === null) {
          if (!KO_REGEX.test(val)) continue;
          orig = val;
          el.setAttribute(origKey, orig);
        } else if (val !== orig && val !== lastOut && KO_REGEX.test(val)) {
          orig = val;
          el.setAttribute(origKey, orig);
        }
        const translated = translateString(orig);
        el.setAttribute(lastKey, translated);
        if (translated !== val) el.setAttribute(attr, translated);
      }
    }

    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit')) {
      const val = el.value;
      const origKey = 'data-i18n-orig-value';
      if (state.lang === 'ko') {
        const orig = el.getAttribute(origKey);
        if (orig !== null && val !== orig) el.value = orig;
      } else if (val) {
        let orig = el.getAttribute(origKey);
        if (orig === null && KO_REGEX.test(val)) {
          orig = val;
          el.setAttribute(origKey, orig);
        }
        if (orig) {
          const translated = translateString(orig);
          if (translated !== val) el.value = translated;
        }
      }
    }
  }

  function translateSubtree(root) {
    if (!root) return;
    if (root.nodeType === Node.TEXT_NODE) {
      processTextNode(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.id === 'shk-i18n-bar') return;

    if (root.nodeType === Node.ELEMENT_NODE) {
      processElementAttrs(root);
    }

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.id === 'shk-i18n-bar' || SKIP_TAGS.has(node.tagName)) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    let current = walker.nextNode();
    while (current) {
      if (current.nodeType === Node.TEXT_NODE) {
        processTextNode(current);
      } else {
        processElementAttrs(current);
      }
      current = walker.nextNode();
    }
  }

  function translateDocument() {
    if (state.lang === 'ko') {
      document.title = state.origTitle;
      document.documentElement.lang = 'ko';
    } else if (state.activeDict) {
      document.title = translateString(state.origTitle);
      document.documentElement.lang = state.lang;
    }
    translateSubtree(document.body);
    updateFloatingUI();
  }

  async function switchLanguage(lang) {
    if (!SUPPORTED_LANGS.includes(lang)) return;
    state.lang = lang;
    localStorage.setItem(STORAGE_KEY, lang);
    const ok = await loadLanguage(lang);
    if (ok) {
      translateDocument();
    }
  }

  function scheduleFlush() {
    if (state.rafId !== null) return;
    state.rafId = requestAnimationFrame(() => {
      state.rafId = null;
      const nodes = [...state.pendingNodes];
      state.pendingNodes.clear();
      for (const n of nodes) {
        if (n.isConnected) translateSubtree(n);
      }
    });
  }

  function startObserver() {
    if (state.observer) state.observer.disconnect();
    state.observer = new MutationObserver((mutations) => {
      if (state.lang === 'ko' || !state.activeDict) return;
      for (const m of mutations) {
        if (m.type === 'characterData') {
          state.pendingNodes.add(m.target);
        } else if (m.type === 'childList') {
          for (const added of m.addedNodes) {
            state.pendingNodes.add(added);
          }
        }
      }
      if (state.pendingNodes.size > 0) scheduleFlush();
    });

    state.observer.observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  function wrapDialogs() {
    const origAlert = window.alert.bind(window);
    const origConfirm = window.confirm.bind(window);
    window.alert = (msg) => origAlert(state.lang !== 'ko' ? translateString(String(msg)) : msg);
    window.confirm = (msg) => origConfirm(state.lang !== 'ko' ? translateString(String(msg)) : msg);
  }

  function collectVisibleUntranslated() {
    const found = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n = walker.nextNode();
    while (n) {
      if (!isInsideTranslatorUI(n) && n.nodeValue && KO_REGEX.test(n.nodeValue)) {
        const el = n.parentElement;
        if (el && el.offsetParent !== null) {
          const t = n.nodeValue.replace(/\s+/g, ' ').trim();
          if (t) found.add(t);
        }
      }
      n = walker.nextNode();
    }
    return [...found];
  }

  function createFloatingUI() {
    if (document.getElementById('shk-i18n-bar')) return;

    const bar = document.createElement('div');
    bar.id = 'shk-i18n-bar';
    bar.style.cssText = [
      'position:fixed',
      'left:12px',
      'bottom:12px',
      'z-index:999999',
      'display:flex',
      'align-items:center',
      'gap:4px',
      'padding:4px 6px',
      'border-radius:999px',
      'background:rgba(15, 23, 42, 0.92)',
      'border:1px solid rgba(148, 163, 184, 0.35)',
      'box-shadow:0 4px 16px rgba(0,0,0,0.35)',
      'backdrop-filter:blur(8px)',
      'font-family:system-ui,-apple-system,sans-serif',
      'font-size:11px',
      'color:#e2e8f0',
      'user-select:none',
    ].join(';');

    const langConfigs = [
      { code: 'pt-BR', label: 'PT-BR', title: 'Português (termos do jogo em inglês)' },
      { code: 'en', label: 'EN', title: 'English' },
      { code: 'ko', label: 'KR', title: '한국어 (Original)' },
    ];

    for (const cfg of langConfigs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.lang = cfg.code;
      btn.className = 'shk-i18n-lang-btn';
      btn.textContent = cfg.label;
      btn.title = cfg.title;
      btn.style.cssText = [
        'border:none',
        'border-radius:999px',
        'padding:4px 8px',
        'font-size:11px',
        'font-weight:700',
        'cursor:pointer',
        'transition:background 0.15s, color 0.15s',
      ].join(';');
      btn.addEventListener('click', () => switchLanguage(cfg.code));
      bar.appendChild(btn);
    }

    const divider = document.createElement('span');
    divider.style.cssText = 'width:1px;height:14px;background:rgba(148,163,184,0.3);margin:0 2px;';
    bar.appendChild(divider);

    const btnMissing = document.createElement('button');
    btnMissing.id = 'shk-i18n-missing';
    btnMissing.type = 'button';
    btnMissing.textContent = '📋';
    btnMissing.title = 'Copiar textos em coreano ainda não traduzidos nesta tela';
    btnMissing.style.cssText = [
      'border:none',
      'border-radius:999px',
      'padding:4px 7px',
      'font-size:12px',
      'cursor:pointer',
      'background:rgba(255,255,255,0.08)',
      'color:#e2e8f0',
    ].join(';');
    btnMissing.addEventListener('click', async () => {
      const missing = collectVisibleUntranslated();
      if (missing.length === 0) {
        btnMissing.textContent = '✅';
        setTimeout(() => { btnMissing.textContent = '📋'; }, 1200);
        return;
      }
      const payload = JSON.stringify(
        Object.fromEntries(missing.map((k) => [k, ''])),
        null,
        2
      );
      try {
        await navigator.clipboard.writeText(payload);
        btnMissing.textContent = `✓ ${missing.length}`;
      } catch {
        console.log('[SHK i18n] Untranslated visible strings:\n', payload);
        btnMissing.textContent = `${missing.length} (console)`;
      }
      setTimeout(() => { btnMissing.textContent = '📋'; }, 1800);
    });

    bar.appendChild(btnMissing);
    document.body.appendChild(bar);
    updateFloatingUI();
  }

  function updateFloatingUI() {
    const activeColors = {
      'pt-BR': '#16a34a',
      en: '#2563eb',
      ko: '#64748b',
    };
    const btns = document.querySelectorAll('#shk-i18n-bar .shk-i18n-lang-btn');
    btns.forEach((btn) => {
      const isActive = btn.dataset.lang === state.lang;
      btn.style.background = isActive ? activeColors[state.lang] : 'transparent';
      btn.style.color = isActive ? '#ffffff' : '#cbd5e1';
    });
  }

  window.__SHK_I18N__ = {
    getLang: () => state.lang,
    setLang: (l) => switchLanguage(l),
    translate: translateString,
    getVisibleUntranslated: collectVisibleUntranslated,
    getAllSeenUntranslated: () => [...state.untranslatedSeen],
    stats: () => ({
      lang: state.lang,
      exactCount: state.activeDict ? state.activeDict.exactMap.size : 0,
      termCount: state.activeDict ? state.activeDict.termMap.size : 0,
      patternCount: state.activeDict ? state.activeDict.patterns.length : 0,
    }),
  };

  async function init() {
    wrapDialogs();
    createFloatingUI();
    const ok = await loadLanguage(state.lang);
    if (ok) {
      translateDocument();
      startObserver();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
