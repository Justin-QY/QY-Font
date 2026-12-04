'use strict';
/*
 * 授权标签推断（本地、离线、可复核）
 *
 * 目标：扫描/复核时尽量给出有依据的授权分类，而不是把所有已安装字体都留在“待核实”。
 * 原则：
 *  1. 字体文件内嵌的许可声明优先级最高（Microsoft / Monotype / OFL / 开源许可 / 仅个人使用）。
 *  2. 官方公开声明免费商用的字库（阿里系等）标记“免费商用”。
 *  3. Windows / Office / WPS 预装字体标记“软件条件许可”，并注明商业发布通常需另行授权。
 *  4. 商业字库厂商字体（方正、汉仪、华康等）标记“商用需授权”。
 *  5. 其余无法判断的保留“待核实”。
 *
 * 返回的 category 与 library.cjs 的 licenseFor() 兼容。
 */

const WIN_FONTS = /[/\\]windows[/\\]fonts[/\\]/i;
const USER_FONTS = /[/\\]appdata[/\\]local[/\\]microsoft[/\\]windows[/\\]fonts[/\\]/i;
const WPS_FONTS = /[/\\]kingsoft[/\\]office6[/\\]/i;

const OFL = /SIL\s+OPEN\s+FONT\s+LICENSE|SIL\s+Open\s+Font\s+License/i;
const APACHE = /Apache\s+License,?\s*Version\s+2\.0/i;
const GPL = /GNU\s+General\s+Public\s+License/i;
const CC0 = /\bCC0\b|Creative Commons Zero|Public Domain Dedication/i;
const BITSTREAM_VERA = /Bitstream\s+Vera/i;
const GUST = /GUST\s+Font\s+License/i;
const MICROSOFT = /Microsoft\s+supplied\s+font|permitted\s+by\s+the\s+license\s+terms\s+(?:for|or\s+terms\s+of\s+use,?\s*of)\s+the\s+Microsoft\s+product/i;
const MONOTYPE = /property\s+of\s+Monotype\s+Typography|Monotype\s+Typography\s+and\s+its\s+use/i;
const PERSONAL = /free\s+(?:for\s+)?personal\s+use(?:\s+only)?|personal\s+use\s+only|non[-\s]?commercial\s+use\s+only|仅限个人|个人非商业|不可商用/i;
const FREE_COMMERCIAL = /free\s+for\s+commercial\s+use|永久免费商用|免费商用|免费可商用/i;

/* 官方声明免费商用的字库家族（名称或文件名匹配） */
const FREE_FAMILIES = [
  { name: /^阿里(巴巴|妈妈|健康)/i, source: '阿里巴巴字体官方免费商用授权', note: '阿里巴巴官方声明永久免费商用；不得修改、转售或拆分字体文件，具体限制以官方条款为准。' },
  { name: /Alibaba\s*Health|Alibaba\s*PuHuiTi|Alimama/i, source: '阿里巴巴字体官方免费商用授权', note: '阿里巴巴官方声明永久免费商用；不得修改、转售或拆分字体文件，具体限制以官方条款为准。' },
  { name: /AlibabaHealthFont/i, source: '阿里健康体 2.0 官方公告', note: '阿里健康与方正字库联合发布，面向全社会永久免费商用；APP 内嵌等特殊场景建议向官方确认。' },
  { name: /^钉钉进步体|DingTalk\s*JinBuTi/i, source: '钉钉、阿里巴巴官方免费商用授权', note: '官方声明免费商用；字体文件的修改与再分发限制以官方条款为准。' },
  { name: /^淘宝买菜体|TaoBaoMaiCai|^TBMCYXT$/i, source: '淘宝买菜官方免费商用授权', note: '淘宝官方声明永久免费商用；不得反编译、修改、转售或拆分字体文件。' },
  { name: /Source\s*Han|思源|Noto\s*Sans|Noto\s*Serif/i, source: '思源 / Noto 系列官方 SIL OFL 1.1 发布', note: '按 OFL 1.1 可免费商用；修改、再分发与保留名称条件须遵守原许可证。' },
  { name: /DejaVu/i, source: 'DejaVu 自由许可', note: 'DejaVu 字体采用自由的 Bitstream Vera 系许可，可免费商用；再分发须保留版权声明。' },
  { name: /MiSans|HarmonyOS\s*Sans|OPPO\s*Sans|vivo\s*Sans/i, source: '厂商官方免费商用授权', note: '厂商官方声明免费商用；修改与再分发限制以官方条款为准。' },
  { name: /站酷|得意黑|Smiley\s*Sans|霞鹜|LXGW/i, source: '作者/平台公开免费商用授权', note: '作者或平台公开声明免费商用；具体限制以原发布页为准。' },
  { name: /Roboto|Open\s*Sans|Lato|Montserrat|Fira\s*(?:Code|Sans|Mono)|Inter|IBM\s*Plex|JetBrains\s*Mono/i, source: '开源字体许可（Apache/OFL 等）', note: '开源字体许可允许免费商用；修改与再分发须遵守对应许可证。' }
];

/* Windows / Office / WPS 预装或随附字体（按软件许可使用） */
const SYSTEM_FAMILIES = [
  { name: /^华文/i, source: 'Windows/Office 简体中文预装字体', note: '随 Windows/Office 简体中文环境预装；脱离软件进行广告、出版物、网络图片等商业发布，通常需向华文（SinoType）另行购买授权。' },
  { name: /^方正(?:姚体|舒体)$|^FZ(?:YaoTi|ShuTi)$/i, source: 'Windows 简体中文补充字体', note: '随 Windows 预装；脱离系统进行商业发布需向方正字库另行授权。' },
  { name: /^(?:微软雅黑|Microsoft\s*YaHei|微軟正黑體|Microsoft\s*JhengHei)/i, source: 'Windows 预装字体', note: '随 Windows 预装，版权归原字库厂商；商业发布通常需另行取得授权。' },
  { name: /^(?:宋体|新宋体|黑体|楷体|仿宋|等线|隶书|幼圆|SimSun|NSimSun|SimHei|KaiTi|FangSong|DengXian|LiSu|YouYuan)$/i, source: 'Windows 简体中文预装字体', note: 'Windows 系统字体，可在系统内正常排版与打印；字体软件再分发受许可限制。' },
  { name: /^(?:細明體|新細明體|MingLiU|PMingLiU|MS\s*Gothic|MS\s*PGothic|MS\s*UI\s*Gothic|Yu\s*Gothic|Meiryo|Malgun\s*Gothic)/i, source: 'Windows 预装字体', note: '随 Windows 语言包预装；商业发布前请核实对应字体厂商授权。' },
  { name: /^(?:Arial|Calibri|Cambria|Candara|Comic\s*Sans\s*MS|Consolas|Constantia|Corbel|Courier\s*New|Ebrima|Franklin\s*Gothic|Gabriola|Gadugi|Georgia|Impact|Ink\s*Free|Javanese\s*Text|Leelawadee|Lucida|Marlett|Microsoft|Mongolian\s*Baiti|MS\s*Reference|MV\s*Boli|Myanmar\s*Text|Nirmala|Palatino\s*Linotype|Segoe|Sitka|Sylfaen|Symbol|Tahoma|Times\s*New\s*Roman|Trebuchet|Verdana|Webdings|Wingdings|Bookshelf\s*Symbol|Dubai|Bahnschrift)/i, source: 'Windows/Microsoft 预装字体', note: '随 Windows/Microsoft 产品提供，可在该产品许可范围内创建、显示和打印内容；再分发字体软件等其他用途受限。' },
  { name: /^(?:DFGothic|DFKaiSho|DFMincho|DFPOP)/i, source: 'Office/Windows 随附 DynaFont 字体', note: '随已安装的 Office/系统字体包提供；商业发布范围请核实随附软件许可或向华康（DynaComware）确认。' },
  { name: /^HP\s*Simplified/i, source: '随 HP 软件提供的字体', note: '随本机 HP 软件安装的系统字体；商业发布前请核实随附软件许可。' }
];

/* 商业字库厂商：通常需要单独购买商用授权 */
const PAID_FAMILIES = [
  { name: /^汉仪|^HY[A-Za-z]|Hanyi/i, source: '汉仪字库商业字体', note: '本机安装的汉仪商业字体；未找到随附授权记录，商业使用需向汉仪字库取得授权。' },
  { name: /^方正|^FZ[A-Za-z]|Founder/i, source: '方正字库商业字体', note: '本机安装的方正商业字体；未找到随附授权记录，商业使用需向方正字库取得授权。' },
  { name: /^华康|^DFP|DynaComware/i, source: '华康（DynaComware）商业字体', note: '本机安装的华康商业字体；未找到随附授权记录，商业使用需向华康取得授权。' },
  { name: /^仓耳|Tsanger|^文鼎|^造字工房|^字魂|^锐字|^义启|^叶根友|^郑庆科|^腾祥/i, source: '商业字库厂商字体', note: '本机安装的商业字库字体；商业使用需向对应字库厂商取得授权。' }
];

function clean(value, max = 900) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function hasPath(paths, pattern) {
  return Array.isArray(paths) && paths.some(item => pattern.test(String(item || '')));
}

function matchFamily(rules, name, fullName) {
  for (const rule of rules) {
    if (rule.name.test(name) || rule.name.test(fullName)) return rule;
  }
  return null;
}

function freeOfficial(source, note, family) {
  return {
    license: 'free',
    category: '免费商用（官方免费授权）',
    source,
    note,
    basis: `${source}：${note}`,
    evidence: ''
  };
}

function system(source, note) {
  return {
    license: 'system',
    category: '软件条件许可',
    source,
    note,
    basis: `${source}：${note}`,
    evidence: ''
  };
}

function paid(source, note) {
  return {
    license: 'paid',
    category: '商用需授权',
    source,
    note,
    basis: `${source}：${note}`,
    evidence: ''
  };
}

/**
 * 推断一款字体家族的授权标签。
 * @param {{family?:string, aliases?:string, licenseText?:string, paths?:string[], registered?:boolean}} input
 * @returns {{license:string, category:string, source:string, note:string, basis:string, evidence:string}}
 */
function inferLicense(input = {}) {
  const family = clean(input.family, 200);
  const aliases = clean(input.aliases, 1200);
  const name = family;
  const fullName = `${family} ${aliases}`.trim();
  const text = String(input.licenseText || '');
  const paths = Array.isArray(input.paths) ? input.paths : [];
  const inWindows = paths.length > 0 && paths.every(p => WIN_FONTS.test(p));
  const inUserFonts = paths.length > 0 && paths.every(p => USER_FONTS.test(p));
  const inWps = paths.length > 0 && paths.every(p => WPS_FONTS.test(p));

  /* 1. 字体文件内嵌许可声明（最高优先级） */
  if (MICROSOFT.test(text)) {
    return {
      license: 'system',
      category: '软件条件许可',
      source: '字体文件内嵌 Microsoft 字体许可',
      note: '仅可在包含该字体的 Microsoft 产品许可范围内创建、显示和打印内容；再分发字体软件等其他用途受限。',
      basis: '字体文件内嵌 Microsoft supplied font 许可声明；可用于该 Microsoft 产品许可范围内的内容创建、显示与打印，其他用途另行受限。',
      evidence: clean(text, 900)
    };
  }
  if (MONOTYPE.test(text)) {
    return {
      license: 'system',
      category: '软件条件许可',
      source: '字体文件内嵌 Monotype 许可声明',
      note: '使用受随附软件许可约束，仅限本机出版使用；不得复制、分发或再授权字体软件。',
      basis: '字体文件内嵌 Monotype Typography 许可声明：使用受随附软件许可约束，限制在本机出版物使用，不得复制或分发字体软件。',
      evidence: clean(text, 900)
    };
  }
  if (OFL.test(text)) {
    return {
      license: 'free',
      category: '免费商用（SIL OFL 1.1）',
      source: '字体文件内嵌 SIL OFL 1.1 许可',
      note: '商业作品可使用；字体文件修改、再分发须遵守 OFL 1.1。',
      basis: '字体文件内嵌 SIL Open Font License 1.1 许可声明；按 OFL 1.1 可用于商业作品，修改与再分发须遵守原许可证。',
      evidence: clean(text, 900)
    };
  }
  if (APACHE.test(text) || GPL.test(text) || CC0.test(text) || BITSTREAM_VERA.test(text) || GUST.test(text)) {
    return {
      license: 'free',
      category: '免费商用（开源许可）',
      source: '字体文件内嵌开源字体许可',
      note: '开源许可允许免费商用；修改、再分发与署名等条件须遵守对应许可证。',
      basis: '字体文件内嵌开源字体许可声明（Apache/GPL/CC0/Bitstream Vera/GUST 之一）；允许免费商用，具体条件以许可证原文为准。',
      evidence: clean(text, 900)
    };
  }
  if (FREE_COMMERCIAL.test(text)) {
    return {
      license: 'free',
      category: '免费商用（官方免费授权）',
      source: '字体文件内嵌免费商用声明',
      note: '字体文件声明可免费商用；修改与再分发限制以声明原文为准。',
      basis: '字体文件内嵌“免费商用 / Free for commercial use”声明；可免费用于商业作品，其他限制以原文为准。',
      evidence: clean(text, 900)
    };
  }
  if (PERSONAL.test(text)) {
    return {
      license: 'personal',
      category: '个人 / 非商用',
      source: '字体文件内嵌个人使用许可',
      note: '仅限个人非商业使用；商业使用需另行取得授权。',
      basis: '字体文件内嵌“仅限个人 / 非商业使用”许可声明；商业使用需另行授权。',
      evidence: clean(text, 900)
    };
  }

  /* 2. 官方免费商用字库 */
  const pathText = paths.join(' ');
  if (/阿里健康体|Alibaba\s*Health|AlibabaHealthFont/i.test(fullName) || /AlibabaHealthFont/i.test(pathText)) {
    return freeOfficial(
      '阿里健康体 2.0 官方公告',
      '阿里健康与方正字库联合发布，面向全社会（含商业企业）永久免费商用；APP 内嵌等特殊场景建议向官方确认。',
      family
    );
  }
  const free = matchFamily(FREE_FAMILIES, name, fullName) ||
    (/AlibabaPuHuiTi|Alimama|DingTalkJinBuTi|TaoBaoMaiCai/i.test(pathText) ? FREE_FAMILIES[1] : null);
  if (free) return freeOfficial(free.source, free.note, family);

  /* 3. Windows / Office / WPS 预装或随附字体 */
  const systemFamily = matchFamily(SYSTEM_FAMILIES, name, fullName);
  if (systemFamily) return system(systemFamily.source, systemFamily.note);
  if (inWps) {
    return system('WPS Office 随附字体', '位于 WPS Office 安装目录，随 WPS 提供的字体；使用范围受 WPS 许可约束，商业发布前请核实。');
  }

  /* 4. 商业字库厂商 */
  const paidFamily = matchFamily(PAID_FAMILIES, name, fullName);
  if (paidFamily) return paid(paidFamily.source, paidFamily.note);

  /* 5. 系统字体目录兜底：视作随软件安装的字体，而非“免费商用” */
  if (inWindows) {
    return system(
      '本机系统字体目录',
      '字体位于本机系统字体目录，文件中未找到独立的商用许可声明；按随附软件/系统许可使用，商业发布前请核实字体来源与授权。'
    );
  }

  /* 6. 其他（含用户目录手动安装且厂商不明）保留待核实 */
  return {
    license: 'unknown',
    category: '待核实',
    source: '',
    note: '尚未核实商业使用许可。',
    basis: '未在字体文件中找到可识别的许可声明，也没有匹配到已知免费或随软件授权的字库；请手动补充授权依据。',
    evidence: clean(text, 900)
  };
}

module.exports = { inferLicense, WIN_FONTS, USER_FONTS, WPS_FONTS };
