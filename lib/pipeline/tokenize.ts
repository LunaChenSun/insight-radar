import fs from "node:fs";
import path from "node:path";

const BUILT_IN_STOPWORDS: ReadonlySet<string> = new Set([
  "的", "了", "和", "是", "在", "有", "与", "及", "或", "对", "为", "将", "也", "都", "而", "被",
  "从", "到", "一个", "我们", "他们", "你们", "记者", "表示", "消息", "报道", "相关", "目前", "近日",
  "今天", "昨天", "进行", "发布", "公布", "称", "说", "中", "后", "前", "上", "下", "其", "此", "这", "那",
  "中新", "中新网", "中新社", "新华社", "人民网", "日电", "当地", "时间", "当地时间", "北京时间", "编辑", "完",
  "本次", "举行", "当日", "图为", "摄", "此外", "其中", "同时", "以来", "方面", "有关", "进一步",
]);

function loadDefaultStopwords(): ReadonlySet<string> {
  const words = new Set(BUILT_IN_STOPWORDS);
  try {
    const file = path.resolve(process.cwd(), "config/stopwords.zh.txt");
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const word = line.replace(/#.*$/, "").trim();
      if (word) words.add(word);
    }
  } catch {
    // 配置文件缺失时使用内置集合，调用方仍可显式注入自定义集合。
  }
  return words;
}

export const DEFAULT_STOPWORDS: ReadonlySet<string> = loadDefaultStopwords();

const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });

export interface TokenizeOptions {
  stopwords?: ReadonlySet<string>;
  keepSingleCharacters?: boolean;
}

/** 使用 Intl.Segmenter 分词，并统一英文大小写、去除标点和停用词。 */
export function tokenize(text: string, options: TokenizeOptions = {}): string[] {
  const stopwords = options.stopwords ?? DEFAULT_STOPWORDS;
  const keepSingle = options.keepSingleCharacters ?? true;
  const tokens: string[] = [];
  for (const part of segmenter.segment(text.normalize("NFKC"))) {
    if (!part.isWordLike) continue;
    const token = part.segment.trim().toLocaleLowerCase("zh-CN");
    if (!token || stopwords.has(token)) continue;
    if (!keepSingle && Array.from(token).length === 1) continue;
    tokens.push(token);
  }
  return tokens;
}

/** 对去除空白和标点后的文本生成字符 n-gram。 */
export function characterNgrams(text: string, n = 3): string[] {
  if (!Number.isInteger(n) || n < 1) throw new RangeError("n 必须是正整数");
  const compact = Array.from(
    text.normalize("NFKC").toLocaleLowerCase("zh-CN").replace(/[^\p{L}\p{N}]/gu, ""),
  );
  if (compact.length < n) return [];
  const grams: string[] = [];
  for (let index = 0; index <= compact.length - n; index += 1) {
    grams.push(compact.slice(index, index + n).join(""));
  }
  return grams;
}

function isKeywordToken(token: string, stopwords: ReadonlySet<string>): boolean {
  return !stopwords.has(token)
    && Array.from(token).length > 1
    && /[\p{L}\p{N}]/u.test(token)
    && !/^\d+(?:\.\d+)?$/u.test(token);
}

/** 基于词频和词长的确定性关键词提取；同分时按字典序排列。 */
export function extractKeywords(
  text: string,
  limit = 10,
  stopwords: ReadonlySet<string> = DEFAULT_STOPWORDS,
): string[] {
  const frequencies = new Map<string, number>();
  for (const token of tokenize(text, { stopwords, keepSingleCharacters: false })) {
    if (!isKeywordToken(token, stopwords)) continue;
    frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  }
  return [...frequencies.entries()]
    .sort(([tokenA, countA], [tokenB, countB]) => {
      const scoreA = countA * (1 + Math.min(Array.from(tokenA).length, 8) / 8);
      const scoreB = countB * (1 + Math.min(Array.from(tokenB).length, 8) / 8);
      return scoreB - scoreA || tokenA.localeCompare(tokenB, "zh-CN");
    })
    .slice(0, Math.max(0, limit))
    .map(([token]) => token);
}

export interface TextFeatures {
  titleTokens: string[];
  contentTokens: string[];
  titleNgrams: string[];
  contentNgrams: string[];
  contentTermFrequency: Record<string, number>;
  keywords: string[];
}

export interface TextFeatureOptions extends TokenizeOptions {
  keywordLimit?: number;
  ngramSize?: number;
}

/** 构建标题/正文特征；标题词在关键词排序中的权重为正文词的三倍。 */
export function buildTextFeatures(title: string, content = "", options: TextFeatureOptions = {}): TextFeatures {
  const stopwords = options.stopwords ?? DEFAULT_STOPWORDS;
  const ngramSize = options.ngramSize ?? 3;
  const titleTokens = tokenize(title, { stopwords, keepSingleCharacters: options.keepSingleCharacters });
  const contentTokens = tokenize(content, { stopwords, keepSingleCharacters: options.keepSingleCharacters });
  const weightedTerms = new Map<string, number>();
  const contentTermFrequency: Record<string, number> = {};

  for (const token of titleTokens) {
    if (isKeywordToken(token, stopwords)) weightedTerms.set(token, (weightedTerms.get(token) ?? 0) + 3);
  }
  for (const token of contentTokens) {
    contentTermFrequency[token] = (contentTermFrequency[token] ?? 0) + 1;
    if (isKeywordToken(token, stopwords)) weightedTerms.set(token, (weightedTerms.get(token) ?? 0) + 1);
  }

  const keywords = [...weightedTerms.entries()]
    .sort(([tokenA, scoreA], [tokenB, scoreB]) => scoreB - scoreA || tokenA.localeCompare(tokenB, "zh-CN"))
    .slice(0, Math.max(0, options.keywordLimit ?? 10))
    .map(([token]) => token);

  return {
    titleTokens,
    contentTokens,
    titleNgrams: characterNgrams(title, ngramSize),
    contentNgrams: characterNgrams(content, ngramSize),
    contentTermFrequency,
    keywords,
  };
}
