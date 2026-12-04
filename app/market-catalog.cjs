'use strict';
/*
 * 字体市场目录构建与校验。
 *
 * Google Fonts 目录来自两个公开接口：
 *  - Fontsource 公共 API：字体名称、分类、语言覆盖、许可证
 *  - GitHub API：google/fonts 仓库文件树，用来定位可直接安装的 TTF/OTF
 * 生成结果固定到 GitHub 返回的提交 SHA，下载地址不会随 main 分支漂移。
 */

const MAX_ENTRIES = 6000;
const MAX_BYTES = 100 * 1024 * 1024;
const ALLOWED_HOSTS = new Set(['raw.githubusercontent.com', 'github.com', 'objects.githubusercontent.com', 'cdn.jsdelivr.net']);
const IMAGE_EXTENSIONS = /\.(?:ttf|otf|ttc|otc)$/i;

const clean = (value, max = 500) => String(value || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, max);
const normalize = value => String(value || '').normalize('NFC').toLowerCase().replace(/[^a-z0-9㐀-鿿]/g, '');
const httpsLink = value => {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
};

const SUBSET_LABELS = {
  latin: '拉丁',
  'latin-ext': '拉丁扩展',
  vietnamese: '越南语',
  cyrillic: '西里尔',
  'cyrillic-ext': '西里尔扩展',
  greek: '希腊语',
  'greek-ext': '希腊语扩展',
  math: '数学符号',
  symbols: '符号',
  symbols2: '符号',
  japanese: '日文',
  korean: '韩文',
  'chinese-simplified': '简体中文',
  'chinese-traditional': '繁体中文',
  'chinese-hongkong': '繁体中文',
  devanagari: '天城文',
  hebrew: '希伯来文',
  arabic: '阿拉伯文',
  thai: '泰文',
  khmer: '高棉文',
  telugu: '泰卢固文',
  tamil: '泰米尔文',
  bengali: '孟加拉文',
  gujarati: '古吉拉特文',
  gurmukhi: '旁遮普文',
  kannada: '卡纳达文',
  malayalam: '马拉雅拉姆文',
  myanmar: '缅甸文',
  sinhala: '僧伽罗文'
};

const SAMPLES = {
  zh: '滚滚长江东逝水',
  ja: 'いろはにほへと',
  ko: '다람쥐 헌 쳇바퀴',
  latin: 'The quick brown fox'
};

function scriptFor(subsets = []) {
  const set = new Set((Array.isArray(subsets) ? subsets : []).map(value => String(value).toLowerCase()));
  if (set.has('chinese-simplified') || set.has('chinese-traditional') || set.has('chinese-hongkong')) return 'zh';
  if (set.has('japanese')) return 'ja';
  if (set.has('korean')) return 'ko';
  return 'latin';
}

function categoryFor(meta, script = scriptFor(meta?.subsets)) {
  const base = String(meta?.category || '').toLowerCase();
  if (base === 'icons') return '图标';
  if (base === 'sans-serif') return script === 'zh' ? '中文黑体' : script === 'ja' || script === 'ko' ? '日韩字体' : '西文无衬线';
  if (base === 'serif') return script === 'zh' ? '中文宋体' : script === 'ja' || script === 'ko' ? '日韩字体' : '西文衬线';
  if (base === 'display') return script === 'zh' ? '中文标题' : script === 'ja' || script === 'ko' ? '日韩字体' : '西文展示';
  if (base === 'handwriting') return script === 'zh' ? '中文手写' : script === 'ja' || script === 'ko' ? '日韩字体' : '西文手写';
  if (base === 'monospace') return script === 'zh' ? '中文等宽' : script === 'ja' || script === 'ko' ? '日韩字体' : '西文与等宽';
  return '其他';
}

function licenseFor(meta) {
  const raw = String(meta?.license || '').toLowerCase();
  if (raw.includes('ofl')) return { license: 'OFL 1.1', licenseUrl: 'https://openfontlicense.org/' };
  if (raw.includes('apache')) return { license: 'Apache 2.0', licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0' };
  if (raw.includes('ufl')) return { license: 'UFL 1.0', licenseUrl: 'https://ubuntu.com/legal/font-licence' };
  return { license: clean(meta?.license || '开源许可', 40), licenseUrl: '' };
}

const SUBSET_PRIORITY = ['chinese-simplified', 'chinese-traditional', 'chinese-hongkong', 'japanese', 'korean', 'latin', 'latin-ext'];
function subsetText(subsets = [], max = 4) {
  const priority = value => {
    const index = SUBSET_PRIORITY.indexOf(String(value).toLowerCase());
    return index < 0 ? SUBSET_PRIORITY.length : index;
  };
  return [...(Array.isArray(subsets) ? subsets : [])]
    .sort((a, b) => priority(a) - priority(b))
    .map(value => SUBSET_LABELS[String(value).toLowerCase()] || clean(value, 20))
    .filter(Boolean)
    .slice(0, max)
    .join('、');
}

function descriptionFor(meta, category, script) {
  const coverage = subsetText(meta?.subsets) || '多语言字符';
  const kind = category.includes('图标') ? '图标字体'
    : category.includes('等宽') ? '等宽字体'
    : category.includes('手写') ? '手写字体'
    : category.includes('宋') ? '宋体'
    : category.includes('黑') ? '黑体'
    : category.includes('标题') ? '标题字体'
    : category.includes('无衬线') ? '无衬线字体'
    : category.includes('衬线') ? '衬线字体'
    : category.includes('展示') ? '展示字体'
    : '字体';
  return clean(`${meta.family} 是 Google Fonts 的开源${kind}，覆盖${coverage}，可免费商用。`, 180);
}

function fileScore(file) {
  const name = String(file?.rel || '').split('/').pop() || '';
  let score = 0;
  if (/\[[^\]]+\]/.test(name)) score += 80;
  if (/regular|book|normal|roman/i.test(name)) score += 60;
  if (/italic|oblique/i.test(name)) score -= 120;
  if (/(bold|black|heavy|light|thin|medium|semibold|extrabold|extralight|condensed|expanded|wide|narrow)/i.test(name)) score -= 15;
  if (/\/static\//i.test(file?.rel || '')) score -= 25;
  if (/\.ttf$/i.test(name)) score += 5;
  return score;
}

function chooseFile(files) {
  return [...files].sort((a, b) => fileScore(b) - fileScore(a) || String(a.rel).localeCompare(String(b.rel)) || a.size - b.size)[0] || null;
}

function rawUrl(treeSha, filePath) {
  return `https://raw.githubusercontent.com/google/fonts/${treeSha}/${String(filePath).split('/').map(encodeURIComponent).join('/')}`;
}

function buildGoogleCatalog(tree, fontsource, options = {}) {
  if (!tree || !Array.isArray(tree.tree)) throw Error('Google Fonts 文件目录格式无效。');
  if (tree.truncated) throw Error('Google Fonts 目录过大，GitHub 返回了截断数据，请稍后重试。');
  const treeSha = clean(tree.sha, 80);
  if (!/^[0-9a-f]{40}$/i.test(treeSha)) throw Error('Google Fonts 目录缺少有效的提交 SHA。');
  if (!Array.isArray(fontsource)) throw Error('Fontsource 字体元数据格式无效。');

  const metaBySlug = new Map();
  for (const item of fontsource) {
    if (!item || item.type !== 'google' || !item.id || !item.family) continue;
    const key = normalize(item.id);
    if (key) metaBySlug.set(key, item);
  }

  const familyFiles = new Map();
  for (const node of tree.tree) {
    if (!node || node.type !== 'blob') continue;
    const match = /^(ofl|apache|ufl)\/([^/]+)\/(.+\.(?:ttf|otf))$/i.exec(String(node.path || ''));
    if (!match) continue;
    const [, top, dir, rel] = match;
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(dir)) continue;
    if (!familyFiles.has(dir)) familyFiles.set(dir, { top, files: [] });
    familyFiles.get(dir).files.push({ rel, path: node.path, size: Number(node.size) || 0 });
  }

  const fonts = [], seenFamilies = new Set(), seenIds = new Set();
  for (const [dir, data] of familyFiles) {
    const meta = metaBySlug.get(normalize(dir));
    if (!meta) continue;
    const familyKey = normalize(meta.family);
    if (!familyKey || seenFamilies.has(familyKey)) continue;
    const chosen = chooseFile(data.files);
    if (!chosen || !chosen.size || chosen.size > MAX_BYTES) continue;
    const id = `google-${String(dir).toLowerCase()}`;
    if (!/^[a-z0-9-]{2,80}$/.test(id) || seenIds.has(id)) continue;
    const script = scriptFor(meta.subsets);
    const category = categoryFor(meta, script);
    const license = licenseFor(meta);
    const file = String(chosen.rel).split('/').pop();
    if (!IMAGE_EXTENSIONS.test(file)) continue;
    seenFamilies.add(familyKey);
    seenIds.add(id);
    fonts.push({
      id,
      name: clean(meta.family, 160),
      family: clean(meta.family, 160),
      aliases: [clean(meta.family, 160)],
      publisher: 'Google Fonts',
      description: descriptionFor(meta, category, script),
      category,
      tags: [category, ...(Array.isArray(meta.subsets) ? meta.subsets.slice(0, 6) : []), ...(meta.variable ? ['variable'] : [])],
      license: license.license,
      licenseUrl: license.licenseUrl,
      homepage: `https://github.com/google/fonts/tree/${treeSha}/${data.top}/${dir}`,
      file,
      url: rawUrl(treeSha, chosen.path),
      size: chosen.size,
      script,
      sample: SAMPLES[script],
      sourceId: 'google',
      source: 'Google Fonts'
    });
  }

  fonts.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return {
    source: 'Google Fonts',
    sourceUrl: 'https://github.com/google/fonts',
    updatedAt: options.updatedAt || new Date().toISOString(),
    treeSha,
    fonts
  };
}

function validateEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = clean(entry.id, 80).toLowerCase();
  if (!/^[a-z0-9-]{2,80}$/.test(id)) return null;
  const file = clean(entry.file, 160);
  if (!/^[A-Za-z0-9._\[\],+() 㐀-鿿-]+\.(?:ttf|otf|ttc|otc)$/i.test(file)) return null;
  let url;
  try { url = new URL(entry.url); } catch { return null; }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) return null;
  const size = Number(entry.size) || 0;
  if (size < 0 || size > MAX_BYTES) return null;
  const name = clean(entry.name || entry.family, 160);
  const family = clean(entry.family || entry.name, 160);
  if (!name || !family) return null;
  const sha256 = clean(entry.sha256, 64).toLowerCase();
  if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) return null;
  const sourceId = clean(entry.sourceId, 40) || 'unknown';
  const source = clean(entry.source, 80) || sourceId;
  const script = ['zh', 'ja', 'ko', 'latin'].includes(entry.script) ? entry.script : 'latin';
  return {
    id,
    name,
    family,
    aliases: Array.isArray(entry.aliases) ? entry.aliases.map(value => clean(value, 160)).filter(Boolean).slice(0, 12) : [name],
    publisher: clean(entry.publisher, 160) || source,
    description: clean(entry.description, 220),
    category: clean(entry.category, 60) || '其他',
    tags: Array.isArray(entry.tags) ? entry.tags.map(value => clean(value, 60)).filter(Boolean).slice(0, 16) : [],
    license: clean(entry.license, 60) || '开源许可',
    licenseUrl: httpsLink(entry.licenseUrl),
    homepage: httpsLink(entry.homepage),
    file,
    url: url.href,
    size,
    sha256,
    script,
    sample: clean(entry.sample, 80) || SAMPLES[script],
    sourceId,
    source
  };
}

function validateCatalog(catalog, expectedSourceId = '') {
  if (!catalog || !Array.isArray(catalog.fonts)) throw Error('字体目录格式无效。');
  const seen = new Set(), fonts = [];
  for (const raw of catalog.fonts.slice(0, MAX_ENTRIES)) {
    const entry = validateEntry(raw);
    if (!entry || seen.has(entry.id)) continue;
    if (expectedSourceId && entry.sourceId !== expectedSourceId) continue;
    seen.add(entry.id);
    fonts.push(entry);
  }
  if (!fonts.length) throw Error('字体目录里没有可用字体。');
  return {
    source: clean(catalog.source, 80) || '字体市场',
    sourceUrl: clean(catalog.sourceUrl, 500),
    updatedAt: clean(catalog.updatedAt, 40),
    treeSha: clean(catalog.treeSha, 80),
    fonts
  };
}

module.exports = {
  MAX_ENTRIES,
  MAX_BYTES,
  buildGoogleCatalog,
  validateCatalog,
  validateEntry,
  normalize,
  clean,
  scriptFor,
  categoryFor,
  licenseFor,
  SAMPLES
};
