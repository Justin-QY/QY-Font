'use strict';
/*
 * 对本机 QY Font 资料库执行一次“授权标签复核”。
 *
 * 用法（默认只预览，不写入）：
 *   node tools/apply-license-inference.cjs
 *   node tools/apply-license-inference.cjs --apply
 *   node tools/apply-license-inference.cjs --apply --json report.json
 *
 * 写入走 app/library.cjs 的 applyLicenseReviews（校验 + 原子写 + .bak 备份），
 * 并记录 licenseReview 与 licenseHistory，界面上会显示“授权复核”和时间。
 */

const fs = require('node:fs');
const path = require('node:path');
const { Library } = require('../app/library.cjs');
const { inferLicense } = require('../app/license-inference.cjs');

const apply = process.argv.includes('--apply');
const jsonIndex = process.argv.indexOf('--json');
const jsonPath = jsonIndex >= 0 ? process.argv[jsonIndex + 1] : '';
const root = process.env.QYFONT_DATA_DIR || path.join(process.env.LOCALAPPDATA || process.env.APPDATA || process.cwd(), 'QYFont');

const library = new Library(root);
const reviewedAt = new Date().toISOString();
const reviews = [];
const changes = [];
const skipped = [];

for (const font of library.list()) {
  if (font.license !== 'unknown' || font.manualLicense || font.manualLicenseEvidence) continue;
  const info = inferLicense({
    family: font.family,
    aliases: font.aliases,
    licenseText: font.licenseText,
    paths: (font.files || []).map(file => file.path),
    registered: (font.files || []).some(file => file.registered)
  });
  if (info.license === 'unknown') {
    skipped.push({ family: font.family, basis: info.basis });
    continue;
  }
  reviews.push({
    family: font.family,
    license: info.license,
    fileKey: library.licenseFileKey(font),
    source: info.source,
    basis: info.basis,
    note: info.note,
    reviewedAt,
    embeddedEvidence: String(info.evidence || '').slice(0, 3000)
  });
  changes.push({ family: font.family, license: info.license, category: info.category, source: info.source });
}

const counts = {};
for (const change of changes) counts[change.license] = (counts[change.license] || 0) + 1;

console.log(`资料库：${root}`);
console.log(`待处理（unknown）：${changes.length + skipped.length}`);
console.log(`可复核：${changes.length}，仍待核实：${skipped.length}`);
console.log('分类统计：', counts);
for (const change of changes) console.log(`  ${change.license.padEnd(8)} ${change.family}  ←  ${change.category}`);
if (skipped.length) {
  console.log('\n仍无法判断：');
  for (const item of skipped) console.log(`  ${item.family}  (${item.basis})`);
}

if (jsonPath) {
  fs.writeFileSync(path.resolve(jsonPath), JSON.stringify({ at: reviewedAt, root, counts, changes, skipped }, null, 2), 'utf8');
  console.log(`\n报告已写入：${path.resolve(jsonPath)}`);
}

if (!apply) {
  console.log('\n预览模式：未写入资料库。确认后加 --apply 执行。');
  process.exit(0);
}

if (!reviews.length) {
  console.log('\n没有需要写入的复核记录。');
  process.exit(0);
}

const changed = library.applyLicenseReviews(reviews);
console.log(`\n已写入 ${changed} 款字体的授权复核结果。`);
