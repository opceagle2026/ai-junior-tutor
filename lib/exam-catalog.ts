export const examTypes = {
  cap: "國中教育會考",
  school_exam: "學校段考",
  mock: "會考模擬考",
  practice: "自學練習",
} as const;

export const rightsTypes = {
  link_only: "僅索引，不匯入",
  official_review: "官方試題，逐卷核查",
  license_review: "授權條件待核查",
} as const;

export type Entry = {
  id: string; title: string; category: keyof typeof examTypes; school: string | null;
  publisher: string; url: string; rocYear: number | null;
  yearBasis: "calendar_year" | "school_year" | null; term: "一" | "二" | null;
  rights: keyof typeof rightsTypes; memo: string; subject: string | null;
};
export type Catalog = { version: 1; generatedAt: string; mode: "checked"; entries: Entry[] };

const entryFields = ["id", "title", "category", "school", "publisher", "url", "rocYear", "yearBasis", "term", "rights", "memo", "subject"];
const fieldsEqual = (value: object, expected: string[]) =>
  Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key));
const short = (s: unknown, limit: number): s is string =>
  typeof s === "string" && s.trim().length > 0 && s.length <= limit && !/[\u0000-\u001f\u007f]/u.test(s);
function checkedUrl(s: unknown, allowedHosts?: Set<string>): boolean {
  if (!short(s, 500)) return false;
  try {
    const u = new URL(s);
    if (u.href !== s || u.protocol !== "https:" || u.port || u.username || u.password) return false;
    return allowedHosts ? allowedHosts.has(u.hostname) : u.hostname.includes(".");
  } catch { return false; }
}
function isEntry(raw: unknown, allowedHosts?: Set<string>): raw is Entry {
  if (!raw || typeof raw !== "object" || !fieldsEqual(raw, entryFields)) return false;
  const x = raw as Entry;
  const dated = Number.isInteger(x.rocYear) && x.rocYear! >= 108 && x.rocYear! <= new Date().getUTCFullYear() - 1911 + 1;
  return /^[a-f0-9]{20}$/.test(typeof x.id === "string" ? x.id : "") &&
    short(x.title, 140) && short(x.publisher, 100) && short(x.memo, 300) && (x.subject === null || short(x.subject, 30)) &&
    checkedUrl(x.url, allowedHosts) && (x.school === null || short(x.school, 100)) &&
    typeof x.category === "string" && Object.hasOwn(examTypes, x.category) &&
    typeof x.rights === "string" && Object.hasOwn(rightsTypes, x.rights) &&
    (dated ? x.yearBasis === "calendar_year" || x.yearBasis === "school_year" : x.rocYear === null && x.yearBasis === null) &&
    (x.term === null || (x.yearBasis === "school_year" && (x.term === "一" || x.term === "二")));
}

export function readCatalog(value: unknown, allowedHosts?: Set<string>): Catalog {
  if (!value || typeof value !== "object" || !fieldsEqual(value, ["version", "generatedAt", "mode", "entries"])) throw new Error("快照格式不符。");
  const x = value as Partial<Catalog>;
  if (x.version !== 1 || x.mode !== "checked" || typeof x.generatedAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(x.generatedAt) || !Number.isFinite(Date.parse(x.generatedAt)) ||
      !Array.isArray(x.entries) || x.entries.length < 1 || x.entries.length > 1000 ||
      !x.entries.every((r) => isEntry(r, allowedHosts)) || new Set(x.entries.map((r) => r.id)).size !== x.entries.length)
    throw new Error("快照欄位、重複資料或來源網址不符。");
  return x as Catalog;
}
export function yearLabel(e: Entry) {
  if (!e.rocYear) return "年份未核實";
  return e.yearBasis === "school_year"
    ? `民國 ${e.rocYear} 學年度${e.term ? `・第${e.term}學期` : ""}`
    : `民國 ${e.rocYear} 年（${e.rocYear + 1911}）`;
}
