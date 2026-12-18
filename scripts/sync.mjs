import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildGlossaryBundle, injectHtmlFiles } from './inject.mjs';
import { extractMissing } from './extract.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const UPSTREAM_PATHS = [
  'index.html',
  'guild.html',
  'member.html',
  'manifest.json',
  'sw.js',
  'ads.txt',
  'css',
  'js',
  'images',
];

function run(cmd) {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd: ROOT, stdio: 'inherit' });
}

console.log('=== 1. Fetching upstream updates (dkssydgktpdy/soul-hunter-calc) ===');
run('git fetch upstream');

console.log('\n=== 2. Pulling upstream files cleanly (zero merge conflicts) ===');
run(`git checkout upstream/main -- ${UPSTREAM_PATHS.join(' ')}`);

console.log('\n=== 3. Rebuilding glossary bundle & re-injecting translator ===');
buildGlossaryBundle();
injectHtmlFiles();

console.log('\n=== 4. Scanning for new/untranslated Korean strings ===');
extractMissing();

console.log('\nDone! Check i18n/missing.json for any newly added Korean strings from upstream.');
