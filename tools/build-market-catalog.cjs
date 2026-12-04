'use strict';
/*
 * 生成 app/market/google-fonts.json。
 *
 * 用法：
 *   node tools/build-market-catalog.cjs
 *   node tools/build-market-catalog.cjs --tree path/to/tree.json --fontsource path/to/fonts.json
 *
 * 未指定本地文件时，会从 GitHub API 和 Fontsource API 拉取最新目录。
 */

const fs = require('node:fs');
const path = require('node:path');
const { buildGoogleCatalog, validateCatalog } = require('../app/market-catalog.cjs');

const args = process.argv.slice(2);
const arg = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : '';
};

async function fetchJson(url, limit) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'QYFont-catalog-builder',
      Accept: 'application/json'
    }
  });
  if (!response.ok) throw Error(`${url} 返回 HTTP ${response.status}`);
  const text = await response.text();
  if (Buffer.byteLength(text) > limit) throw Error(`${url} 返回内容过大`);
  return JSON.parse(text);
}

(async () => {
  const treePath = arg('--tree');
  const fontsourcePath = arg('--fontsource');
  const outputPath = arg('--out') || path.join(__dirname, '..', 'app', 'market', 'google-fonts.json');

  const tree = treePath
    ? JSON.parse(await fs.promises.readFile(treePath, 'utf8'))
    : await fetchJson('https://api.github.com/repos/google/fonts/git/trees/main?recursive=1', 24 * 1024 * 1024);
  const fontsource = fontsourcePath
    ? JSON.parse(await fs.promises.readFile(fontsourcePath, 'utf8'))
    : await fetchJson('https://api.fontsource.org/v1/fonts', 8 * 1024 * 1024);

  const catalog = validateCatalog(buildGoogleCatalog(tree, fontsource), 'google');
  await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.promises.writeFile(outputPath, JSON.stringify(catalog, null, 2) + '\n');
  const cjk = catalog.fonts.filter(font => font.script !== 'latin').length;
  console.log(`写入 ${outputPath}`);
  console.log(`Google Fonts：${catalog.fonts.length} 款（中文 ${catalog.fonts.filter(f => f.script === 'zh').length}，日韩 ${catalog.fonts.filter(f => f.script === 'ja' || f.script === 'ko').length}）`);
  console.log(`提交：${catalog.treeSha}`);
})().catch(error => {
  console.error(error.stack || error.message);
  process.exit(1);
});
