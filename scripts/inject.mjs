import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HTML_FILES = ['index.html', 'guild.html', 'member.html'];
const LANGS = ['pt-BR', 'en'];

const INJECT_MARKER = '<!-- SHK-I18N-INJECT -->';
const INJECT_SNIPPET = `\n${INJECT_MARKER}\n<script src="i18n/glossary-bundle.js"></script>\n<script src="i18n/translator.js"></script>\n`;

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
  for (const file of HTML_FILES) {
    const fullPath = path.join(ROOT, file);
    if (!fs.existsSync(fullPath)) continue;
    let html = fs.readFileSync(fullPath, 'utf8');
    if (html.includes(INJECT_MARKER)) {
      console.log(`[inject] ${file}: already injected`);
      continue;
    }
    const idx = html.lastIndexOf('</body>');
    if (idx === -1) {
      html += INJECT_SNIPPET;
    } else {
      html = html.slice(0, idx) + INJECT_SNIPPET + html.slice(idx);
    }
    fs.writeFileSync(fullPath, html, 'utf8');
    console.log(`[inject] ${file}: injected i18n scripts`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildGlossaryBundle();
  injectHtmlFiles();
}
