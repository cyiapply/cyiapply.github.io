(function (root) {
function wrapPhonetic(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/") && trimmed.endsWith("/") && trimmed.length > 2) return trimmed;
  return `/${trimmed.replace(/^\/+|\/+$/g, "")}/`;
}

function parseVocabLine(line) {
  const trimmed = line.replace(/^\uFEFF/, "").trim();
  if (!trimmed || trimmed.startsWith("#")) return null;

  const phonetics = [];
  const rest = trimmed
    .replace(/\/[^/\n]+?\//g, (match) => {
      phonetics.push(match.trim());
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();

  if (!rest) return { error: trimmed };

  const cjkAt = rest.search(/[\u3400-\u9FFF\uF900-\uFAFF]/);
  let word = "";
  let meaning = "";
  if (cjkAt === 0) return { error: trimmed };
  if (cjkAt === -1) {
    word = rest;
  } else {
    word = rest.slice(0, cjkAt).trim();
    meaning = rest.slice(cjkAt).trim();
  }

  word = word.replace(/[\s.。,，;；:：!！?？|｜]+$/g, "").trim();
  meaning = meaning.replace(/^[\s.。,，;；:：!！?？|｜]+/g, "").trim();
  if (!word || !/[A-Za-z]/.test(word)) return { error: trimmed };

  const phoneticUk = phonetics[0] || "";
  return {
    word,
    phoneticUk,
    phoneticUs: phonetics[1] || phoneticUk,
    meaning
  };
}

function parseVocabText(text) {
  const records = [];
  const skipped = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const parsed = parseVocabLine(line);
    if (!parsed) return;
    if (parsed.error) {
      skipped.push(index + 1);
      return;
    }
    records.push({
      word: parsed.word,
      phoneticUk: parsed.phoneticUk,
      phoneticUs: parsed.phoneticUs,
      meaning: parsed.meaning,
      example: "",
      exampleZh: ""
    });
  });
  return { records, skipped };
}

function recordFromFields(source) {
  if (typeof source === "string") {
    const word = source.trim();
    if (!word || !/[A-Za-z]/.test(word)) return null;
    return {
      word,
      phoneticUk: "",
      phoneticUs: "",
      meaning: "",
      example: "",
      exampleZh: ""
    };
  }
  if (!source || typeof source !== "object") return null;
  const word = String(source.word || source.單字 || "").trim();
  if (!word || !/[A-Za-z]/.test(word)) return null;
  const phoneticUk = wrapPhonetic(source.phoneticUk || source.phonetic || source.ipa || source.音標 || source.英式音標 || "");
  const phoneticUs = wrapPhonetic(source.phoneticUs || source.美式音標 || source.phoneticUk || source.phonetic || source.ipa || source.音標 || "");
  return {
    word,
    phoneticUk,
    phoneticUs: phoneticUs || phoneticUk,
    meaning: String(source.meaning || source.中文 || source.中文說明 || source.翻譯 || source.translation || "").trim(),
    example: String(source.example || source.例句 || "").trim(),
    exampleZh: String(source.exampleZh || source.例句翻譯 || "").trim()
  };
}

function parseVocabJson(text) {
  let data;
  try {
    data = JSON.parse(String(text || "").replace(/^\uFEFF/, ""));
  } catch (error) {
    return { error: "這個 json 無法讀取。", records: [], skipped: [] };
  }
  let list = data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    if (data.word || data.單字) list = [data];
    else list = data.words || data.records || data.items || data.vocabulary || null;
  }
  if (!Array.isArray(list)) {
    return { error: "json 需要是單字陣列。", records: [], skipped: [] };
  }
  const records = [];
  const skipped = [];
  list.forEach((item, index) => {
    const record = recordFromFields(item);
    if (!record) {
      skipped.push(index + 1);
      return;
    }
    records.push(record);
  });
  return { records, skipped };
}

const entryCache = new Map();

function cleanIpa(text) {
  const matched = String(text || "").trim().match(/\/[^/\s]+\//);
  const body = (matched ? matched[0] : String(text || ""))
    .replace(/^\/|\/$/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\./g, "")
    .replace(/\s+/g, "");
  return wrapPhonetic(body);
}

function stripHtml(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

function emptyEntry() {
  return { phoneticUk: "", phoneticUs: "", example: "", definition: "" };
}

function copyMissing(target, source) {
  if (!source) return;
  if (!target.phoneticUk && source.phoneticUk) target.phoneticUk = source.phoneticUk;
  if (!target.phoneticUs && source.phoneticUs) target.phoneticUs = source.phoneticUs;
  if (!target.example && source.example) target.example = source.example;
  if (!target.definition && source.definition) target.definition = source.definition;
  if (target.phoneticUk && !target.phoneticUs) target.phoneticUs = target.phoneticUk;
  if (target.phoneticUs && !target.phoneticUk) target.phoneticUk = target.phoneticUs;
}

function joinPhonetics(parts) {
  const read = (item, accent) => String(accent === "us"
    ? (item.phoneticUs || item.phoneticUk)
    : (item.phoneticUk || item.phoneticUs)).replace(/^\/|\/$/g, "").replace(/[ˈˌ]/g, "");
  const uk = parts.map((item) => read(item, "uk")).filter(Boolean);
  const us = parts.map((item) => read(item, "us")).filter(Boolean);
  if (uk.length !== parts.length || us.length !== parts.length) return null;
  return {
    phoneticUk: wrapPhonetic(`ˈ${uk.join("")}`),
    phoneticUs: wrapPhonetic(`ˈ${us.join("")}`)
  };
}

function spellIpa(raw, accent) {
  const uk = accent === "uk";
  let input = String(raw || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!input) return "";
  input = input
    .replace(/are\b/g, uk ? "ɛə" : "ɛr")
    .replace(/ire\b/g, uk ? "aɪə" : "aɪr")
    .replace(/ore\b/g, uk ? "ɔː" : "ɔr")
    .replace(/ure\b/g, uk ? "jʊə" : "jʊr")
    .replace(/([aeiou])([^aeiou])e\b/g, (_, vowel, consonant) => {
      const long = { a: "eɪ", e: "iː", i: "aɪ", o: uk ? "əʊ" : "oʊ", u: "juː" };
      return `${long[vowel] || vowel}${consonant}`;
    });
  const rules = [
    ["tion", "ʃən"], ["sion", "ʒən"], ["cious", "ʃəs"], ["eigh", "eɪ"],
    ["ough", uk ? "əʊ" : "oʊ"], ["igh", "aɪ"], ["ee", "iː"], ["ea", "iː"],
    ["oo", "uː"], ["ai", "eɪ"], ["ay", "eɪ"], ["oi", "ɔɪ"], ["oy", "ɔɪ"],
    ["ou", "aʊ"], ["ow", "aʊ"], ["oa", uk ? "əʊ" : "oʊ"], ["au", "ɔː"],
    ["aw", "ɔː"], ["ph", "f"], ["ch", "tʃ"], ["sh", "ʃ"], ["th", "θ"],
    ["wh", "w"], ["qu", "kw"], ["ck", "k"], ["ng", "ŋ"],
    ["ar", uk ? "ɑː" : "ɑr"], ["or", uk ? "ɔː" : "ɔr"],
    ["er", uk ? "ə" : "ər"], ["ir", uk ? "ɜː" : "ɜr"], ["ur", uk ? "ɜː" : "ɜr"]
  ];
  const singles = {
    a: "æ", e: "e", i: "ɪ", o: uk ? "ɒ" : "ɑ", u: "ʌ",
    b: "b", c: "k", d: "d", f: "f", g: "ɡ", h: "h", j: "dʒ",
    k: "k", l: "l", m: "m", n: "n", p: "p", q: "k", r: "r",
    s: "s", t: "t", v: "v", w: "w", x: "ks", y: "j", z: "z"
  };
  let out = "";
  let index = 0;
  while (index < input.length) {
    if (!/[a-z]/.test(input.charAt(index))) {
      let end = index;
      while (end < input.length && !/[a-z]/.test(input.charAt(end))) end += 1;
      out += input.slice(index, end);
      index = end;
      continue;
    }
    const rule = rules.find(([pattern]) => input.startsWith(pattern, index));
    if (rule) {
      out += rule[1];
      index += rule[0].length;
      continue;
    }
    out += singles[input.charAt(index)] || "";
    index += 1;
  }
  return `ˈ${out}`;
}

function guessPhonetics(word) {
  return {
    phoneticUk: wrapPhonetic(spellIpa(word, "uk")),
    phoneticUs: wrapPhonetic(spellIpa(word, "us"))
  };
}

function fallbackExample(word, definition) {
  const gloss = String(definition || "").replace(/\s+/g, " ").trim();
  if (gloss) {
    const short = gloss.length > 90 ? `${gloss.slice(0, 87).replace(/\s+\S*$/, "")}…` : gloss;
    return `A common meaning of "${word}" is "${short}".`;
  }
  return `They talked about ${word} in class.`;
}

async function fetchDictionary(word) {
  try {
    const response = await fetchWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {}, 12000);
    if (!response.ok) return null;
    const data = await response.json();
    const entry = Array.isArray(data) ? data[0] : null;
    if (!entry) return null;
    let phoneticUk = "";
    let phoneticUs = "";
    const untagged = [];
    (entry.phonetics || []).forEach((item) => {
      const text = cleanIpa(item.text);
      if (!text) return;
      const audio = String(item.audio || "").toLowerCase();
      if (!phoneticUk && /[-_]uk\b/.test(audio)) phoneticUk = text;
      else if (!phoneticUs && /[-_]us\b/.test(audio)) phoneticUs = text;
      else untagged.push(text);
    });
    if (!phoneticUk) phoneticUk = cleanIpa(entry.phonetic) || untagged[0] || "";
    if (!phoneticUs) phoneticUs = untagged.find((item) => item !== phoneticUk) || phoneticUk;
    let example = "";
    let definition = "";
    (entry.meanings || []).some((meaning) => (meaning.definitions || []).some((item) => {
      if (!definition && item.definition) definition = stripHtml(item.definition);
      if (!example && item.example) example = stripHtml(item.example);
      return Boolean(example && definition);
    }));
    return { phoneticUk, phoneticUs, example, definition };
  } catch (error) {
    return null;
  }
}

function parseWiktionaryIpa(wikitext) {
  let phoneticUk = "";
  let phoneticUs = "";
  const pattern = /\{\{IPA\|en\|([\s\S]*?)\}\}/g;
  let match = pattern.exec(wikitext);
  while (match) {
    const ipas = [];
    let accent = "";
    match[1].split("|").forEach((part) => {
      const piece = part.trim();
      if (piece.charAt(0) === "/") ipas.push(cleanIpa(piece));
      else if (piece.startsWith("a=") || piece.startsWith("aa=")) accent = piece.slice(piece.indexOf("=") + 1).toLowerCase();
    });
    const ipa = ipas.filter(Boolean)[0] || "";
    if (ipa) {
      const isUk = /(^|[,\s])(rp|uk|gb|britain)\b/.test(accent);
      const isUs = /(^|[,\s])(ga|genam|us|american)\b/.test(accent);
      if (isUk && !phoneticUk) phoneticUk = ipa;
      if (isUs && !phoneticUs) phoneticUs = ipa;
      if (!accent && !phoneticUk) phoneticUk = ipa;
    }
    match = pattern.exec(wikitext);
  }
  if (!phoneticUk) phoneticUk = phoneticUs;
  if (!phoneticUs) phoneticUs = phoneticUk;
  return { phoneticUk, phoneticUs };
}

async function fetchWiktionaryTitle(title) {
  try {
    const encoded = encodeURIComponent(title);
    const [textResponse, definitionResponse] = await Promise.all([
      fetchWithTimeout(`https://en.wiktionary.org/w/api.php?action=parse&page=${encoded}&prop=wikitext&format=json&redirects=1&origin=*`, {}, 12000),
      fetchWithTimeout(`https://en.wiktionary.org/api/rest_v1/page/definition/${encoded}`, {}, 12000)
    ]);
    const found = emptyEntry();
    if (textResponse.ok) {
      const data = await textResponse.json();
      const wikitext = data && data.parse && data.parse.wikitext && data.parse.wikitext["*"];
      if (wikitext) copyMissing(found, parseWiktionaryIpa(wikitext));
    }
    if (definitionResponse.ok) {
      const data = await definitionResponse.json();
      const blocks = data && data.en ? data.en : [];
      blocks.some((block) => (block.definitions || []).some((item) => {
        if (!found.definition && item.definition) found.definition = stripHtml(item.definition);
        const sample = (item.examples && item.examples[0]) || "";
        if (!found.example && sample) found.example = stripHtml(sample);
        return Boolean(found.example && found.definition);
      }));
    }
    if (!found.phoneticUk && !found.example && !found.definition) return null;
    return found;
  } catch (error) {
    return null;
  }
}

async function fetchWiktionary(word) {
  const found = await fetchWiktionaryTitle(word);
  if (found) return found;
  const lower = String(word || "").toLowerCase();
  if (lower && lower !== word) return fetchWiktionaryTitle(lower);
  return null;
}

async function lookupKnown(word) {
  const key = `known:${wordKey(word)}`;
  if (entryCache.has(key)) return entryCache.get(key);
  const pending = (async () => {
    const found = emptyEntry();
    copyMissing(found, await fetchDictionary(word));
    if (!found.phoneticUk || !found.example) copyMissing(found, await fetchWiktionary(word));
    return found;
  })();
  entryCache.set(key, pending);
  return pending;
}

async function lookupCompound(word) {
  const text = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
  if (text.length < 6) return null;
  const splits = [];
  for (let index = 3; index <= text.length - 3; index += 1) {
    splits.push([text.slice(0, index), text.slice(index)]);
  }
  splits.sort((left, right) => Math.abs(left[0].length - left[1].length) - Math.abs(right[0].length - right[1].length));
  for (const [left, right] of splits.slice(0, 4)) {
    const [leftEntry, rightEntry] = await Promise.all([lookupKnown(left), lookupKnown(right)]);
    if (leftEntry.phoneticUk && rightEntry.phoneticUk) return joinPhonetics([leftEntry, rightEntry]);
  }
  return null;
}

async function lookupEntry(word) {
  const key = `entry:${wordKey(word)}`;
  if (entryCache.has(key)) return entryCache.get(key);
  const pending = (async () => {
    const found = emptyEntry();
    copyMissing(found, await fetchDictionary(word));
    if (!found.phoneticUk || !found.example || !found.definition) copyMissing(found, await fetchWiktionary(word));
    if (!found.phoneticUk) copyMissing(found, await lookupCompound(word));
    if (!found.phoneticUk) copyMissing(found, guessPhonetics(word));
    if (!found.example) found.example = fallbackExample(word, found.definition);
    return found;
  })();
  entryCache.set(key, pending);
  return pending;
}

async function lookupMeaning(word) {
  const response = await fetchWithTimeout(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|zh-TW`, {}, 12000);
  if (!response.ok) return "";
  const data = await response.json();
  if (data.responseStatus && data.responseStatus !== 200) return "";
  const text = String(data.responseData?.translatedText || "").trim();
  if (!text || /MYMEMORY WARNING/i.test(text)) return "";
  if (text.toLowerCase() === word.toLowerCase()) return "";
  return text;
}

function isIncomplete(item) {
  return !item.phoneticUk || !item.phoneticUs || !item.meaning || !item.example || !item.exampleZh;
}

async function completeRecord(record) {
  const result = {
    phoneticFilled: false,
    meaningFilled: false,
    exampleFilled: false,
    phoneticMissed: false,
    meaningMissed: false,
    exampleMissed: false
  };
  const needsPhonetic = !record.phoneticUk || !record.phoneticUs;
  const needsMeaning = !record.meaning;
  const needsExample = !record.example;
  const needsExampleZh = !record.exampleZh;
  if (!needsPhonetic && !needsMeaning && !needsExample && !needsExampleZh) return result;

  try {
    const found = await lookupEntry(record.word);
    if (needsPhonetic) {
      if (!record.phoneticUk) record.phoneticUk = found.phoneticUk || found.phoneticUs || "";
      if (!record.phoneticUs) record.phoneticUs = found.phoneticUs || found.phoneticUk || "";
      if (record.phoneticUk || record.phoneticUs) result.phoneticFilled = true;
      else result.phoneticMissed = true;
    }
    if (needsMeaning) {
      let meaning = await lookupMeaning(record.word);
      if (!meaning && found.definition) meaning = await lookupMeaning(found.definition);
      if (meaning) {
        record.meaning = meaning;
        result.meaningFilled = true;
      } else {
        result.meaningMissed = true;
      }
    }
    if (needsExample && found.example) {
      record.example = found.example;
      result.exampleFilled = true;
    } else if (needsExample) {
      result.exampleMissed = true;
    }
    if (!record.exampleZh && record.example) {
      const translated = await lookupMeaning(record.example);
      if (translated) {
        record.exampleZh = translated;
        result.exampleFilled = true;
      }
    }
  } catch (error) {
    if (needsPhonetic && !record.phoneticUk) result.phoneticMissed = true;
    if (needsMeaning && !record.meaning) result.meaningMissed = true;
    if (needsExample && !record.example) result.exampleMissed = true;
  }
  return result;
}

function wordKey(word) {
  return String(word || "").trim().toLowerCase();
}

function normalizeReviewCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.floor(number);
}

function parseReviewCountCell(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text || !/^\d+(\.\d+)?$/.test(text)) return null;
  return normalizeReviewCount(text);
}

function nextReviewCount(current, known) {
  const count = normalizeReviewCount(current);
  if (known) return count > 0 ? count - 1 : 0;
  return count + 1;
}

function pickByReviewCount(words, count) {
  const list = Array.isArray(words) ? words : [];
  const limit = Math.max(0, Math.min(Number(count) || 0, list.length));
  const buckets = new Map();
  list.forEach((item) => {
    const score = normalizeReviewCount(item && item.reviewCount);
    if (!buckets.has(score)) buckets.set(score, []);
    buckets.get(score).push(item);
  });
  const picked = [];
  Array.from(buckets.keys()).sort((left, right) => right - left).forEach((score) => {
    if (picked.length >= limit) return;
    const bucket = buckets.get(score).slice();
    for (let index = bucket.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      const current = bucket[index];
      bucket[index] = bucket[swap];
      bucket[swap] = current;
    }
    picked.push(...bucket.slice(0, limit - picked.length));
  });
  for (let index = picked.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const current = picked[index];
    picked[index] = picked[swap];
    picked[swap] = current;
  }
  return picked;
}

function reviewStateKey(email) {
  return `${REVIEW_COUNT_PREFIX}${email || ""}`;
}

function readReviewState(email) {
  const saved = readJson(reviewStateKey(email), {});
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

function writeReviewState(email, state) {
  try {
    localStorage.setItem(reviewStateKey(email), JSON.stringify(state || {}));
  } catch (error) { /* 登入後仍會把待複習次數寫進試算表。 */ }
}

function normalizeSheetRow(row) {
  const next = (row || []).slice(0, SHEET_HEADERS.length);
  while (next.length < SHEET_HEADERS.length) next.push("");
  return next;
}


const WORD_STORAGE_PREFIX = "owen-vocab-import";
const SHEET_MAP_KEY = "owen-vocab-sheet-ids";
const REVIEW_COUNT_PREFIX = "owen-vocab-review-counts:";
const LEGACY_WORD_KEY = "owen-vocab-import";
const LEGACY_SHEET_ID_KEY = "owen-vocab-sheet-id";
const GOOGLE_CLIENT_ID = "50764895625-tia82ub3ggkufij8cs7pbmlti51b3uav.apps.googleusercontent.com";
const SHEET_SCOPE = "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email";
const SHEET_HEADERS = ["單字", "英式音標", "美式音標", "中文", "例句", "例句翻譯", "更新時間", "待複習次數"];
const SHEET_VALUE_RANGE = "單字!A:H";

let accessToken = "";
let tokenExpiresAt = 0;
let tokenClient = null;
let tokenWait = null;
let accountEmail = "";

function googleReady() {
  return Boolean(window.google && google.accounts && google.accounts.oauth2);
}

function sheetTitle(email) {
  return `單字卡 ${email}`;
}

function exportFileName() {
  return `${accountEmail ? sheetTitle(accountEmail) : "單字卡"}.json`;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const saved = JSON.parse(raw);
    return saved == null ? fallback : saved;
  } catch (error) {
    return fallback;
  }
}

function readSheetMap() {
  const saved = readJson(SHEET_MAP_KEY, {});
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

function readSheetId(email) {
  if (!email) return "";
  return String(readSheetMap()[email] || "").trim();
}

function writeSheetId(email, id) {
  const map = readSheetMap();
  map[email] = id;
  localStorage.setItem(SHEET_MAP_KEY, JSON.stringify(map));
}

function readLegacySheetId() {
  try {
    return String(localStorage.getItem(LEGACY_SHEET_ID_KEY) || "").trim();
  } catch (error) {
    return "";
  }
}

function wordStorageKey(email) {
  return `${WORD_STORAGE_PREFIX}:${email}`;
}

function readWordList(key) {
  const saved = readJson(key, []);
  return Array.isArray(saved) ? saved.filter((item) => item && item.word) : [];
}

function sheetRecord(item) {
  const record = {
    word: item.word,
    phoneticUk: item.phoneticUk || "",
    phoneticUs: item.phoneticUs || "",
    meaning: item.meaning || "",
    example: item.example || "",
    exampleZh: item.exampleZh || ""
  };
  if (item && Object.prototype.hasOwnProperty.call(item, "reviewCount")) {
    const count = parseReviewCountCell(item.reviewCount);
    if (count != null) record.reviewCount = count;
  }
  return record;
}

function sheetStamp() {
  const date = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function mergeSheetRows(existingRows, records, now) {
  const rows = existingRows && existingRows.length
    ? existingRows.map((row) => row.slice())
    : [SHEET_HEADERS.slice()];
  const first = String((rows[0] && rows[0][0]) || "").trim().toLowerCase();
  if (first !== "單字" && first !== "word") rows.unshift(SHEET_HEADERS.slice());
  else rows[0] = SHEET_HEADERS.slice();
  const index = new Map();
  rows.forEach((row, position) => {
    if (position === 0) return;
    const key = wordKey(row[0]);
    if (key) index.set(key, position);
  });
  records.forEach((item) => {
    const record = sheetRecord(item);
    const key = wordKey(record.word);
    if (!key) return;
    const current = index.has(key) ? rows[index.get(key)] : null;
    const keptCount = Object.prototype.hasOwnProperty.call(record, "reviewCount")
      ? record.reviewCount
      : parseReviewCountCell(current && current[7]);
    const next = [
      record.word,
      record.phoneticUk || (current && current[1]) || "",
      record.phoneticUs || (current && current[2]) || "",
      record.meaning || (current && current[3]) || "",
      record.example || (current && current[4]) || "",
      record.exampleZh || (current && current[5]) || "",
      now,
      keptCount == null ? 0 : keptCount
    ];
    if (current) rows[index.get(key)] = next;
    else {
      index.set(key, rows.length);
      rows.push(next);
    }
  });
  for (let position = 1; position < rows.length; position += 1) rows[position] = normalizeSheetRow(rows[position]);
  return rows;
}

function rowsToRecords(rows) {
  return (rows || []).filter((row, index) => {
    const word = String((row && row[0]) || "").trim();
    if (!word) return false;
    if (index === 0 && /^(單字|word)$/i.test(word)) return false;
    return true;
  }).map((row) => ({
    word: String(row[0]).trim(),
    phoneticUk: String(row[1] || ""),
    phoneticUs: String(row[2] || ""),
    meaning: String(row[3] || ""),
    example: String(row[4] || ""),
    exampleZh: String(row[5] || ""),
    reviewCount: parseReviewCountCell(row[7])
  }));
}

function sheetFailure(error) {
  const code = String((error && error.message) || "");
  if (code === "missing-client" || code === "google-script") {
    return "單字已補全。這個頁面還沒有 Google 登入設定，所以還沒寫進試算表。";
  }
  if (code === "missing-account") {
    return "沒有讀到 Google 帳號，所以還沒寫進試算表。";
  }
  if (code === "sheet-denied") {
    return "無法開啟這個帳號的單字卡，所以這次沒寫進試算表。";
  }
  if (/access_denied|popup_closed|popup_failed|interaction_required|token-timeout/.test(code)) {
    return "沒有完成 Google 登入，這次先存在這個瀏覽器。";
  }
  return "寫入 Google 試算表失敗，這次先存在這個瀏覽器。";
}

let tokenChain = Promise.resolve();
let tokenGeneration = 0;

function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 20000);
  const settings = Object.assign({}, options, { signal: controller.signal });
  return fetch(url, settings).finally(() => clearTimeout(timer));
}

function invalidateTokenClient() {
  tokenClient = null;
  tokenGeneration += 1;
}

function endTokenWait(wait) {
  if (!wait || wait.done) return false;
  wait.done = true;
  clearTimeout(wait.timer);
  if (tokenWait === wait) tokenWait = null;
  return true;
}

function ensureTokenClient() {
  if (tokenClient) return tokenClient;
  const clientGeneration = ++tokenGeneration;
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: SHEET_SCOPE,
    callback: (response) => {
      if (clientGeneration !== tokenGeneration) return;
      const wait = tokenWait;
      if (!wait || !endTokenWait(wait)) {
        if (!tokenWait && response && response.access_token) {
          accessToken = response.access_token;
          tokenExpiresAt = Date.now() + (Number(response.expires_in) || 3600) * 1000 - 60000;
        }
        return;
      }
      if (!response || response.error) {
        accessToken = "";
        tokenExpiresAt = 0;
        wait.reject(new Error((response && response.error) || "access_denied"));
        return;
      }
      accessToken = response.access_token;
      tokenExpiresAt = Date.now() + (Number(response.expires_in) || 3600) * 1000 - 60000;
      wait.resolve(accessToken);
    },
    error_callback: (error) => {
      if (clientGeneration !== tokenGeneration) return;
      const wait = tokenWait;
      if (!wait || !endTokenWait(wait)) return;
      const type = (error && (error.type || error.message)) || "popup_failed_to_open";
      wait.reject(new Error(String(type)));
    }
  });
  return tokenClient;
}

function cancelSilentToken() {
  const wait = tokenWait;
  if (!wait || wait.prompt !== "none") return;
  invalidateTokenClient();
  if (!endTokenWait(wait)) return;
  wait.reject(new Error("interaction_required"));
}

function requestToken(prompt) {
  if (prompt !== "none") cancelSilentToken();
  // 佇列空著時要在這次點擊裡立刻開啟登入視窗。排進 microtask 會失去使用者操作，視窗會被瀏覽器擋住。
  if (!tokenWait) {
    const run = requestTokenNow(prompt);
    tokenChain = run.then(() => {}, () => {});
    return run;
  }
  const run = tokenChain.then(() => requestTokenNow(prompt), () => requestTokenNow(prompt));
  tokenChain = run.then(() => {}, () => {});
  return run;
}

function requestTokenNow(prompt) {
  if (accessToken && Date.now() < tokenExpiresAt) return Promise.resolve(accessToken);
  if (!GOOGLE_CLIENT_ID) return Promise.reject(new Error("missing-client"));
  if (!googleReady()) return Promise.reject(new Error("google-script"));
  return new Promise((resolve, reject) => {
    const wait = {
      prompt: prompt || "",
      done: false,
      timer: null,
      resolve,
      reject
    };
    wait.timer = setTimeout(() => {
      if (!endTokenWait(wait)) return;
      invalidateTokenClient();
      reject(new Error(prompt === "none" ? "interaction_required" : "token-timeout"));
    }, prompt === "none" ? 4000 : 60000);
    tokenWait = wait;
    try {
      ensureTokenClient().requestAccessToken(prompt ? { prompt } : {});
    } catch (error) {
      if (endTokenWait(wait)) reject(error);
    }
  });
}

async function sheetApi(path, options) {
  const settings = options || {};
  const response = await fetchWithTimeout(`https://sheets.googleapis.com/v4${path}`, {
    method: settings.method || "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: settings.body
  }, 20000);
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
  if (!response.ok) {
    const message = data && data.error && data.error.message ? data.error.message : (text || `Google 試算表回應 ${response.status}`);
    const failure = new Error(message);
    failure.status = response.status;
    throw failure;
  }
  return data || {};
}

function driveQueryLiteral(value) {
  return `'${String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

async function driveApi(path, options) {
  const settings = options || {};
  const response = await fetchWithTimeout(`https://www.googleapis.com/drive/v3${path}`, {
    method: settings.method || "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: settings.body
  }, 20000);
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
  if (!response.ok) {
    const message = data && data.error && data.error.message ? data.error.message : (text || `Google 雲端硬碟回應 ${response.status}`);
    const failure = new Error(message);
    failure.status = response.status;
    throw failure;
  }
  return data || {};
}

async function fetchAccountEmail() {
  const response = await fetchWithTimeout("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` }
  }, 20000);
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
  if (!response.ok || !data || !data.email) throw new Error("missing-account");
  return String(data.email).trim().toLowerCase();
}

async function ensureAccount() {
  if (!(accessToken && Date.now() < tokenExpiresAt)) await requestToken("");
  if (!accountEmail) accountEmail = await fetchAccountEmail();
  return accountEmail;
}

async function canOpenSpreadsheet(id) {
  try {
    await sheetApi(`/spreadsheets/${encodeURIComponent(id)}?fields=spreadsheetId`);
    return "ok";
  } catch (error) {
    if (error.status === 404) return "missing";
    if (error.status === 403) return "denied";
    throw error;
  }
}

async function renameSpreadsheet(spreadsheetId, title) {
  const meta = await sheetApi(`/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title`);
  if (meta.properties && meta.properties.title === title) return;
  await sheetApi(`/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      requests: [{
        updateSpreadsheetProperties: {
          properties: { title },
          fields: "title"
        }
      }]
    })
  });
}

async function findSheetByTitle(title) {
  const query = [
    `name = ${driveQueryLiteral(title)}`,
    "mimeType = 'application/vnd.google-apps.spreadsheet'",
    "trashed = false"
  ].join(" and ");
  const data = await driveApi(`/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=10&spaces=drive`);
  const match = (data.files || []).find((file) => file && file.id && file.name === title);
  return match ? match.id : "";
}

async function ensureSpreadsheet(create) {
  const email = await ensureAccount();
  const title = sheetTitle(email);
  const saved = readSheetId(email);
  if (saved) {
    const state = await canOpenSpreadsheet(saved);
    if (state === "ok") {
      await renameSpreadsheet(saved, title);
      return { id: saved, title, adoptedLegacy: false };
    }
    if (state === "denied") throw new Error("sheet-denied");
  }
  let driveError = null;
  try {
    const found = await findSheetByTitle(title);
    if (found) {
      writeSheetId(email, found);
      return { id: found, title, adoptedLegacy: false };
    }
  } catch (error) {
    driveError = error;
  }
  const legacy = readLegacySheetId();
  if (legacy && legacy !== saved) {
    const state = await canOpenSpreadsheet(legacy);
    if (state === "ok") {
      await renameSpreadsheet(legacy, title);
      writeSheetId(email, legacy);
      try { localStorage.removeItem(LEGACY_SHEET_ID_KEY); } catch (error) { /* 帳號對應的 id 已經記下。 */ }
      return { id: legacy, title, adoptedLegacy: true };
    }
  }
  if (driveError && !create) throw driveError;
  if (!create) return { id: "", title, adoptedLegacy: false };
  const created = await sheetApi("/spreadsheets", {
    method: "POST",
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: "單字" } }]
    })
  });
  writeSheetId(email, created.spreadsheetId);
  return { id: created.spreadsheetId, title, adoptedLegacy: false };
}

async function readSheetRows(spreadsheetId) {
  const data = await sheetApi(`/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(SHEET_VALUE_RANGE)}`);
  return data.values || [];
}

async function ensureVocabSheet(spreadsheetId) {
  try {
    return await readSheetRows(spreadsheetId);
  } catch (error) {
    if (error.status !== 400) throw error;
    await sheetApi(`/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: "單字" } } }] })
    });
    return [];
  }
}

let sheetWriteChain = Promise.resolve();

function enqueueSheetWrite(task) {
  const run = sheetWriteChain.then(task, task);
  sheetWriteChain = run.then(() => {}, () => {});
  return run;
}

async function writeRecordsToSheet(records) {
  if (!records || !records.length) return null;
  const sheet = await ensureSpreadsheet(true);
  const rows = await ensureVocabSheet(sheet.id);
  const merged = mergeSheetRows(rows, records, sheetStamp());
  const range = `單字!A1:H${merged.length}`;
  await sheetApi(`/spreadsheets/${encodeURIComponent(sheet.id)}/values/${encodeURIComponent(SHEET_VALUE_RANGE)}:clear`, {
    method: "POST",
    body: "{}"
  });
  await sheetApi(`/spreadsheets/${encodeURIComponent(sheet.id)}/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
    method: "PUT",
    body: JSON.stringify({ range, majorDimension: "ROWS", values: merged })
  });
  return {
    count: records.length,
    url: `https://docs.google.com/spreadsheets/d/${sheet.id}`,
    title: sheet.title
  };
}

function saveRecordsToSheet(records) {
  return enqueueSheetWrite(() => writeRecordsToSheet(records));
}

function readImportedWords(email) {
  if (!email) return [];
  return readWordList(wordStorageKey(email));
}

function readLegacyWords() {
  return readWordList(LEGACY_WORD_KEY);
}

function saveImportedWords(email, importedWords) {
  localStorage.setItem(wordStorageKey(email), `${JSON.stringify(importedWords, null, 2)}\n`);
}

function claimGuestReviewCounts(email) {
  if (!email) return;
  const guest = readReviewState("");
  const guestKeys = Object.keys(guest);
  if (!guestKeys.length) return;
  const own = readReviewState(email);
  guestKeys.forEach((key) => {
    const guestEntry = guest[key];
    const ownEntry = own[key];
    if (ownEntry && ownEntry.pending && !(guestEntry && guestEntry.pending)) return;
    if (ownEntry && !(guestEntry && guestEntry.pending)) return;
    own[key] = {
      count: normalizeReviewCount(guestEntry && guestEntry.count),
      pending: Boolean(guestEntry && guestEntry.pending)
    };
  });
  writeReviewState(email, own);
  writeReviewState("", {});
}

function applyStoredReviewCounts(words) {
  const state = readReviewState(accountEmail);
  words.forEach((item) => {
    const entry = state[wordKey(item.word)];
    if (entry) item.reviewCount = normalizeReviewCount(entry.count);
    else if (!Number.isFinite(Number(item.reviewCount))) item.reviewCount = 0;
  });
}

function adoptSheetReviewCounts(words, records) {
  const state = readReviewState(accountEmail);
  const byKey = new Map(words.map((item) => [wordKey(item.word), item]));
  let changed = false;
  (records || []).forEach((record) => {
    const count = parseReviewCountCell(record && record.reviewCount);
    if (count == null) return;
    const key = wordKey(record.word);
    if (!key || (state[key] && state[key].pending)) return;
    const item = byKey.get(key);
    if (item) item.reviewCount = count;
    state[key] = { count, pending: false };
    changed = true;
  });
  if (changed) writeReviewState(accountEmail, state);
}

function markReviewCountsSynced(items) {
  const latest = readReviewState(accountEmail);
  items.forEach((item) => {
    const key = wordKey(item.word);
    const entry = latest[key];
    if (entry && entry.pending && entry.count === normalizeReviewCount(item.reviewCount)) entry.pending = false;
  });
  writeReviewState(accountEmail, latest);
}

function mergeRecords(deckWords, records) {
  const existing = new Map(deckWords.map((item) => [wordKey(item.word), item]));
  const added = [];
  records.forEach((record) => {
    const key = wordKey(record.word);
    if (!key) return;
    const current = existing.get(key);
    if (current) {
      if (!current.phoneticUk && record.phoneticUk) current.phoneticUk = record.phoneticUk;
      if (!current.phoneticUs && record.phoneticUs) current.phoneticUs = record.phoneticUs;
      if (!current.meaning && record.meaning) current.meaning = record.meaning;
      if (!current.example && record.example) current.example = record.example;
      if (!current.exampleZh && record.exampleZh) current.exampleZh = record.exampleZh;
      return;
    }
    const item = {
      word: record.word,
      phoneticUk: record.phoneticUk || "",
      phoneticUs: record.phoneticUs || record.phoneticUk || "",
      meaning: record.meaning || "",
      example: record.example || "",
      exampleZh: record.exampleZh || ""
    };
    deckWords.push(item);
    existing.set(key, item);
    added.push(item);
  });
  return added;
}

function start(options) {
  const settings = options || {};
  const baseWords = Array.isArray(settings.baseWords) ? settings.baseWords : [];
  const deckWords = baseWords.map((item) => ({ ...item, reviewCount: normalizeReviewCount(item.reviewCount) }));
  let importedWords = [];
  let enrichToken = 0;
  const notify = typeof settings.onChange === "function" ? settings.onChange : function () {};
  const onBusy = typeof settings.onBusy === "function" ? settings.onBusy : function () {};
  const onAccount = typeof settings.onAccount === "function" ? settings.onAccount : function () {};
  const importButton = document.getElementById("importBtn");
  const fileInput = document.getElementById("importFile");
  const status = document.getElementById("funcStatus");
  let guideReady = Boolean(settings.guideReady);
  let pendingLogin = null;

  function loggedIn() {
    return Boolean(accessToken && Date.now() < tokenExpiresAt);
  }

  function setStatus(text) {
    if (!status) return;
    status.textContent = text;
  }

  function flushReviewCounts(items, announce) {
    const saving = (items || []).filter((item) => item && item.word);
    if (!saving.length) return Promise.resolve();
    if (!(accessToken && Date.now() < tokenExpiresAt)) {
      if (announce) setStatus("這輪的待複習次數已更新。登入 Google 後會寫進試算表。");
      return Promise.resolve();
    }
    return saveRecordsToSheet(saving).then(() => {
      markReviewCountsSynced(saving);
      if (announce) setStatus("這輪的待複習次數已寫進試算表。");
    }).catch(() => {
      if (announce) setStatus("這輪的待複習次數先存在這個瀏覽器，試算表稍後會再寫入。");
    });
  }

  function applyReviewCounts(updates) {
    const state = readReviewState(accountEmail);
    const byKey = new Map(deckWords.map((item) => [wordKey(item.word), item]));
    const changed = [];
    (updates || []).forEach((update) => {
      const key = wordKey(update && update.word);
      if (!key) return;
      const next = normalizeReviewCount(update.reviewCount);
      const item = byKey.get(key);
      const previous = state[key]
        ? normalizeReviewCount(state[key].count)
        : normalizeReviewCount(item && item.reviewCount);
      if (item) item.reviewCount = next;
      if (previous === next && !(state[key] && state[key].pending)) return;
      state[key] = { count: next, pending: true };
      changed.push(item || { word: update.word, reviewCount: next });
    });
    writeReviewState(accountEmail, state);
    if (changed.length) flushReviewCounts(changed, true);
  }

  function pendingReviewItems() {
    const state = readReviewState(accountEmail);
    return deckWords.filter((item) => {
      const entry = state[wordKey(item.word)];
      return entry && entry.pending;
    });
  }

  applyStoredReviewCounts(deckWords);

  function setGuideLock(locked) {
    if (!importButton) return;
    importButton.disabled = locked;
    importButton.classList.toggle("is-locked", locked);
    if (locked) importButton.title = "請先登入 Google";
    else importButton.removeAttribute("title");
  }

  function setBusy(busy) {
    if (importButton) {
      importButton.disabled = busy || !guideReady;
      importButton.classList.toggle("is-busy", busy);
    }
    onBusy(busy);
  }

  function rememberImported() {
    const baseKeys = new Set(baseWords.map((item) => wordKey(item.word)));
    importedWords = deckWords.filter((item) => !baseKeys.has(wordKey(item.word)));
    if (!accountEmail) return false;
    saveImportedWords(accountEmail, importedWords);
    return true;
  }

  async function loadAccountDeck() {
    const email = await ensureAccount();
    claimGuestReviewCounts(email);
    applyStoredReviewCounts(deckWords);
    const title = sheetTitle(email);
    const incoming = readImportedWords(email);
    let adoptedLegacyWords = false;
    const sheet = await ensureSpreadsheet(false);
    if (!incoming.length && (sheet.adoptedLegacy || !readLegacySheetId())) {
      const legacyWords = readLegacyWords();
      if (legacyWords.length) {
        incoming.push(...legacyWords);
        adoptedLegacyWords = true;
      }
    }
    const added = mergeRecords(deckWords, incoming);
    let remoteCount = 0;
    if (sheet.id) {
      const records = rowsToRecords(await readSheetRows(sheet.id));
      remoteCount = records.length;
      added.push(...mergeRecords(deckWords, records));
      adoptSheetReviewCounts(deckWords, records);
    }
    applyStoredReviewCounts(deckWords);
    const pending = pendingReviewItems();
    if (pending.length) flushReviewCounts(pending, false);
    let stored = false;
    try { stored = rememberImported(); } catch (error) { stored = false; }
    if (adoptedLegacyWords && stored) {
      try { localStorage.removeItem(LEGACY_WORD_KEY); } catch (error) { /* 帳號自己的單字已經記下。 */ }
    }
    return { added, remoteCount, title, sheetId: sheet.id, localCount: incoming.length };
  }

  let accountDeckPromise = null;

  function loadAccountDeckOnce() {
    if (!accountDeckPromise) {
      accountDeckPromise = loadAccountDeck().then((result) => {
        notify({
          added: result.added,
          refresh: result.added.length === 0 && Boolean(result.remoteCount || result.localCount),
          counts: true
        });
        if (result.remoteCount) setStatus(`已從「${result.title}」讀入 ${result.remoteCount} 筆。`);
        else if (!result.sheetId && !result.localCount) setStatus(`這個帳號還沒有單字卡。匯入後會建立「${result.title}」。`);
        return result;
      }).catch((error) => {
        accountDeckPromise = null;
        notify({ added: [], refresh: false, counts: true });
        throw error;
      });
    }
    return accountDeckPromise;
  }

  async function loadSheet() {
    if (!(accessToken && Date.now() < tokenExpiresAt)) return 0;
    const sheet = await ensureSpreadsheet(false);
    if (!sheet.id) return 0;
    const records = rowsToRecords(await readSheetRows(sheet.id));
    const added = mergeRecords(deckWords, records);
    adoptSheetReviewCounts(deckWords, records);
    applyStoredReviewCounts(deckWords);
    try { rememberImported(); } catch (error) { /* 試算表仍是主要儲存。 */ }
    notify({ added, refresh: added.length === 0, counts: true });
    return records.length;
  }

  if (importButton && fileInput) {
    importButton.addEventListener("click", () => {
      if (!loggedIn()) {
        afterAuth(openLoginPopup());
        return;
      }
      if (!guideReady) return;
      // 選檔必須在這次點擊裡立刻打開。登入視窗也要在同一次點擊發出；
      // 等檔案視窗關掉再登入，瀏覽器會把視窗擋住，而且關掉視窗時不會回報，讀取就會一直停住。
      const loginInFlight = tokenWait && tokenWait.prompt !== "none" && pendingLogin;
      if (GOOGLE_CLIENT_ID && googleReady() && !loggedIn() && !loginInFlight) {
        pendingLogin = requestToken("").catch(() => {});
      }
      fileInput.value = "";
      fileInput.click();
    });

    fileInput.addEventListener("change", async () => {
      if (!guideReady) return;
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const lowerName = file.name.toLowerCase();
      const isTxt = lowerName.endsWith(".txt");
      const isJson = lowerName.endsWith(".json");
      if (!isTxt && !isJson) {
        setStatus("只接受 .txt 或 .json。txt 每一行是：單字 /音標/ 中文說明。");
        return;
      }

      let loginPromise = pendingLogin;
      pendingLogin = null;
      if (!loggedIn() && GOOGLE_CLIENT_ID && googleReady() && !tokenWait) {
        loginPromise = requestToken("").catch(() => {});
      }

      setBusy(true);
      enrichToken += 1;
      if (!loggedIn()) setStatus("請在 Google 視窗完成登入，才能讀取這個帳號的單字卡…");
      else setStatus("正在讀取這個帳號的單字卡…");
      if (loginPromise) await loginPromise;
      if (loggedIn()) {
        setStatus("正在讀取這個帳號的單字卡…");
        try { await loadAccountDeckOnce(); } catch (error) { /* 讀不到時仍處理這次選的檔案。 */ }
      }
      setStatus("正在讀取，並補上缺少的音標、中文和例句…");
      try {
        const text = await file.text();
        const parsed = isJson ? parseVocabJson(text) : parseVocabText(text);
        if (parsed.error) {
          setStatus(parsed.error);
          return;
        }
        const records = parsed.records;
        const skipped = parsed.skipped;
        if (!records.length) {
          setStatus(skipped.length
            ? (isJson
              ? "沒有讀到單字。json 裡每一筆都要有英文單字。"
              : "沒有讀到單字。請確認每一行是「單字 /音標/ 中文說明」，音標前後都要有 /。")
            : (isJson ? "這個 json 沒有單字。" : "這個 txt 是空的。"));
          return;
        }

        const totals = {
          phoneticFilled: 0,
          meaningFilled: 0,
          exampleFilled: 0,
          phoneticMissed: 0,
          meaningMissed: 0,
          exampleMissed: 0
        };
        let finished = 0;
        const limit = 3;
        let next = 0;
        async function run() {
          while (next < records.length) {
            const index = next;
            next += 1;
            const result = await completeRecord(records[index]);
            totals.phoneticFilled += result.phoneticFilled ? 1 : 0;
            totals.meaningFilled += result.meaningFilled ? 1 : 0;
            totals.exampleFilled += result.exampleFilled ? 1 : 0;
            totals.phoneticMissed += result.phoneticMissed ? 1 : 0;
            totals.meaningMissed += result.meaningMissed ? 1 : 0;
            totals.exampleMissed += result.exampleMissed ? 1 : 0;
            finished += 1;
            setStatus(`正在補全 ${finished}/${records.length}…`);
          }
        }
        await Promise.all(Array.from({ length: Math.min(limit, records.length) }, () => run()));

        const added = mergeRecords(deckWords, records);
        let stored = false;
        try {
          stored = rememberImported();
        } catch (error) {
          stored = false;
        }
        notify({ added, refresh: added.length === 0 });

        const kept = records.length - added.length;
        const notes = added.length
          ? [`已加入 ${added.length} 張，原本的 ${baseWords.length} 張都還在。現在共 ${deckWords.length} 張。`]
          : ["這些單字本來就在卡組裡，原本的卡片維持不變。"];
        if (kept) notes.push(`有 ${kept} 張跟現有單字重複，所以沒有再新增。`);
        setStatus("正在把補完的單字存進 Google 試算表…");
        try {
          const saved = await saveRecordsToSheet(records);
          notes.push(`已把補完的 ${records.length} 筆存進「${saved.title}」。`);
          try { await loadSheet(); } catch (error) { /* 這次寫入的單字已經在卡組裡。 */ }
        } catch (error) {
          notes.push(sheetFailure(error));
        }
        try {
          stored = rememberImported();
        } catch (error) {
          stored = false;
        }
        if (accountEmail) {
          notes.push(stored ? "新加的單字也暫存在這個帳號。" : "瀏覽器無法暫存，重新整理後會再從這個帳號的單字卡讀取。");
        } else {
          notes.push("還沒登入 Google，重新整理後要再匯入一次。");
        }
        if (totals.phoneticFilled || totals.meaningFilled || totals.exampleFilled) {
          notes.push(`補上音標 ${totals.phoneticFilled} 筆、中文 ${totals.meaningFilled} 筆、例句 ${totals.exampleFilled} 筆。`);
        }
        if (totals.phoneticMissed || totals.meaningMissed || totals.exampleMissed) {
          notes.push(`還有音標 ${totals.phoneticMissed} 筆、中文 ${totals.meaningMissed} 筆、例句 ${totals.exampleMissed} 筆沒查到。`);
        }
        if (skipped.length) {
          notes.push(isJson
            ? `略過第 ${skipped.join("、")} 筆。`
            : `略過第 ${skipped.join("、")} 行。`);
        }
        setStatus(notes.join(""));
      } catch (error) {
        setStatus("匯入失敗，請再選一次檔案。");
      } finally {
        setBusy(false);
      }
    });
  }

  const GUIDE_SEEN_PREFIX = "owen-vocab-guide-seen:";
  const LEGACY_GUIDE_SEEN_KEY = "owen-vocab-guide-seen";
  let accountDecided = false;

  function guideSeenKey(email) {
    return `${GUIDE_SEEN_PREFIX}${email}`;
  }

  function priorUse(email, result) {
    try {
      if (email && localStorage.getItem(guideSeenKey(email)) === "1") return true;
      if (localStorage.getItem(LEGACY_GUIDE_SEEN_KEY) === "1") {
        if (!email) return true;
        localStorage.setItem(guideSeenKey(email), "1");
        localStorage.removeItem(LEGACY_GUIDE_SEEN_KEY);
        return true;
      }
    } catch (error) { /* 讀不到時改看這個帳號有沒有單字卡。 */ }
    if (result && (result.sheetId || result.localCount || result.remoteCount)) {
      try { if (email) localStorage.setItem(guideSeenKey(email), "1"); } catch (error) { /* 下次仍可從單字卡判斷。 */ }
      return true;
    }
    return false;
  }

  function rememberGuide(email) {
    if (!email) return;
    try { localStorage.setItem(guideSeenKey(email), "1"); } catch (error) { /* 下次登入會再看一次引導。 */ }
  }

  function openLoginPopup() {
    if (tokenWait && tokenWait.prompt !== "none" && pendingLogin) return pendingLogin;
    setStatus("請登入 Google 帳號，才能使用這個帳號的單字卡。");
    pendingLogin = requestToken("").catch(() => {});
    return pendingLogin;
  }

  function reportAccount(email, result) {
    if (accountDecided) return;
    accountDecided = true;
    let firstLogin = true;
    try { firstLogin = !priorUse(email, result); } catch (error) { firstLogin = true; }
    try { onAccount({ email: email || "", firstLogin }); } catch (error) { /* 頁面仍可繼續。 */ }
  }

  function afterAuth(loginPromise) {
    const run = (async () => {
      if (loginPromise) {
        try { await loginPromise; } catch (error) { /* 下面依有沒有登入來說明。 */ }
      }
      if (!loggedIn()) {
        setStatus("還沒登入 Google。請在登入視窗完成。");
        return;
      }
      let result = null;
      try {
        setStatus("正在讀取這個帳號的單字卡…");
        result = await loadAccountDeckOnce();
      } catch (error) {
        setStatus("這個帳號的單字卡暫時讀不到，稍後匯入時會再試一次。");
      }
      reportAccount(accountEmail, result);
    })();
    run.then(() => repairDeck());
    return run;
  }

  function startLoginOnLoad() {
    if (!(GOOGLE_CLIENT_ID && googleReady())) return;
    if (loggedIn()) {
      afterAuth(null);
      return;
    }
    afterAuth(openLoginPopup());
  }

  function promptLogin() {
    if (!(GOOGLE_CLIENT_ID && googleReady()) || loggedIn()) return;
    if (tokenWait && tokenWait.prompt !== "none") return;
    afterAuth(openLoginPopup());
  }

  setGuideLock(!guideReady);
  startLoginOnLoad();

  function releaseGuide() {
    if (guideReady) return;
    guideReady = true;
    setGuideLock(false);
    rememberGuide(accountEmail);
  }

  return { words: deckWords, releaseGuide, promptLogin, applyReviewCounts };

  async function repairDeck() {
    const pending = deckWords.filter(isIncomplete);
    if (!pending.length) return;
    const token = ++enrichToken;
    setStatus("正在補上缺少的音標與例句…");
    const totals = { phoneticFilled: 0, meaningFilled: 0, exampleFilled: 0 };
    for (let index = 0; index < pending.length; index += 1) {
      if (token !== enrichToken) return;
      const result = await completeRecord(pending[index]);
      totals.phoneticFilled += result.phoneticFilled ? 1 : 0;
      totals.meaningFilled += result.meaningFilled ? 1 : 0;
      totals.exampleFilled += result.exampleFilled ? 1 : 0;
      notify({ added: [], refresh: true, word: pending[index].word });
    }
    if (token !== enrichToken) return;
    try {
      rememberImported();
    } catch (error) {
      setStatus("音標和例句已補上，但瀏覽器無法暫存。");
      notify({ added: [], refresh: true });
      return;
    }
    if (accessToken && Date.now() < tokenExpiresAt && importedWords.length && (totals.phoneticFilled || totals.meaningFilled || totals.exampleFilled)) {
      try {
        await saveRecordsToSheet(importedWords);
      } catch (error) { /* 本機已存，下次匯入會再寫入試算表。 */ }
    }
    const notes = [];
    if (totals.phoneticFilled) notes.push(`音標 ${totals.phoneticFilled} 筆`);
    if (totals.meaningFilled) notes.push(`中文 ${totals.meaningFilled} 筆`);
    if (totals.exampleFilled) notes.push(`例句 ${totals.exampleFilled} 筆`);
    setStatus(notes.length ? `已補上${notes.join("、")}。` : "");
    notify({ added: [], refresh: true });
  }
}

root.VocabImport = { start, wordKey, exportFileName, nextReviewCount, pickByReviewCount };
})(window);
