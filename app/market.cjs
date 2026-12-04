'use strict';
/*
 * 字体市场：下载免费可商用字体并按用户级安装到 Windows。
 *
 * 目录来源：
 *  - app/market/fonts-market.json：内置精选字体（固定 SHA-256）
 *  - app/market/lxgw-fonts.json：霞鹜开源字库（GitHub Releases，固定 SHA-256）
 *  - app/market/google-fonts.json：Google Fonts 全量目录（固定 GitHub 提交）
 *  - 用户目录下的 catalog-google.json：通过 Fontsource API + GitHub API 刷新后的缓存
 *
 * 安全边界：
 *  - 渲染层只能传字体 id，不能传 URL。
 *  - 只允许 https + 白名单主机（GitHub / jsDelivr）。
 *  - 下载后校验文件大小与 SHA-256（有摘要时），再用 fontkit 解析确认是有效字体。
 *  - 只安装 TTF/OTF/TTC/OTC，安装到当前用户字体目录并写 HKCU，不需要管理员权限。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const fontkit = require('fontkit');
const { net, session } = require('electron');
const { buildGoogleCatalog, validateCatalog, normalize, clean } = require('./market-catalog.cjs');

const MAX_BYTES = 100 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 600000;
const ALLOWED_HOSTS = new Set(['raw.githubusercontent.com', 'github.com', 'objects.githubusercontent.com', 'cdn.jsdelivr.net']);
const FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.ttc', '.otc']);
const CATALOG_FILES = [
  { id: 'curated', label: '精选字体', file: 'fonts-market.json' },
  { id: 'lxgw', label: '霞鹜开源字库', file: 'lxgw-fonts.json' },
  { id: 'google', label: 'Google Fonts', file: 'google-fonts.json' }
];

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

/* 允许“字体名 + 字重/字形”的匹配，避免把 Roboto 误判成 Roboto Slab。 */
const STYLE_SUFFIX = /^(thin|extralight|ultralight|light|regular|book|normal|medium|semibold|demibold|bold|extrabold|ultrabold|black|heavy|italic|oblique|variable|vf|roman|slanted|condensed|expanded|narrow|wide)*$/i;

function isRegularStyle(style) {
  return /^(regular|book|normal|常规|标准|正常)$/i.test(clean(style, 80));
}

/* GitHub raw 在部分网络下较慢，失败时改用 jsDelivr 镜像；内容仍以 SHA-256 校验。 */
function mirrorUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.hostname !== 'raw.githubusercontent.com') return '';
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 4) return '';
    return `https://cdn.jsdelivr.net/gh/${parts[0]}/${parts[1]}@${parts[2]}/${parts.slice(3).join('/')}`;
  } catch { return ''; }
}

class FontMarket {
  constructor(library, root) {
    this.library = library;
    this.root = path.join(root, 'market');
    this.googleCachePath = path.join(this.root, 'catalog-google.json');
    this.downloadSession = null;
    this.sources = [];
    this.fonts = [];
    this.byId = new Map();
    this.catalog = { source: '', sourceUrl: '', updatedAt: '', error: '', fonts: [] };
    this.loadSources();
  }

  loadSources() {
    const loadedSources = [];
    for (const spec of CATALOG_FILES) {
      const candidates = spec.id === 'google'
        ? [this.googleCachePath, path.join(__dirname, 'market', spec.file)]
        : [path.join(__dirname, 'market', spec.file)];
      let source = null, error = '';
      for (const file of candidates) {
        try {
          if (!fs.existsSync(file)) continue;
          const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
          const catalog = validateCatalog({
            ...parsed,
            source: spec.label,
            fonts: (parsed.fonts || []).map(entry => {
              const script = entry.script || (/中文|书法|手写/.test(entry.category || '') ? 'zh' : 'latin');
              return {
                ...entry,
                sourceId: entry.sourceId || spec.id,
                source: entry.source || spec.label,
                script,
                sample: entry.sample || (script === 'zh' ? '滚滚长江东逝水' : 'The quick brown fox')
              };
            })
          }, spec.id);
          source = {
            id: spec.id,
            label: spec.label,
            source: catalog.source || spec.label,
            sourceUrl: catalog.sourceUrl,
            updatedAt: catalog.updatedAt,
            fonts: catalog.fonts,
            file
          };
          break;
        } catch (cause) {
          error = cause.message;
        }
      }
      loadedSources.push(source || {
        id: spec.id,
        label: spec.label,
        source: spec.label,
        sourceUrl: '',
        updatedAt: '',
        fonts: [],
        error: error || '目录文件缺失'
      });
    }

    /* 精选与霞鹜优先；Google 全量目录里与它们同名的字体不重复出现。 */
    const seenNames = new Set(), seenIds = new Set(), fonts = [];
    for (const source of loadedSources) {
      for (const entry of source.fonts) {
        const names = [entry.family, entry.name, ...(entry.aliases || [])].map(normalize).filter(Boolean);
        if (seenIds.has(entry.id) || names.some(name => seenNames.has(name))) continue;
        seenIds.add(entry.id);
        for (const name of names) seenNames.add(name);
        fonts.push(entry);
      }
    }

    this.sources = loadedSources;
    this.fonts = fonts;
    this.byId = new Map(fonts.map(entry => [entry.id, entry]));
    const active = loadedSources.filter(source => source.fonts.length);
    this.catalog = {
      source: active.map(source => source.source).join(' · '),
      sourceUrl: loadedSources.find(source => source.id === 'google')?.sourceUrl || '',
      updatedAt: loadedSources.map(source => source.updatedAt).filter(Boolean).sort().at(-1) || '',
      error: loadedSources.map(source => source.error).filter(Boolean).join('；'),
      fonts
    };
  }

  entry(id) {
    const item = this.byId.get(String(id || ''));
    if (!item) throw Error('字体市场里没有这款字体。');
    return item;
  }

  cachePath(entry) {
    return path.join(this.root, entry.id, entry.file);
  }

  previewFile(id) {
    try {
      const entry = this.entry(id);
      const file = this.cachePath(entry);
      return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
    } catch { return null; }
  }

  installedIndex() {
    const index = new Map();
    for (const font of this.library.data.fonts) {
      if (font.removedAt) continue;
      const names = [font.family, ...String(font.aliases || '').split(' / '), ...(font.files || []).map(file => file.postscript)];
      for (const name of names) {
        const key = normalize(name);
        if (key && !index.has(key)) index.set(key, font.family);
      }
    }
    return index;
  }

  matchesInstalled(entry, index) {
    const needles = [entry.family, entry.name, ...(entry.aliases || [])].map(normalize).filter(Boolean);
    for (const needle of needles) {
      if (index.has(needle)) return { family: index.get(needle) };
      if (needle.length < 4) continue;
      for (const [name, family] of index) {
        if (name.startsWith(needle) && STYLE_SUFFIX.test(name.slice(needle.length))) return { family };
      }
    }
    return null;
  }

  list() {
    const installed = this.installedIndex();
    const sourceCounts = new Map();
    for (const entry of this.fonts) sourceCounts.set(entry.sourceId, (sourceCounts.get(entry.sourceId) || 0) + 1);
    return {
      source: this.catalog.source || '字体市场',
      sourceUrl: this.catalog.sourceUrl || '',
      updatedAt: this.catalog.updatedAt || '',
      error: this.catalog.error || '',
      sources: this.sources.map(source => ({
        id: source.id,
        label: source.source || source.label,
        count: sourceCounts.get(source.id) || 0,
        updatedAt: source.updatedAt || '',
        error: source.error || ''
      })),
      items: this.fonts.map(entry => {
        const file = this.cachePath(entry);
        let downloaded = false;
        try {
          const stat = fs.statSync(file);
          downloaded = stat.isFile() && (!entry.size || stat.size === entry.size);
        } catch {}
        const match = this.matchesInstalled(entry, installed);
        return {
          id: entry.id,
          name: entry.name,
          family: entry.family,
          aliases: entry.aliases || [],
          publisher: entry.publisher,
          description: entry.description,
          category: entry.category,
          tags: entry.tags || [],
          license: entry.license,
          licenseUrl: entry.licenseUrl,
          homepage: entry.homepage,
          file: entry.file,
          size: entry.size,
          downloaded,
          installed: Boolean(match),
          installedFamily: match?.family || '',
          source: entry.source,
          sourceId: entry.sourceId,
          script: entry.script,
          sample: entry.sample
        };
      })
    };
  }

  session() {
    if (!this.downloadSession) {
      this.downloadSession = session.fromPartition('qyfont-market-download');
    }
    return this.downloadSession;
  }

  async fetchJson(url, limit) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      const response = await this.session().fetch(url, {
        headers: {
          'User-Agent': 'QYFont/1.7.0 (+local font market)',
          Accept: 'application/json'
        },
        signal: controller.signal
      });
      if (response.status === 403 || response.status === 429) throw Error('字体目录接口访问次数受限，请稍后再试；内置目录仍然可用。');
      if (!response.ok) throw Error(`目录更新失败（HTTP ${response.status}）。`);
      const text = await response.text();
      if (Buffer.byteLength(text) > limit) throw Error('目录数据超过大小限制。');
      return JSON.parse(text);
    } catch (error) {
      if (error.name === 'AbortError') throw Error('目录更新超时，请检查网络后重试。');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async refresh(onProgress = () => {}) {
    onProgress({ stage: 'catalog', message: '正在获取 Fontsource 字体元数据…' });
    const fontsource = await this.fetchJson('https://api.fontsource.org/v1/fonts', 8 * 1024 * 1024);
    onProgress({ stage: 'catalog', message: '正在获取 Google Fonts 文件目录…' });
    const tree = await this.fetchJson('https://api.github.com/repos/google/fonts/git/trees/main?recursive=1', 24 * 1024 * 1024);
    onProgress({ stage: 'catalog', message: '正在整理字体目录…' });
    const catalog = validateCatalog(buildGoogleCatalog(tree, fontsource), 'google');
    await fs.promises.mkdir(path.dirname(this.googleCachePath), { recursive: true });
    const temp = `${this.googleCachePath}.part`;
    await fs.promises.writeFile(temp, JSON.stringify(catalog));
    await fs.promises.rename(temp, this.googleCachePath);
    this.loadSources();
    onProgress({ stage: 'done', message: `目录已更新，共 ${this.fonts.length} 款字体` });
    return {
      count: catalog.fonts.length,
      total: this.fonts.length,
      treeSha: catalog.treeSha,
      updatedAt: catalog.updatedAt,
      market: this.list()
    };
  }

  async download(entry, onProgress = () => {}) {
    const destination = this.cachePath(entry);
    try {
      const stat = fs.statSync(destination);
      if (stat.isFile() && (!entry.size || stat.size === entry.size)) {
        const cachedHash = entry.sha256 ? await hashFile(destination) : '';
        if (!entry.sha256 || cachedHash === entry.sha256) {
          onProgress({ id: entry.id, stage: 'cached', received: stat.size, total: stat.size });
          return destination;
        }
        await fs.promises.rm(destination, { force: true });
      }
    } catch {}
    await fs.promises.mkdir(path.dirname(destination), { recursive: true });
    let temp = `${destination}.part`;
    await fs.promises.rm(temp, { force: true });
    onProgress({ id: entry.id, stage: 'download', received: 0, total: entry.size || 0 });
    try {
      await this.downloadTo(entry, temp, onProgress, entry.url);
    } catch (primaryError) {
      const mirror = mirrorUrl(entry.url);
      if (!mirror) throw primaryError;
      const mirrorTemp = `${destination}.mirror`;
      await fs.promises.rm(mirrorTemp, { force: true });
      onProgress({ id: entry.id, stage: 'mirror', received: 0, total: entry.size || 0 });
      await this.downloadTo(entry, mirrorTemp, onProgress, mirror);
      temp = mirrorTemp;
    }
    const stat = await fs.promises.stat(temp);
    if (!stat.size) throw Error('下载的字体文件是空的。');
    if (entry.size && stat.size !== entry.size) throw Error(`字体大小校验失败（期望 ${entry.size} 字节，实际 ${stat.size} 字节）。`);
    if (entry.sha256) {
      const hash = await hashFile(temp);
      if (hash !== entry.sha256) throw Error('字体 SHA-256 校验失败，已停止安装。');
    }
    await fs.promises.rename(temp, destination);
    return destination;
  }

  downloadTo(entry, temp, onProgress, rawUrl = entry.url) {
    return new Promise((resolve, reject) => {
      let url;
      try { url = new URL(rawUrl); } catch { return reject(Error('字体下载地址无效。')); }
      if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) return reject(Error('字体下载地址不在允许的市场来源内。'));
      let settled = false, received = 0;
      const stream = fs.createWriteStream(temp);
      const request = net.request({ url: rawUrl, session: this.session(), redirect: 'follow' });
      request.setHeader('User-Agent', 'QYFont/1.7.0 (+local font market)');
      const timer = setTimeout(() => fail(Error('字体下载超时，请检查网络后重试。')), DOWNLOAD_TIMEOUT);
      const fail = error => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        try { request.abort(); } catch {}
        stream.destroy();
        reject(error);
      };
      stream.on('error', fail);
      request.on('response', response => {
        if (settled) return;
        const status = response.statusCode || 0;
        if (status < 200 || status >= 300) return fail(Error(`字体下载失败（HTTP ${status}）。`));
        const lengthHeader = response.headers['content-length'];
        const total = entry.size || Number(Array.isArray(lengthHeader) ? lengthHeader[0] : lengthHeader) || 0;
        response.on('data', chunk => {
          received += chunk.length;
          if (received > MAX_BYTES) return fail(Error('字体文件超过 100MB，已停止下载。'));
          if (!stream.write(chunk)) {
            response.pause();
            stream.once('drain', () => response.resume());
          }
          onProgress({ id: entry.id, stage: 'download', received, total });
        });
        response.on('end', () => {
          stream.end(() => {
            if (settled) return;
            settled = true; clearTimeout(timer);
            resolve();
          });
        });
        response.on('error', fail);
      });
      request.on('error', fail);
      request.end();
    });
  }

  async install(id, onProgress = () => {}) {
    const entry = this.entry(id);
    const source = await this.download(entry, onProgress);
    const parsed = fontkit.openSync(source);
    const faces = parsed.fonts || [parsed];
    if (!faces.length) throw Error('下载的文件不是可识别的字体。');
    const fileHash = entry.sha256 || await hashFile(source);
    const fontDir = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts');
    if (!fontDir || !process.env.LOCALAPPDATA) throw Error('无法定位当前用户的 Windows 字体目录。');

    let fileName = entry.file;
    let destination = path.join(fontDir, fileName);
    if (fs.existsSync(destination)) {
      const existingHash = await hashFile(destination).catch(() => '');
      if (existingHash !== fileHash) {
        const extension = path.extname(fileName);
        const base = path.basename(fileName, extension);
        fileName = `${base}-${fileHash.slice(0, 8)}${extension}`;
        destination = path.join(fontDir, fileName);
      }
    }

    const extension = path.extname(fileName).toLowerCase();
    const registryType = extension === '.otf' || extension === '.otc' ? 'OpenType' : 'TrueType';
    const installed = [];
    for (const face of faces) {
      const family = clean(face.familyName || entry.family || entry.name, 200);
      const style = clean(face.subfamilyName || 'Regular', 120);
      if (!family) continue;
      const registryName = `${family}${isRegularStyle(style) ? '' : ' ' + style} (${registryType})`;
      const result = await this.installFile({ source, fileName, registryName });
      installed.push({ family, style, path: result.destination || destination, registryName });
    }
    if (!installed.length) throw Error('字体文件里没有可安装的字面。');
    onProgress({ id: entry.id, stage: 'installed', received: 1, total: 1 });
    return { entry: { id: entry.id, name: entry.name, family: entry.family }, installed };
  }

  installFile({ source, fileName, registryName }) {
    return new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'font-install.ps1'), '-Source', source, '-FileName', fileName, '-RegistryName', registryName],
        { windowsHide: true, timeout: 60000, encoding: 'utf8', maxBuffer: 1024 * 1024 },
        (error, stdout, stderr) => {
          if (error) return reject(Error(clean(stderr || error.message, 500) || '安装字体失败。'));
          try { resolve(JSON.parse(String(stdout || '').trim())); }
          catch { resolve({ destination: path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts', fileName), registryName, fileName }); }
        }
      );
    });
  }
}

module.exports = { FontMarket };
