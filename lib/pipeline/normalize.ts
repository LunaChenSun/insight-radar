import { createHash } from "node:crypto";

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  middot: "·",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  rdquo: "”",
  rsquo: "’",
};

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] !== "#") return HTML_ENTITIES[code.toLowerCase()] ?? entity;
    const radix = code[1]?.toLowerCase() === "x" ? 16 : 10;
    const digits = radix === 16 ? code.slice(2) : code.slice(1);
    const point = Number.parseInt(digits, radix);
    try {
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
    } catch {
      return "�";
    }
  });
}

function decodeNumericResiduals(value: string): string {
  return decodeHtmlEntities(decodeHtmlEntities(value)).replace(
    /(?<!&)#(x[\da-f]{2,6}|\d{3,6});/gi,
    (entity, rawCode: string) => {
      const radix = rawCode[0]?.toLowerCase() === "x" ? 16 : 10;
      const digits = radix === 16 ? rawCode.slice(1) : rawCode;
      const point = Number.parseInt(digits, radix);
      try {
        return Number.isFinite(point) && point >= 160 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
      } catch {
        return entity;
      }
    },
  );
}

/** 将 HTML 片段或纯文本转换为可比较的 Unicode 规范文本。 */
export function normalizeText(input: string): string {
  return decodeNumericResiduals(
    input
      .normalize("NFKC")
      .replace(/\r\n?/g, "\n")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, " ")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[‐‑‒–—―]/g, "-")
    .replace(/\.{3,}/g, "…")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n+ */g, "\n")
    .trim();
}

const TRACKING_PARAMETER_NAMES = new Set([
  "_ga",
  "_gl",
  "dclid",
  "fbclid",
  "gclid",
  "igshid",
  "mc_cid",
  "mc_eid",
  "msclkid",
  "ref_src",
  "spm",
  "wbraid",
  "gbraid",
  "yclid",
]);

/** 去除常见追踪参数与片段；语义参数及其重复值会被保留并稳定排序。 */
export function canonicalizeUrl(rawUrl: string, baseUrl?: string): string {
  const url = new URL(rawUrl.trim(), baseUrl);
  url.hash = "";
  const semanticParameters = [...url.searchParams.entries()].filter(([key]) => {
    const normalizedKey = key.toLowerCase();
    return !normalizedKey.startsWith("utm_") && !TRACKING_PARAMETER_NAMES.has(normalizedKey);
  });
  semanticParameters.sort(([keyA, valueA], [keyB, valueB]) =>
    keyA === keyB ? valueA.localeCompare(valueB) : keyA.localeCompare(keyB),
  );
  url.search = "";
  for (const [key, value] of semanticParameters) url.searchParams.append(key, value);
  return url.toString();
}

export function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/** 使用数组编码分隔标题与正文，避免简单拼接造成哈希边界歧义。 */
export function contentHash(title: string, content = ""): string {
  return sha256(JSON.stringify([normalizeText(title), normalizeText(content)]));
}

export interface RegionDefinition {
  code: string;
  name: string;
  level: "province" | "city";
  aliases: readonly string[];
}

export interface RegionMatch {
  code: string;
  name: string;
  level: "province" | "city" | "unknown";
  matched: string;
  index: number;
}

/** 省级行政区及常见地级市的轻量词典；城市优先于所属省份匹配。 */
export const CHINA_REGIONS: readonly RegionDefinition[] = [
  { code: "110000", name: "北京市", level: "province", aliases: ["北京"] },
  { code: "120000", name: "天津市", level: "province", aliases: ["天津"] },
  { code: "130000", name: "河北省", level: "province", aliases: ["河北"] },
  { code: "140000", name: "山西省", level: "province", aliases: ["山西"] },
  { code: "150000", name: "内蒙古自治区", level: "province", aliases: ["内蒙古"] },
  { code: "210000", name: "辽宁省", level: "province", aliases: ["辽宁"] },
  { code: "220000", name: "吉林省", level: "province", aliases: ["吉林"] },
  { code: "230000", name: "黑龙江省", level: "province", aliases: ["黑龙江"] },
  { code: "310000", name: "上海市", level: "province", aliases: ["上海"] },
  { code: "320000", name: "江苏省", level: "province", aliases: ["江苏"] },
  { code: "330000", name: "浙江省", level: "province", aliases: ["浙江"] },
  { code: "340000", name: "安徽省", level: "province", aliases: ["安徽"] },
  { code: "350000", name: "福建省", level: "province", aliases: ["福建"] },
  { code: "360000", name: "江西省", level: "province", aliases: ["江西"] },
  { code: "370000", name: "山东省", level: "province", aliases: ["山东"] },
  { code: "410000", name: "河南省", level: "province", aliases: ["河南"] },
  { code: "420000", name: "湖北省", level: "province", aliases: ["湖北"] },
  { code: "430000", name: "湖南省", level: "province", aliases: ["湖南"] },
  { code: "440000", name: "广东省", level: "province", aliases: ["广东"] },
  { code: "450000", name: "广西壮族自治区", level: "province", aliases: ["广西"] },
  { code: "460000", name: "海南省", level: "province", aliases: ["海南"] },
  { code: "500000", name: "重庆市", level: "province", aliases: ["重庆"] },
  { code: "510000", name: "四川省", level: "province", aliases: ["四川"] },
  { code: "520000", name: "贵州省", level: "province", aliases: ["贵州"] },
  { code: "530000", name: "云南省", level: "province", aliases: ["云南"] },
  { code: "540000", name: "西藏自治区", level: "province", aliases: ["西藏"] },
  { code: "610000", name: "陕西省", level: "province", aliases: ["陕西"] },
  { code: "620000", name: "甘肃省", level: "province", aliases: ["甘肃"] },
  { code: "630000", name: "青海省", level: "province", aliases: ["青海"] },
  { code: "640000", name: "宁夏回族自治区", level: "province", aliases: ["宁夏"] },
  { code: "650000", name: "新疆维吾尔自治区", level: "province", aliases: ["新疆"] },
  { code: "710000", name: "台湾省", level: "province", aliases: ["台湾"] },
  { code: "810000", name: "香港特别行政区", level: "province", aliases: ["香港"] },
  { code: "820000", name: "澳门特别行政区", level: "province", aliases: ["澳门"] },
  { code: "130100", name: "石家庄市", level: "city", aliases: ["石家庄", "唐山", "保定", "廊坊", "秦皇岛", "邯郸"] },
  { code: "140100", name: "太原市", level: "city", aliases: ["太原", "大同"] },
  { code: "150100", name: "呼和浩特市", level: "city", aliases: ["呼和浩特", "包头", "鄂尔多斯"] },
  { code: "210100", name: "沈阳市", level: "city", aliases: ["沈阳", "鞍山", "抚顺"] },
  { code: "210200", name: "大连市", level: "city", aliases: ["大连"] },
  { code: "220100", name: "长春市", level: "city", aliases: ["长春"] },
  { code: "230100", name: "哈尔滨市", level: "city", aliases: ["哈尔滨", "齐齐哈尔", "大庆", "佳木斯"] },
  { code: "320100", name: "南京市", level: "city", aliases: ["南京", "徐州", "常州", "南通", "扬州", "镇江", "泰州", "盐城", "淮安", "连云港"] },
  { code: "320200", name: "无锡市", level: "city", aliases: ["无锡"] },
  { code: "320500", name: "苏州市", level: "city", aliases: ["苏州"] },
  { code: "330100", name: "杭州市", level: "city", aliases: ["杭州", "嘉兴", "湖州", "绍兴", "金华", "台州"] },
  { code: "330200", name: "宁波市", level: "city", aliases: ["宁波"] },
  { code: "330300", name: "温州市", level: "city", aliases: ["温州"] },
  { code: "340100", name: "合肥市", level: "city", aliases: ["合肥", "芜湖", "蚌埠", "安庆"] },
  { code: "350100", name: "福州市", level: "city", aliases: ["福州", "泉州", "漳州", "莆田", "宁德", "龙岩", "三明"] },
  { code: "350200", name: "厦门市", level: "city", aliases: ["厦门"] },
  { code: "360100", name: "南昌市", level: "city", aliases: ["南昌", "九江", "赣州", "上饶", "景德镇"] },
  { code: "370100", name: "济南市", level: "city", aliases: ["济南", "烟台", "潍坊", "临沂", "淄博", "济宁", "威海"] },
  { code: "370200", name: "青岛市", level: "city", aliases: ["青岛"] },
  { code: "410100", name: "郑州市", level: "city", aliases: ["郑州", "洛阳", "开封", "新乡", "南阳"] },
  { code: "420100", name: "武汉市", level: "city", aliases: ["武汉", "宜昌", "襄阳", "荆州"] },
  { code: "430100", name: "长沙市", level: "city", aliases: ["长沙", "株洲", "湘潭", "衡阳", "岳阳", "常德"] },
  { code: "440100", name: "广州市", level: "city", aliases: ["广州", "珠海", "汕头", "惠州", "中山", "江门", "湛江", "茂名", "肇庆"] },
  { code: "440300", name: "深圳市", level: "city", aliases: ["深圳"] },
  { code: "440600", name: "佛山市", level: "city", aliases: ["佛山"] },
  { code: "441900", name: "东莞市", level: "city", aliases: ["东莞"] },
  { code: "450100", name: "南宁市", level: "city", aliases: ["南宁", "桂林", "柳州", "北海"] },
  { code: "460100", name: "海口市", level: "city", aliases: ["海口", "三亚", "儋州"] },
  { code: "510100", name: "成都市", level: "city", aliases: ["成都", "绵阳", "宜宾", "泸州", "南充"] },
  { code: "520100", name: "贵阳市", level: "city", aliases: ["贵阳", "遵义"] },
  { code: "530100", name: "昆明市", level: "city", aliases: ["昆明", "大理", "丽江", "曲靖"] },
  { code: "610100", name: "西安市", level: "city", aliases: ["西安", "宝鸡", "咸阳", "榆林", "延安"] },
  { code: "620100", name: "兰州市", level: "city", aliases: ["兰州", "天水", "酒泉", "敦煌"] },
  { code: "630100", name: "西宁市", level: "city", aliases: ["西宁"] },
  { code: "640100", name: "银川市", level: "city", aliases: ["银川", "中宁"] },
  { code: "650100", name: "乌鲁木齐市", level: "city", aliases: ["乌鲁木齐", "喀什", "伊犁", "克拉玛依"] },
];

const OVERSEAS_KEYWORDS: readonly string[] = [
  "美国", "华盛顿", "纽约", "日本", "东京", "俄罗斯", "莫斯科", "英国", "伦敦", "法国", "巴黎",
  "德国", "柏林", "韩国", "首尔", "朝鲜", "印尼", "印度尼西亚", "雅加达", "澳大利亚", "悉尼",
  "加拿大", "新加坡", "马来西亚", "泰国", "越南", "菲律宾", "老挝", "缅甸", "柬埔寨", "印度",
  "巴基斯坦", "伊朗", "以色列", "巴勒斯坦", "加沙", "乌克兰", "格鲁吉亚", "巴西", "阿根廷",
  "南非", "埃及", "沙特", "阿联酋", "联合国", "欧盟", "东盟", "亚太", "中东",
];

export function matchRegion(text: string): RegionMatch {
  const normalized = normalizeText(text);
  let best: RegionMatch = { code: "unknown", name: "unknown", level: "unknown", matched: "", index: -1 };
  for (const region of CHINA_REGIONS) {
    for (const alias of [region.name, ...region.aliases]) {
      const index = normalized.indexOf(alias);
      if (index < 0) continue;
      const moreSpecific = region.level === "city" && best.level !== "city";
      const lessSpecific = region.level === "province" && best.level === "city";
      const longer = alias.length > best.matched.length;
      const earlierAtSameLength = alias.length === best.matched.length && (best.index < 0 || index < best.index);
      if (moreSpecific || (!lessSpecific && (longer || earlierAtSameLength))) {
        best = { code: region.code, name: region.name, level: region.level, matched: alias, index };
      }
    }
  }
  if (best.code === "unknown") {
    for (const keyword of OVERSEAS_KEYWORDS) {
      const index = normalized.indexOf(keyword);
      if (index >= 0 && (best.index < 0 || index < best.index)) {
        best = { code: "900000", name: "国际/海外", level: "province", matched: keyword, index };
      }
    }
  }
  return best;
}

/** 返回行政区划代码；无法识别时返回 unknown。 */
export function detectRegion(text: string): string {
  return matchRegion(text).code;
}
