type LabelSource = {
  tags?: string[] | null;
  knowledge_point?: string | null;
};

// 內部追溯標籤只供後台與稽核使用，不顯示給學生。
const INTERNAL_TAGS = new Set([
  "新增",
  "會員投稿",
  "已審核",
  "原題",
  "國中教育會考",
  "國中定期評量",
  "108課綱",
]);

const INTERNAL_TAG_PATTERNS = [
  /[：:]/u, // 「欄位：內容」格式，例如卷指紋、頁碼、批次、題號、SHA256
  /^民國\d{2,3}年$/u,
  /^原題第\s*\d+\s*題$/u,
  /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d{8}(?:-\d+)?$/iu, // 批號
  /^[0-9a-f]{32,}$/iu, // 雜湊
  /第[一二三四\d]+次(?:段考|月考|定期評量)$/u,
  /^.+[立縣市區].*(?:國中|高中|國小|中學|小學)$/u, // 來源學校
];

export function isInternalTag(tag: string) {
  return (
    INTERNAL_TAGS.has(tag) ||
    INTERNAL_TAG_PATTERNS.some((pattern) => pattern.test(tag))
  );
}

export function getLearningTags(question: LabelSource): string[] {
  const tags = Array.isArray(question.tags) ? question.tags : [];

  return [
    ...new Set(
      tags
        .filter((tag): tag is string => typeof tag === "string")
        .map((tag) => tag.trim())
        .filter((tag) => tag && !isInternalTag(tag)),
    ),
  ];
}

/** 沒有學習標籤時，以知識點代替。 */
export function getQuestionTags(question: LabelSource): string[] {
  const tags = getLearningTags(question);

  if (tags.length > 0) return tags;

  const knowledgePoint = question.knowledge_point?.trim();
  return knowledgePoint && !isInternalTag(knowledgePoint)
    ? [knowledgePoint]
    : [];
}

/** 作答前隱藏會直接洩漏答案的標籤。 */
export function getTagsBeforeSubmit(
  question: LabelSource & {
    answer: string;
    options: string[] | null;
  },
): string[] {
  const letter = /^\s*\(?([A-D])\)?(?=$|[.、．\s：:])/i.exec(question.answer)?.[1];
  const option = letter
    ? question.options?.[letter.toUpperCase().charCodeAt(0) - 65]
    : undefined;
  const compact = (value: string) => value.replace(/\s+/g, "").toLowerCase();
  const answers = [question.answer, option ?? ""]
    .map((value) =>
      compact(value.replace(/^\s*\(?[A-D]\)?\s*[.、．：:]\s*/i, "")),
    )
    .filter(Boolean);

  return getQuestionTags(question).filter((tag) => {
    const value = compact(tag);
    return !answers.some(
      (answer) =>
        answer.includes(value) || (answer.length > 1 && value.includes(answer)),
    );
  });
}

export function countLabels(values: string[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));

  return [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-Hant"),
  );
}
