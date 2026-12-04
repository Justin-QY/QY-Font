'use strict';
/*
 * 生成 app/market/lxgw-fonts.json。
 *
 * 通过 GitHub Releases API 读取霞鹜（LXGW）开源字库的最新 TTF 直链、
 * 文件大小与 SHA-256 摘要，生成可安装的字体市场条目。
 */

const fs = require('node:fs');
const path = require('node:path');
const { validateCatalog } = require('../app/market-catalog.cjs');

const OUTPUT = path.join(__dirname, '..', 'app', 'market', 'lxgw-fonts.json');
const SAMPLE = '滚滚长江东逝水';

const REPOS = [
  {
    repo: 'lxgw/LxgwWenKai',
    license: 'OFL 1.1',
    licensePath: 'OFL.txt',
    fonts: [
      {
        asset: 'LXGWWenKai-Regular.ttf',
        id: 'lxgw-wenkai',
        name: '霞鹜文楷',
        family: 'LXGW WenKai',
        aliases: ['LXGW WenKai', '霞鹜文楷'],
        category: '中文手写',
        description: '霞鹜文楷是一款开源楷体，字形清秀，适合正文、阅读与排版。',
        tags: ['chinese-simplified', 'chinese-traditional', 'handwriting', 'kaiti']
      },
      {
        asset: 'LXGWWenKaiMono-Regular.ttf',
        id: 'lxgw-wenkai-mono',
        name: '霞鹜文楷等宽',
        family: 'LXGW WenKai Mono',
        aliases: ['LXGW WenKai Mono', '霞鹜文楷等宽'],
        category: '中文等宽',
        description: '霞鹜文楷等宽版，中英文等宽对齐，适合代码、表格与混排。',
        tags: ['chinese-simplified', 'chinese-traditional', 'monospace']
      }
    ]
  },
  {
    repo: 'lxgw/LxgwWenKaiGB',
    license: 'OFL 1.1',
    licensePath: 'OFL.txt',
    fonts: [
      {
        asset: 'LXGWWenKaiGB-Regular.ttf',
        id: 'lxgw-wenkai-gb',
        name: '霞鹜文楷 GB',
        family: 'LXGW WenKai GB',
        aliases: ['LXGW WenKai GB', '霞鹜文楷 GB', '霞鹜文楷GB'],
        category: '中文手写',
        description: '霞鹜文楷 GB 版，按中国大陆用字规范整理，适合简体正文与阅读。',
        tags: ['chinese-simplified', 'handwriting', 'kaiti']
      },
      {
        asset: 'LXGWWenKaiMonoGB-Regular.ttf',
        id: 'lxgw-wenkai-mono-gb',
        name: '霞鹜文楷 GB 等宽',
        family: 'LXGW WenKai Mono GB',
        aliases: ['LXGW WenKai Mono GB', '霞鹜文楷 GB 等宽', '霞鹜文楷GB等宽'],
        category: '中文等宽',
        description: '霞鹜文楷 GB 等宽版，中英文对齐，适合简体代码与表格排版。',
        tags: ['chinese-simplified', 'monospace']
      }
    ]
  },
  {
    repo: 'lxgw/LxgwWenKai-Screen',
    license: 'OFL 1.1',
    licensePath: 'OFL.txt',
    fonts: [
      {
        asset: 'LXGWWenKaiScreen.ttf',
        id: 'lxgw-wenkai-screen',
        name: '霞鹜文楷屏幕阅读版',
        family: 'LXGW WenKai Screen',
        aliases: ['LXGW WenKai Screen', '霞鹜文楷屏幕阅读版'],
        category: '中文手写',
        description: '霞鹜文楷屏幕阅读版，针对屏幕显示优化，适合长文阅读与网页排版。',
        tags: ['chinese-simplified', 'chinese-traditional', 'handwriting', 'screen']
      },
      {
        asset: 'LXGWWenKaiMonoScreen.ttf',
        id: 'lxgw-wenkai-mono-screen',
        name: '霞鹜文楷等宽屏幕阅读版',
        family: 'LXGW WenKai Mono Screen',
        aliases: ['LXGW WenKai Mono Screen', '霞鹜文楷等宽屏幕阅读版'],
        category: '中文等宽',
        description: '霞鹜文楷等宽屏幕阅读版，兼顾等宽对齐与屏幕阅读。',
        tags: ['chinese-simplified', 'chinese-traditional', 'monospace', 'screen']
      },
      {
        asset: 'LXGWWenKaiGBScreen.ttf',
        id: 'lxgw-wenkai-gb-screen',
        name: '霞鹜文楷 GB 屏幕阅读版',
        family: 'LXGW WenKai GB Screen',
        aliases: ['LXGW WenKai GB Screen', '霞鹜文楷 GB 屏幕阅读版'],
        category: '中文手写',
        description: '霞鹜文楷 GB 屏幕阅读版，按简体用字规范整理并优化屏幕显示。',
        tags: ['chinese-simplified', 'handwriting', 'screen']
      },
      {
        asset: 'LXGWWenKaiMonoGBScreen.ttf',
        id: 'lxgw-wenkai-mono-gb-screen',
        name: '霞鹜文楷 GB 等宽屏幕阅读版',
        family: 'LXGW WenKai Mono GB Screen',
        aliases: ['LXGW WenKai Mono GB Screen', '霞鹜文楷 GB 等宽屏幕阅读版'],
        category: '中文等宽',
        description: '霞鹜文楷 GB 等宽屏幕阅读版，适合简体代码、表格与长文阅读。',
        tags: ['chinese-simplified', 'monospace', 'screen']
      }
    ]
  },
  {
    repo: 'lxgw/LxgwWenKai-Lite',
    license: 'OFL 1.1',
    licensePath: 'OFL.txt',
    fonts: [
      {
        asset: 'LXGWWenKaiLite-Regular.ttf',
        id: 'lxgw-wenkai-lite',
        name: '霞鹜文楷轻便版',
        family: 'LXGW WenKai Lite',
        aliases: ['LXGW WenKai Lite', '霞鹜文楷轻便版'],
        category: '中文手写',
        description: '霞鹜文楷轻便版，体积更小，适合日常阅读与轻量排版。',
        tags: ['chinese-simplified', 'chinese-traditional', 'handwriting', 'lite']
      },
      {
        asset: 'LXGWWenKaiMonoLite-Regular.ttf',
        id: 'lxgw-wenkai-mono-lite',
        name: '霞鹜文楷等宽轻便版',
        family: 'LXGW WenKai Mono Lite',
        aliases: ['LXGW WenKai Mono Lite', '霞鹜文楷等宽轻便版'],
        category: '中文等宽',
        description: '霞鹜文楷等宽轻便版，体积更小，适合代码与表格混排。',
        tags: ['chinese-simplified', 'chinese-traditional', 'monospace', 'lite']
      }
    ]
  },
  {
    repo: 'lxgw/LxgwNeoXiHei',
    license: 'IPA 1.0',
    licensePath: 'LICENSE.md',
    fonts: [
      {
        asset: 'LXGWNeoXiHei.ttf',
        id: 'lxgw-neo-xihei',
        name: '霞鹜新晰黑',
        family: 'LXGW Neo XiHei',
        aliases: ['LXGW Neo XiHei', '霞鹜新晰黑'],
        category: '中文黑体',
        description: '霞鹜新晰黑，清晰现代的开源黑体，适合正文、界面与标题。',
        tags: ['chinese-simplified', 'chinese-traditional', 'sans-serif']
      },
      {
        asset: 'LXGWNeoXiHeiPlus.ttf',
        id: 'lxgw-neo-xihei-plus',
        name: '霞鹜新晰黑 Plus',
        family: 'LXGW Neo XiHei Plus',
        aliases: ['LXGW Neo XiHei Plus', '霞鹜新晰黑 Plus'],
        category: '中文黑体',
        description: '霞鹜新晰黑 Plus，扩展字符覆盖，适合更复杂的中文排版。',
        tags: ['chinese-simplified', 'chinese-traditional', 'sans-serif', 'plus']
      }
    ]
  },
  {
    repo: 'lxgw/LxgwNeoZhiSong',
    license: 'IPA 1.0',
    licensePath: 'LICENSE.md',
    fonts: [
      {
        asset: 'LXGWNeoZhiSong.ttf',
        id: 'lxgw-neo-zhisong',
        name: '霞鹜新致宋',
        family: 'LXGW Neo ZhiSong',
        aliases: ['LXGW Neo ZhiSong', '霞鹜新致宋'],
        category: '中文宋体',
        description: '霞鹜新致宋，现代开源宋体，适合正文、书籍与标题排版。',
        tags: ['chinese-simplified', 'chinese-traditional', 'serif']
      },
      {
        asset: 'LXGWNeoZhiSongPlus.ttf',
        id: 'lxgw-neo-zhisong-plus',
        name: '霞鹜新致宋 Plus',
        family: 'LXGW Neo ZhiSong Plus',
        aliases: ['LXGW Neo ZhiSong Plus', '霞鹜新致宋 Plus'],
        category: '中文宋体',
        description: '霞鹜新致宋 Plus，扩展字符覆盖，适合更复杂的中文排版。',
        tags: ['chinese-simplified', 'chinese-traditional', 'serif', 'plus']
      }
    ]
  },
  {
    repo: 'lxgw/LxgwZhiSong',
    license: 'IPA 1.0',
    licensePath: 'LICENSE.md',
    fonts: [
      {
        asset: 'LXGWZhiSongCL.ttf',
        id: 'lxgw-zhisong-cl',
        name: '霞鹜致宋 CL',
        family: 'LXGW ZhiSong CL',
        aliases: ['LXGW ZhiSong CL', '霞鹜致宋 CL'],
        category: '中文宋体',
        description: '霞鹜致宋 CL，开源宋体，适合正文与印刷排版。',
        tags: ['chinese-simplified', 'chinese-traditional', 'serif']
      },
      {
        asset: 'LXGWZhiSongMN.ttf',
        id: 'lxgw-zhisong-mn',
        name: '霞鹜致宋 MN',
        family: 'LXGW ZhiSong MN',
        aliases: ['LXGW ZhiSong MN', '霞鹜致宋 MN'],
        category: '中文宋体',
        description: '霞鹜致宋 MN，开源宋体，适合正文与印刷排版。',
        tags: ['chinese-simplified', 'chinese-traditional', 'serif']
      }
    ]
  },
  {
    repo: 'lxgw/LxgwXiHei',
    license: 'IPA 1.0',
    licensePath: 'LICENSE.md',
    fonts: [
      {
        asset: 'LXGWXiHeiCL.ttf',
        id: 'lxgw-xihei-cl',
        name: '霞鹜晰黑 CL',
        family: 'LXGW XiHei CL',
        aliases: ['LXGW XiHei CL', '霞鹜晰黑 CL'],
        category: '中文黑体',
        description: '霞鹜晰黑 CL，开源黑体，适合界面、正文与标题。',
        tags: ['chinese-simplified', 'chinese-traditional', 'sans-serif']
      },
      {
        asset: 'LXGWXiHeiMN.ttf',
        id: 'lxgw-xihei-mn',
        name: '霞鹜晰黑 MN',
        family: 'LXGW XiHei MN',
        aliases: ['LXGW XiHei MN', '霞鹜晰黑 MN'],
        category: '中文黑体',
        description: '霞鹜晰黑 MN，开源黑体，适合界面、正文与标题。',
        tags: ['chinese-simplified', 'chinese-traditional', 'sans-serif']
      }
    ]
  }
];

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'QYFont-lxgw-catalog-builder',
      Accept: 'application/vnd.github+json'
    }
  });
  const text = await response.text();
  if (!response.ok) throw Error(`${url} 返回 HTTP ${response.status}：${text.slice(0, 160)}`);
  return JSON.parse(text);
}

(async () => {
  const fonts = [];
  for (const group of REPOS) {
    const release = await fetchJson(`https://api.github.com/repos/${group.repo}/releases/latest`);
    if (!release || !release.tag_name) throw Error(`${group.repo} 没有可用的最新发布。`);
    const assets = new Map((release.assets || []).map(asset => [asset.name, asset]));
    for (const item of group.fonts) {
      const asset = assets.get(item.asset);
      if (!asset) {
        console.warn(`跳过 ${group.repo}/${item.asset}：发布 ${release.tag_name} 中没有这个文件。`);
        continue;
      }
      const digest = String(asset.digest || '').replace(/^sha256:/i, '').toLowerCase();
      fonts.push({
        id: item.id,
        name: item.name,
        family: item.family,
        aliases: item.aliases,
        publisher: 'LXGW · GitHub',
        description: item.description,
        category: item.category,
        tags: item.tags,
        license: group.license,
        licenseUrl: `https://github.com/${group.repo}/blob/main/${group.licensePath}`,
        homepage: `https://github.com/${group.repo}`,
        file: asset.name,
        url: asset.browser_download_url,
        size: asset.size,
        ...(digest ? { sha256: digest } : {}),
        script: 'zh',
        sample: SAMPLE,
        sourceId: 'lxgw',
        source: '霞鹜开源字库',
        release: release.tag_name
      });
    }
    console.log(`${group.repo} ${release.tag_name}`);
  }
  const catalog = validateCatalog({
    source: '霞鹜开源字库',
    sourceUrl: 'https://github.com/lxgw',
    updatedAt: new Date().toISOString(),
    fonts
  }, 'lxgw');
  await fs.promises.mkdir(path.dirname(OUTPUT), { recursive: true });
  await fs.promises.writeFile(OUTPUT, JSON.stringify(catalog, null, 2) + '\n');
  console.log(`写入 ${OUTPUT}，共 ${fonts.length} 款。`);
})().catch(error => {
  console.error(error.stack || error.message);
  process.exit(1);
});
