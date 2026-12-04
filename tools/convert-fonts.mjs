// Converts EMS single-line SVG fonts (SIL OFL) into compact stroke JSON for the magic writer.
// Usage: node tools/convert-fonts.mjs <svg_fonts_dir> <out_dir>
import fs from 'fs';
const [dir, out] = process.argv.slice(2);
const fonts = {
  felix: 'EMSFelix', elfin: 'EMSElfin', allure: 'EMSAllure',
  school: 'EMSReadability', slanted: 'EMSReadabilityItalic', rounded: 'EMSNixish',
  cursive: 'HersheyScript1', engineer: 'EMSTech',
};
const ent = s => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
for (const [key, file] of Object.entries(fonts)) {
  const svg = fs.readFileSync(`${dir}/${file}.svg`, 'utf8');
  const num = re => +(svg.match(re) || [])[1];
  const font = { name: file.replace('EMS', ''), em: num(/units-per-em="([\d.]+)"/), ascent: num(/ascent="([\d.]+)"/),
    descent: num(/descent="(-?[\d.]+)"/), xHeight: num(/x-height="([\d.]+)"/), glyphs: {} };
  for (const m of svg.matchAll(/<glyph unicode="([^"]*)"[^>]*?horiz-adv-x="([\d.]+)"(?: d="([^"]*)")?/g)) {
    const ch = ent(m[1]); if ([...ch].length !== 1) continue;
    const strokes = []; let cur = null;
    const toks = (m[3] || '').match(/[MLZ]|-?[\d.]+(?:e-?\d+)?/gi) || [];
    for (let i = 0; i < toks.length;) {
      let t = toks[i];
      if (t === 'M') { cur = []; strokes.push(cur); i++; continue; }
      if (t === 'L' || t === 'Z' || t === 'z') { i++; continue; }
      if (!cur) { cur = []; strokes.push(cur); }
      cur.push(Math.round(+toks[i]), Math.round(+toks[i + 1])); i += 2;
    }
    font.glyphs[ch] = { a: Math.round(+m[2]), s: strokes.filter(s => s.length >= 2) };
  }
  fs.writeFileSync(`${out}/${key}.json`, JSON.stringify(font));
  console.log(key, Object.keys(font.glyphs).length, 'glyphs');
}
