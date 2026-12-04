// 从「本机已安装字体」生成字匣 seed 演示资料库（families.json / faces.json / font-metadata.json）
// 用法：node tools/gen-seed.mjs    （在工程根目录运行）
// 说明：官方分享版刻意不含 seed（作者私人演示库），此脚本用同一套 fontkit 规则在任意机器重建。
import * as fontkit from 'fontkit';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'seed');
fs.mkdirSync(OUT, { recursive: true });

const dirs = [
  path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'),
  path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts'),
];
const exts = new Set(['.ttf', '.otf', '.ttc', '.otc', '.woff', '.woff2']);
const clean = (v, max = 3000) => String(v || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, max);
const optional = (read, fb) => { try { return read() ?? fb; } catch { return fb; } };
const localized = r => r && (r.zh || r['zh-CN'] || r['zh-Hans'] || r['zh-TW'] || r.en || Object.values(r)[0]);
const oflTest = t => /This Font Software is licensed under the SIL Open Font License[\s,]+Version 1\.1|SIL OPEN FONT LICENSE Version 1\.1/i.test(t || '');

function readRegistryFontPaths() {
  if (process.platform !== 'win32') return Promise.resolve([]);
  const script = "$ErrorActionPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$r=@();foreach($k in @('HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts','HKCU:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts')){$i=Get-ItemProperty -LiteralPath $k;foreach($p in $i.PSObject.Properties){if($p.Name -notlike 'PS*' -and $p.Value -is [string]){$r+=$p.Value}}};ConvertTo-Json -InputObject $r -Compress";
  return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) => {
    if (error) return resolve([]);
    try { const rows = JSON.parse(stdout.replace(/^\uFEFF/, '')); const arr = Array.isArray(rows) ? rows : [rows]; resolve(arr.filter(p => typeof p === 'string').flatMap(p => { p = p.replace(/%([^%]+)%/g, (m, n) => process.env[n] || m); return path.isAbsolute(p) ? [p] : dirs.map(d => path.join(d, p)); })); } catch { resolve([]); }
  }));
}

const files = []; const seen = new Set();
for (const d of dirs) { if (!fs.existsSync(d)) continue; for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isFile() && exts.has(path.extname(e.name).toLowerCase())) { const p = path.join(d, e.name); if (!seen.has(p.toLowerCase())) { seen.add(p.toLowerCase()); files.push(p); } } } }
for (const p of await readRegistryFontPaths()) { try { if (fs.existsSync(p) && fs.statSync(p).isFile() && exts.has(path.extname(p).toLowerCase()) && !seen.has(path.resolve(p).toLowerCase())) { seen.add(path.resolve(p).toLowerCase()); files.push(path.resolve(p)); } } catch {} }

const families = new Map(); // pref -> {aliases:Set, paths:Set, ofl:true, faces:[]}
const metadata = {};
let facesCount = 0;

for (const file of files) {
  try {
    const buf = await fs.promises.readFile(file);
    const size = buf.length;
    const container = fontkit.create(buf);
    const list = container.fonts || [container];
    for (const [face, font] of list.entries()) {
      facesCount++;
      const names = optional(() => font.name.records, {});
      const fam = clean(localized(names.preferredFamily) || localized(names.fontFamily) || optional(() => font.familyName, '') || optional(() => font.fullName, '') || path.basename(file, path.extname(file)), 200);
      const style = clean(localized(names.preferredSubfamily) || optional(() => font.subfamilyName, 'Regular'), 120);
      const postscript = clean(optional(() => font.postscriptName, ''), 200);
      const version = clean(optional(() => font.version, ''), 100);
      const license = clean(localized(names.license), 3000);
      const os2 = optional(() => font['OS/2'], {});
      const meta = {
        ...taxonomyMeta(optional(() => font.characterSet, [])),
        panose: os2.panose, familyClass: (os2.sFamilyClass || 0) >> 8, widthClass: os2.usWidthClass,
        variable: Object.keys(optional(() => font.variationAxes, {})).length > 0,
        italic: Boolean(optional(() => font.italicAngle, 0)),
        fixedPitch: Boolean(optional(() => font.post?.isFixedPitch, false)),
      };
      if (!families.has(fam)) families.set(fam, { aliases: new Set(), paths: new Set(), records: [], q: null });
      const g = families.get(fam);
      g.aliases.add(optional(() => font.familyName, '')); g.aliases.add(optional(() => font.fullName, ''));
      g.paths.add(file);
      g.records.push({ family: fam, file, face, style, postscript, bytes: size, license, version, registration: ['扫描本机已安装字体'] });
      const isRegular = /^(Regular|常规|正常)$/i.test(style);
      if (!g.q || isRegular) g.q = { ...meta, aliases: [...g.aliases].filter(Boolean).join(' / ').slice(0, 1200), sourceKey: 'seed:' + file + ':' + face };
      if (!metadata[fam] || isRegular) metadata[fam] = g.q;
    }
  } catch (e) { /* skip unreadable */ }
}

const familiesOut = [...families.entries()].map(([fam, g]) => {
  const ofl = g.records.every(r => oflTest(r.license));
  return {
    family: fam,
    aliases: [...g.aliases].filter(Boolean).join(' / ').slice(0, 1200),
    paths: [...g.paths],
    category: ofl ? '免费商用（OFL 1.1）' : '待核实',
    basis: ofl ? '本机字体内嵌 SIL OFL 1.1 许可（seed 生成）。' : '从本机字体目录/注册表扫描；尚未核实商用许可。',
    source: ofl ? '字体文件内嵌许可' : '本机已安装字体',
    restriction: ofl ? '商业作品可使用；字体文件修改和再分发须遵 OFL。' : '已安装不等于免费商用，可在详情补充许可证。',
    registered: true,
  };
});
const facesOut = [...families.values()].flatMap(g => g.records);

fs.writeFileSync(path.join(OUT, 'families.json'), JSON.stringify(familiesOut, null, 2));
fs.writeFileSync(path.join(OUT, 'faces.json'), JSON.stringify(facesOut, null, 2));
fs.writeFileSync(path.join(OUT, 'font-metadata.json'), JSON.stringify(metadata, null, 2));
console.log('seed 生成完成：families=' + familiesOut.length + ' faces=' + facesOut.length + ' → ' + OUT);

// —— 内置的极简脚本统计（与 ui/taxonomy.js metadataFromCodepoints 对齐）——
function taxonomyMeta(points) {
  const RANGES = { han: [[0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xf900, 0xfaff], [0x20000, 0x323af]], kana: [[0x3040, 0x30ff], [0x31f0, 0x31ff], [0xff66, 0xff9d]], hangul: [[0x1100, 0x11ff], [0x3130, 0x318f], [0xac00, 0xd7af]], cyrillic: [[0x400, 0x52f]], greek: [[0x370, 0x3ff], [0x1f00, 0x1fff]], arabic: [[0x600, 0x6ff], [0xfb50, 0xfdff], [0xfe70, 0xfeff]], hebrew: [[0x590, 0x5ff]], devanagari: [[0x900, 0x97f]], thai: [[0xe00, 0xe7f]] };
  const scripts = { latin: 0, han: 0, kana: 0, hangul: 0, cyrillic: 0, greek: 0, arabic: 0, hebrew: 0, devanagari: 0, thai: 0, other: 0 };
  let basicLatin = 0, digits = 0; const unique = new Set(points);
  for (const cp of unique) {
    if ((cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122)) basicLatin++;
    if (cp >= 48 && cp <= 57) digits++;
    const ch = String.fromCodePoint(cp); if (!/\p{Letter}/u.test(ch)) continue;
    if (/\p{Script=Latin}/u.test(ch)) { scripts.latin++; continue; }
    if (/[\p{Script=Common}\p{Script=Inherited}]/u.test(ch)) continue;
    let found = false;
    for (const [k, rs] of Object.entries(RANGES)) { if (rs.some(([a, b]) => cp >= a && cp <= b)) { scripts[k]++; found = true; break; } }
    if (!found) scripts.other++;
  }
  return { verified: unique.size > 0, characterCount: unique.size, basicLatin, digits, scripts, sampleHanComplete: [...'滚滚长江东逝水'].every(c => unique.has(c.codePointAt(0))) };
}
