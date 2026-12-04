// Single source of the game's name: racing/brand.json. Run `node racing/apply-brand.mjs` after editing it.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const b = JSON.parse(fs.readFileSync(path.join(root, 'racing/brand.json'), 'utf8'));
let h = fs.readFileSync(path.join(root, 'racing.html'), 'utf8');
h = h.replace(/<title>.*?<\/title>/, `<title>${b.name}</title>`)
  .replace(/(apple-mobile-web-app-title" content=")[^"]*/, `$1${b.short_name}`)
  .replace(/(<b id="loadName">).*?(<\/b>)/, `$1${b.name}$2`)
  .replace(/(<span id="brandName">).*?(<\/span>)/, `$1${b.name}$2`)
  .replace(/(<meta name="theme-color" content=")[^"]*/, `$1${b.theme}`);
fs.writeFileSync(path.join(root, 'racing.html'), h);
fs.writeFileSync(path.join(root, 'racing.webmanifest'), JSON.stringify({
  name: b.name, short_name: b.short_name, lang: 'ar', dir: 'rtl', start_url: './racing.html', scope: './racing.html', id: './racing.html',
  display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: 'any', background_color: b.theme, theme_color: b.theme,
  icons: [{ src: 'racing/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: 'racing/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: 'racing/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }]
}, null, 2));
console.log('applied', b.name);
