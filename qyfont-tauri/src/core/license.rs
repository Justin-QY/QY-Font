//! 授权标签推断：移植自 Electron 版的 `license-inference.cjs`。
//!
//! 原则与原版一致：字体文件内嵌许可声明优先级最高；其次是官方声明免费商用的
//! 字库；再次是 Windows / Office / WPS 预装字体；最后才回落到“待核实”。
//! 该模块只做离线判断，不访问网络。
use regex::Regex;
use std::sync::LazyLock;

#[derive(Clone, Debug, Default)]
pub struct LicenseInfo {
    pub license: String,
    pub category: String,
    pub source: String,
    pub note: String,
    pub basis: String,
    pub evidence: String,
}

struct Rule {
    name: Regex,
    source: &'static str,
    note: &'static str,
}

macro_rules! re {
    ($pattern:expr) => {{
        static CELL: LazyLock<Regex> =
            LazyLock::new(|| Regex::new($pattern).expect("invalid license regex"));
        &*CELL
    }};
}

fn clean(value: &str, max: usize) -> String {
    let collapsed = value.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(max).collect()
}

fn free(source: String, note: String, basis: String, evidence: String) -> LicenseInfo {
    LicenseInfo {
        license: "free".into(),
        category: "免费商用".into(),
        source,
        note,
        basis,
        evidence,
    }
}

fn system(source: String, note: String, basis: String) -> LicenseInfo {
    LicenseInfo {
        license: "system".into(),
        category: "软件条件许可".into(),
        source,
        note,
        basis,
        evidence: String::new(),
    }
}

fn paid(source: String, note: String) -> LicenseInfo {
    LicenseInfo {
        license: "paid".into(),
        category: "商用需授权".into(),
        source: source.clone(),
        note: note.clone(),
        basis: format!("{source}：{note}"),
        evidence: String::new(),
    }
}

/// 官方声明免费商用的字库家族（名称或文件名匹配）。
fn free_rules() -> &'static [Rule] {
    static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
        vec![
            Rule {
                name: Regex::new(r"(?i)^阿里(巴巴|妈妈|健康)").unwrap(),
                source: "阿里巴巴字体官方免费商用授权",
                note: "阿里巴巴官方声明永久免费商用；不得修改、转售或拆分字体文件，具体限制以官方条款为准。",
            },
            Rule {
                name: Regex::new(r"(?i)Alibaba\s*Health|Alibaba\s*PuHuiTi|Alimama").unwrap(),
                source: "阿里巴巴字体官方免费商用授权",
                note: "阿里巴巴官方声明永久免费商用；不得修改、转售或拆分字体文件，具体限制以官方条款为准。",
            },
            Rule {
                name: Regex::new(r"(?i)AlibabaHealthFont").unwrap(),
                source: "阿里健康体 2.0 官方公告",
                note: "阿里健康与方正字库联合发布，面向全社会永久免费商用；APP 内嵌等特殊场景建议向官方确认。",
            },
            Rule {
                name: Regex::new(r"(?i)^钉钉进步体|DingTalk\s*JinBuTi").unwrap(),
                source: "钉钉、阿里巴巴官方免费商用授权",
                note: "官方声明免费商用；字体文件的修改与再分发限制以官方条款为准。",
            },
            Rule {
                name: Regex::new(r"(?i)^淘宝买菜体|TaoBaoMaiCai|^TBMCYXT$").unwrap(),
                source: "淘宝买菜官方免费商用授权",
                note: "淘宝官方声明永久免费商用；不得反编译、修改、转售或拆分字体文件。",
            },
            Rule {
                name: Regex::new(r"(?i)Source\s*Han|思源|Noto\s*Sans|Noto\s*Serif").unwrap(),
                source: "思源 / Noto 系列官方 SIL OFL 1.1 发布",
                note: "按 OFL 1.1 可免费商用；修改、再分发与保留名称条件须遵守原许可证。",
            },
            Rule {
                name: Regex::new(r"(?i)DejaVu").unwrap(),
                source: "DejaVu 自由许可",
                note: "DejaVu 字体采用自由的 Bitstream Vera 系许可，可免费商用；再分发须保留版权声明。",
            },
            Rule {
                name: Regex::new(r"(?i)MiSans|HarmonyOS\s*Sans|OPPO\s*Sans|vivo\s*Sans").unwrap(),
                source: "厂商官方免费商用授权",
                note: "厂商官方声明免费商用；修改与再分发限制以官方条款为准。",
            },
            Rule {
                name: Regex::new(r"(?i)站酷|得意黑|Smiley\s*Sans|霞鹜|LXGW").unwrap(),
                source: "作者/平台公开免费商用授权",
                note: "作者或平台公开声明免费商用；具体限制以原发布页为准。",
            },
            Rule {
                name: Regex::new(
                    r"(?i)Roboto|Open\s*Sans|Lato|Montserrat|Fira\s*(?:Code|Sans|Mono)|Inter|IBM\s*Plex|JetBrains\s*Mono",
                )
                .unwrap(),
                source: "开源字体许可（Apache/OFL 等）",
                note: "开源字体许可允许免费商用；修改与再分发须遵守对应许可证。",
            },
        ]
    });
    &RULES
}

/// Windows / Office / WPS 预装或随附字体（按软件许可使用）。
fn system_rules() -> &'static [Rule] {
    static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
        vec![
            Rule {
                name: Regex::new(r"(?i)^华文").unwrap(),
                source: "Windows/Office 简体中文预装字体",
                note: "随 Windows/Office 简体中文环境预装；脱离软件进行广告、出版物、网络图片等商业发布，通常需向华文（SinoType）另行购买授权。",
            },
            Rule {
                name: Regex::new(r"(?i)^方正(?:姚体|舒体)$|^FZ(?:YaoTi|ShuTi)$").unwrap(),
                source: "Windows 简体中文补充字体",
                note: "随 Windows 预装；脱离系统进行商业发布需向方正字库另行授权。",
            },
            Rule {
                name: Regex::new(
                    r"(?i)^(?:微软雅黑|Microsoft\s*YaHei|微軟正黑體|Microsoft\s*JhengHei)",
                )
                .unwrap(),
                source: "Windows 预装字体",
                note: "随 Windows 预装，版权归原字库厂商；商业发布通常需另行取得授权。",
            },
            Rule {
                name: Regex::new(
                    r"(?i)^(?:宋体|新宋体|黑体|楷体|仿宋|等线|隶书|幼圆|SimSun|NSimSun|SimHei|KaiTi|FangSong|DengXian|LiSu|YouYuan)$",
                )
                .unwrap(),
                source: "Windows 简体中文预装字体",
                note: "Windows 系统字体，可在系统内正常排版与打印；字体软件再分发受许可限制。",
            },
            Rule {
                name: Regex::new(
                    r"(?i)^(?:細明體|新細明體|MingLiU|PMingLiU|MS\s*Gothic|MS\s*PGothic|MS\s*UI\s*Gothic|Yu\s*Gothic|Meiryo|Malgun\s*Gothic)",
                )
                .unwrap(),
                source: "Windows 预装字体",
                note: "随 Windows 语言包预装；商业发布前请核实对应字体厂商授权。",
            },
            Rule {
                name: Regex::new(
                    r"(?i)^(?:Arial|Calibri|Cambria|Candara|Comic\s*Sans\s*MS|Consolas|Constantia|Corbel|Courier\s*New|Ebrima|Franklin\s*Gothic|Gabriola|Gadugi|Georgia|Impact|Ink\s*Free|Javanese\s*Text|Leelawadee|Lucida|Marlett|Microsoft|Mongolian\s*Baiti|MS\s*Reference|MV\s*Boli|Myanmar\s*Text|Nirmala|Palatino\s*Linotype|Segoe|Sitka|Sylfaen|Symbol|Tahoma|Times\s*New\s*Roman|Trebuchet|Verdana|Webdings|Wingdings|Bookshelf\s*Symbol|Dubai|Bahnschrift)",
                )
                .unwrap(),
                source: "Windows/Microsoft 预装字体",
                note: "随 Windows/Microsoft 产品提供，可在该产品许可范围内创建、显示和打印内容；再分发字体软件等其他用途受限。",
            },
            Rule {
                name: Regex::new(r"(?i)^(?:DFGothic|DFKaiSho|DFMincho|DFPOP)").unwrap(),
                source: "Office/Windows 随附 DynaFont 字体",
                note: "随已安装的 Office/系统字体包提供；商业发布范围请核实随附软件许可或向华康（DynaComware）确认。",
            },
            Rule {
                name: Regex::new(r"(?i)^HP\s*Simplified").unwrap(),
                source: "随 HP 软件提供的字体",
                note: "随本机 HP 软件安装的系统字体；商业发布前请核实随附软件许可。",
            },
        ]
    });
    &RULES
}

/// 商业字库厂商：通常需要单独购买商用授权。
fn paid_rules() -> &'static [Rule] {
    static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
        vec![
            Rule {
                name: Regex::new(r"(?i)^汉仪|^HY[A-Za-z]|Hanyi").unwrap(),
                source: "汉仪字库商业字体",
                note: "本机安装的汉仪商业字体；未找到随附授权记录，商业使用需向汉仪字库取得授权。",
            },
            Rule {
                name: Regex::new(r"(?i)^方正|^FZ[A-Za-z]|Founder").unwrap(),
                source: "方正字库商业字体",
                note: "本机安装的方正商业字体；未找到随附授权记录，商业使用需向方正字库取得授权。",
            },
            Rule {
                name: Regex::new(r"(?i)^华康|^DFP|DynaComware").unwrap(),
                source: "华康（DynaComware）商业字体",
                note: "本机安装的华康商业字体；未找到随附授权记录，商业使用需向华康取得授权。",
            },
            Rule {
                name: Regex::new(r"(?i)^仓耳|Tsanger|^文鼎|^造字工房|^字魂|^锐字|^义启|^叶根友|^郑庆科|^腾祥")
                    .unwrap(),
                source: "商业字库厂商字体",
                note: "本机安装的商业字库字体；商业使用需向对应字库厂商取得授权。",
            },
        ]
    });
    &RULES
}

fn match_rule(
    rules: &'static [Rule],
    name: &str,
    full_name: &str,
) -> Option<&'static Rule> {
    rules
        .iter()
        .find(|rule| rule.name.is_match(name) || rule.name.is_match(full_name))
}

/// 推断一款字体家族的授权标签。
pub fn infer(
    family: &str,
    aliases: &str,
    license_text: &str,
    paths: &[String],
    _registered: bool,
) -> LicenseInfo {
    let family = clean(family, 200);
    let aliases = clean(aliases, 1200);
    let name = family.as_str();
    let full_name = format!("{family} {aliases}");
    let text = license_text;
    let lower_paths: Vec<String> = paths.iter().map(|p| p.to_ascii_lowercase()).collect();
    let all_under = |needle: &str| {
        !lower_paths.is_empty() && lower_paths.iter().all(|path| path.contains(needle))
    };
    let in_windows = all_under("\\windows\\fonts\\");
    let in_wps = all_under("\\kingsoft\\office6\\");
    let evidence = clean(text, 900);

    // 1. 字体文件内嵌许可声明（最高优先级）
    if re!(r"(?i)Microsoft\s+supplied\s+font|permitted\s+by\s+the\s+license\s+terms\s+(?:for|or\s+terms\s+of\s+use,?\s*of)\s+the\s+Microsoft\s+product")
        .is_match(text)
    {
        return system(
            "字体文件内嵌 Microsoft 字体许可".into(),
            "仅可在包含该字体的 Microsoft 产品许可范围内创建、显示和打印内容；再分发字体软件等其他用途受限。".into(),
            "字体文件内嵌 Microsoft supplied font 许可声明；可用于该 Microsoft 产品许可范围内的内容创建、显示与打印，其他用途另行受限。".into(),
        );
    }
    if re!(r"(?i)property\s+of\s+Monotype\s+Typography|Monotype\s+Typography\s+and\s+its\s+use")
        .is_match(text)
    {
        return system(
            "字体文件内嵌 Monotype 许可声明".into(),
            "使用受随附软件许可约束，仅限本机出版使用；不得复制、分发或再授权字体软件。".into(),
            "字体文件内嵌 Monotype Typography 许可声明：使用受随附软件许可约束，限制在本机出版物使用，不得复制或分发字体软件。".into(),
        );
    }
    if re!(r"(?i)SIL\s+OPEN\s+FONT\s+LICENSE|SIL\s+Open\s+Font\s+License").is_match(text) {
        return free(
            "字体文件内嵌 SIL OFL 1.1 许可".into(),
            "商业作品可使用；字体文件修改、再分发须遵守 OFL 1.1。".into(),
            "字体文件内嵌 SIL Open Font License 1.1 许可声明；按 OFL 1.1 可用于商业作品，修改与再分发须遵守原许可证。".into(),
            evidence,
        );
    }
    if re!(r"(?i)Apache\s+License,?\s*Version\s+2\.0").is_match(text)
        || re!(r"(?i)GNU\s+General\s+Public\s+License").is_match(text)
        || re!(r"(?i)\bCC0\b|Creative Commons Zero|Public Domain Dedication").is_match(text)
        || re!(r"(?i)Bitstream\s+Vera").is_match(text)
        || re!(r"(?i)GUST\s+Font\s+License").is_match(text)
    {
        return free(
            "字体文件内嵌开源字体许可".into(),
            "开源许可允许免费商用；修改、再分发与署名等条件须遵守对应许可证。".into(),
            "字体文件内嵌开源字体许可声明（Apache/GPL/CC0/Bitstream Vera/GUST 之一）；允许免费商用，具体条件以许可证原文为准。".into(),
            evidence,
        );
    }
    if re!(r"(?i)free\s+for\s+commercial\s+use|永久免费商用|免费商用|免费可商用").is_match(text) {
        return free(
            "字体文件内嵌免费商用声明".into(),
            "字体文件声明可免费商用；修改与再分发限制以声明原文为准。".into(),
            "字体文件内嵌“免费商用 / Free for commercial use”声明；可免费用于商业作品，其他限制以原文为准。".into(),
            evidence,
        );
    }
    if re!(r"(?i)free\s+(?:for\s+)?personal\s+use(?:\s+only)?|personal\s+use\s+only|non[-\s]?commercial\s+use\s+only|仅限个人|个人非商业|不可商用")
        .is_match(text)
    {
        return LicenseInfo {
            license: "personal".into(),
            category: "个人 / 非商用".into(),
            source: "字体文件内嵌个人使用许可".into(),
            note: "仅限个人非商业使用；商业使用需另行取得授权。".into(),
            basis: "字体文件内嵌“仅限个人 / 非商业使用”许可声明；商业使用需另行授权。".into(),
            evidence,
        };
    }

    // 2. 官方免费商用字库
    let path_text = paths.join(" ");
    if re!(r"(?i)阿里健康体|Alibaba\s*Health|AlibabaHealthFont").is_match(&full_name)
        || re!(r"(?i)AlibabaHealthFont").is_match(&path_text)
    {
        return free(
            "阿里健康体 2.0 官方公告".into(),
            "阿里健康与方正字库联合发布，面向全社会（含商业企业）永久免费商用；APP 内嵌等特殊场景建议向官方确认。".into(),
            "阿里健康体 2.0 官方公告：面向全社会（含商业企业）永久免费商用；APP 内嵌等特殊场景建议向官方确认。".into(),
            String::new(),
        );
    }
    let free_rule = match_rule(free_rules(), name, &full_name).or_else(|| {
        if re!(r"(?i)AlibabaPuHuiTi|Alimama|DingTalkJinBuTi|TaoBaoMaiCai").is_match(&path_text) {
            free_rules().get(1)
        } else {
            None
        }
    });
    if let Some(rule) = free_rule {
        return free(
            rule.source.to_string(),
            rule.note.to_string(),
            format!("{}：{}", rule.source, rule.note),
            String::new(),
        );
    }

    // 3. Windows / Office / WPS 预装或随附字体
    if let Some(rule) = match_rule(system_rules(), name, &full_name) {
        return system(
            rule.source.to_string(),
            rule.note.to_string(),
            format!("{}：{}", rule.source, rule.note),
        );
    }
    if in_wps {
        return system(
            "WPS Office 随附字体".into(),
            "位于 WPS Office 安装目录，随 WPS 提供的字体；使用范围受 WPS 许可约束，商业发布前请核实。".into(),
            "WPS Office 随附字体：使用范围受 WPS 许可约束，商业发布前请核实。".into(),
        );
    }

    // 4. 商业字库厂商
    if let Some(rule) = match_rule(paid_rules(), name, &full_name) {
        return paid(rule.source.to_string(), rule.note.to_string());
    }

    // 5. 系统字体目录兜底：视作随软件安装的字体，而非“免费商用”
    if in_windows {
        return system(
            "本机系统字体目录".into(),
            "字体位于本机系统字体目录，文件中未找到独立的商用许可声明；按随附软件/系统许可使用，商业发布前请核实字体来源与授权。".into(),
            "字体位于本机系统字体目录，文件中未找到独立的商用许可声明；按随附软件/系统许可使用，商业发布前请核实字体来源与授权。".into(),
        );
    }

    // 6. 其他（含用户目录手动安装且厂商不明）保留待核实
    LicenseInfo {
        license: "unknown".into(),
        category: "待核实".into(),
        source: String::new(),
        note: "尚未核实商业使用许可。".into(),
        basis: "未在字体文件中找到可识别的许可声明，也没有匹配到已知免费或随软件授权的字库；请手动补充授权依据。".into(),
        evidence,
    }
}
