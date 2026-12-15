import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HTML_FILES = ['index.html', 'guild.html', 'member.html'];
const LANGS = ['pt-BR', 'en'];

const INJECT_MARKER = '<!-- SHK-I18N-INJECT -->';
const INJECT_SNIPPET = `\n${INJECT_MARKER}\n<script src="i18n/glossary-bundle.js"></script>\n<script src="i18n/translator.js"></script>\n<script src="i18n/scanner-en-patch.js"></script>\n`;
const INJECT_BLOCK_RE = /\r?\n?<!-- SHK-I18N-INJECT -->(?:\r?\n<script src="i18n\/[^"]+"><\/script>)*\r?\n?/;

const META_MARKER = '<!-- SHK-I18N-META -->';
const SITE_URL = 'https://krisalhe.github.io/soul-hunter-calc/';
const SITE_TITLE = 'Soul Hunter Idle — Simulador & Calculadora (PT-BR / EN)';
const SITE_DESC = 'Otimizador de builds (Runes, Soul Connect, Union, Traits, Skills & Heroes) e calculadoras de recursos para Soul Hunter Idle: AFK RPG — em PT-BR, EN e KR.';
const META_SNIPPET = `\n  ${META_MARKER}
  <meta name="description" content="${SITE_DESC}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${SITE_TITLE}">
  <meta property="og:description" content="${SITE_DESC}">
  <meta property="og:url" content="${SITE_URL}">
  <meta property="og:image" content="${SITE_URL}images/app_icon.png">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${SITE_TITLE}">
  <meta name="twitter:description" content="${SITE_DESC}">
  <meta name="twitter:image" content="${SITE_URL}images/app_icon.png">`;

export function patchManifest() {
  const manifestPath = path.join(ROOT, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.name = SITE_TITLE;
  manifest.short_name = 'Soul Hunter Calc';
  manifest.description = SITE_DESC;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log('[inject] Patched manifest.json metadata');
}

export function buildGlossaryBundle() {
  const glossaryRoot = path.join(ROOT, 'i18n', 'glossary');
  const byLang = {};

  for (const lang of LANGS) {
    const langDir = path.join(glossaryRoot, lang);
    const manifestPath = path.join(langDir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    byLang[lang] = manifest.files.map((f) => {
      const full = path.resolve(langDir, f);
      return JSON.parse(fs.readFileSync(full, 'utf8'));
    });
  }

  const outPath = path.join(ROOT, 'i18n', 'glossary-bundle.js');
  const content = `// Auto-generated from i18n/glossary/{pt-BR,en,shared}/*.json by scripts/inject.mjs\nwindow.__SHK_GLOSSARY_BY_LANG__ = ${JSON.stringify(byLang)};\n`;
  fs.writeFileSync(outPath, content, 'utf8');
  console.log(`[inject] Built i18n/glossary-bundle.js (${LANGS.join(', ')})`);
}

export function injectHtmlFiles() {
  patchManifest();
  for (const file of HTML_FILES) {
    const fullPath = path.join(ROOT, file);
    if (!fs.existsSync(fullPath)) continue;
    let html = fs.readFileSync(fullPath, 'utf8');
    let changed = false;

    if (file === 'index.html') {
      const nextHtml = html
        .replace(/<title>[^<]*<\/title>/i, `<title>${SITE_TITLE}</title>`)
        .replace(/<meta name="apple-mobile-web-app-title" content="[^"]*">/i, '<meta name="apple-mobile-web-app-title" content="Soul Hunter Calc">');
      if (nextHtml !== html) {
        html = nextHtml;
        changed = true;
      }
      if (!html.includes(META_MARKER)) {
        html = html.replace(/<\/title>/i, `</title>${META_SNIPPET}`);
        changed = true;
      }
    }

    if (!html.includes(INJECT_MARKER)) {
      const idx = html.lastIndexOf('</body>');
      if (idx === -1) {
        html += INJECT_SNIPPET;
      } else {
        html = html.slice(0, idx) + INJECT_SNIPPET + html.slice(idx);
      }
      changed = true;
    } else {
      const nextHtml = html.replace(INJECT_BLOCK_RE, INJECT_SNIPPET);
      if (nextHtml !== html) {
        html = nextHtml;
        changed = true;
      }
    }

    if (changed) {
      fs.writeFileSync(fullPath, html, 'utf8');
      console.log(`[inject] ${file}: updated`);
    } else {
      console.log(`[inject] ${file}: already up to date`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildGlossaryBundle();
  injectHtmlFiles();
}
