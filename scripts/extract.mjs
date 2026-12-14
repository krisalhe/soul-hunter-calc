import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HTML_FILES = ['index.html', 'guild.html', 'member.html'];
const KO_REGEX = /[\uAC00-\uD7A3]/;

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function loadGlossary(lang = 'pt-BR') {
  const langDir = path.join(ROOT, 'i18n', 'glossary', lang);
  const manifest = JSON.parse(fs.readFileSync(path.join(langDir, 'manifest.json'), 'utf8'));

  const exactMap = new Map();
  const termMap = new Map();
  const patterns = [];

  for (const f of manifest.files) {
    const data = JSON.parse(fs.readFileSync(path.resolve(langDir, f), 'utf8'));
    if (Array.isArray(data.patterns)) {
      for (const p of data.patterns) {
        patterns.push({ re: new RegExp(p.regex, p.flags || 'g'), replace: p.replace });
      }
    }
    const entries = data.entries && typeof data.entries === 'object' ? data.entries : data;
    for (const [k, v] of Object.entries(entries)) {
      if (k.startsWith('_') || k === 'patterns' || k === 'entries') continue;
      const val = typeof v === 'string' ? v : v?.en;
      if (typeof val !== 'string') continue;
      const key = k.trim();
      exactMap.set(key, val);
      if (KO_REGEX.test(key) && key.length >= 2 && key.length <= 60) {
        termMap.set(key, val);
      }
    }
  }

  const sortedTerms = [...termMap.keys()].sort((a, b) => b.length - a.length);
  const termRegex = sortedTerms.length ? new RegExp(sortedTerms.map(escapeRegex).join('|'), 'g') : null;
  return { exactMap, termMap, termRegex, patterns };
}

function simulateTranslate(text, g) {
  const norm = text.replace(/\s+/g, ' ').trim();
  if (g.exactMap.has(norm)) return g.exactMap.get(norm);
  let out = norm;
  out = out.replace(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*만(\s*배|\s*개)?(?!점)/g, (_, numStr, unit) => {
    const val = parseFloat(numStr.replace(/,/g, '')) * 10000;
    let formatted;
    if (val >= 1e9) formatted = +(val / 1e9).toFixed(2) + 'B';
    else if (val >= 1e6) formatted = +(val / 1e6).toFixed(2) + 'M';
    else formatted = +(val / 1e3).toFixed(1) + 'k';
    return unit && unit.includes('배') ? formatted + '×' : formatted;
  });
  for (const p of g.patterns) out = out.replace(p.re, p.replace);
  if (KO_REGEX.test(out) && g.termRegex) {
    out = out.replace(g.termRegex, (m) => g.termMap.get(m) ?? m);
  }
  return out;
}

export function extractMissing(lang = 'pt-BR') {
  const g = loadGlossary(lang);
  const seen = new Map();
  let totalUnique = 0;
  let fullyTranslated = 0;
  let partiallyTranslated = 0;

  for (const file of HTML_FILES) {
    const fullPath = path.join(ROOT, file);
    if (!fs.existsSync(fullPath)) continue;
    const html = fs.readFileSync(fullPath, 'utf8');
    const bodyIdx = html.indexOf('<body');
    const firstScriptIdx = html.indexOf('<script>', bodyIdx);
    const htmlPart = html.slice(bodyIdx > -1 ? bodyIdx : 0, firstScriptIdx > -1 ? firstScriptIdx : html.length);

    for (const m of htmlPart.matchAll(/>([^<>]+)</g)) {
      const t = decodeEntities(m[1]).replace(/\s+/g, ' ').trim();
      if (KO_REGEX.test(t)) seen.set(t, (seen.get(t) || 0) + 1);
    }
    for (const m of htmlPart.matchAll(/(?:placeholder|title|alt|aria-label)=["']([^"']+)["']/gi)) {
      const t = decodeEntities(m[1]).replace(/\s+/g, ' ').trim();
      if (KO_REGEX.test(t)) seen.set(t, (seen.get(t) || 0) + 1);
    }
  }

  const missing = {};
  const sorted = [...seen.entries()].sort((a, b) => b[1] - a[1]);

  for (const [ko, count] of sorted) {
    totalUnique++;
    const tr = simulateTranslate(ko, g);
    if (!KO_REGEX.test(tr)) {
      fullyTranslated++;
    } else {
      if (tr !== ko) partiallyTranslated++;
      missing[ko] = { count, preview: tr, pt: '', en: '' };
    }
  }

  const outPath = path.join(ROOT, 'i18n', 'missing.json');
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        _generatedAt: new Date().toISOString(),
        _langChecked: lang,
        _summary: {
          glossaryEntries: g.exactMap.size,
          totalUniqueHtmlStrings: totalUnique,
          fullyTranslated,
          partiallyTranslated,
          remainingWithKorean: Object.keys(missing).length,
        },
        missing,
      },
      null,
      2
    ),
    'utf8'
  );

  const pct = totalUnique ? ((fullyTranslated / totalUnique) * 100).toFixed(1) : '100.0';
  console.log(`[extract:${lang}] Glossary entries: ${g.exactMap.size}`);
  console.log(`[extract:${lang}] Static HTML strings: ${fullyTranslated}/${totalUnique} fully translated (${pct}%), ${partiallyTranslated} partially translated`);
  console.log(`[extract:${lang}] Wrote i18n/missing.json (${Object.keys(missing).length} items remaining)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const langArg = process.argv[2] || 'pt-BR';
  extractMissing(langArg);
}
