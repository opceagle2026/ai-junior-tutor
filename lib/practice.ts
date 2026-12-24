import { supabase } from "@/lib/supabaseClient";
import { getQuestionTags } from "@/lib/question-labels";
import type { QuestionItem } from "@/lib/questions";

export type QuestionTypeCounts = {
  選擇題: number;
  填充題: number;
  計算題: number;
  簡答題: number;
};

type FetchPracticeQuestionsOptions = {
  count?: number;
  subject?: string;
  grade?: string;
  questionTypeCounts?: QuestionTypeCounts;
  /** 已依單元與標籤篩選的候選題目；有提供時從全部候選中抽題。 */
  candidates?: PracticeIndexItem[];
};

export type PracticeIndexItem = Pick<
  QuestionItem,
  "id" | "subject" | "grade" | "unit" | "question_type"
> & { labels: string[] };

const INDEX_PAGE_SIZE = 1000;

/** 讀取選單需要的欄位，分頁讀完全部題目，不含題目與答案。 */
export async function fetchPracticeIndex(): Promise<PracticeIndexItem[]> {
  const items: PracticeIndexItem[] = [];

  for (let from = 0; ; ) {
    const { data, error } = await supabase
      .from("questions")
      .select("id,subject,grade,unit,question_type,tags,knowledge_point")
      .order("id")
      .range(from, from + INDEX_PAGE_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) return items;

    data.forEach((row) =>
      items.push({
        id: row.id,
        subject: row.subject,
        grade: row.grade,
        unit: (row.unit ?? "").trim(),
        question_type: row.question_type,
        labels: getQuestionTags(row),
      }),
    );
    from += data.length;
  }
}

async function fetchFromCandidates(
  candidates: PracticeIndexItem[],
  counts: QuestionTypeCounts,
): Promise<QuestionItem[]> {
  const ids = QUESTION_TYPES.flatMap((questionType) =>
    shuffleItems(
      candidates.filter((item) => item.question_type === questionType),
    )
      .slice(0, normalizeCount(counts[questionType]))
      .map((item) => item.id),
  );

  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from("questions")
    .select("*")
    .in("id", ids);

  if (error) throw error;

  return shuffleItems(data as QuestionItem[]);
}

const QUESTION_TYPES = ["選擇題", "填充題", "計算題", "簡答題"] as const;

function shuffleItems<T>(items: T[]): T[] {
  const result = [...items];

  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }

  return result;
}

function normalizeCount(value: unknown): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return 0;
  }

  if (value < 0) {
    return 0;
  }

  return Math.floor(value);
}

function getTotalQuestionCount(counts: QuestionTypeCounts): number {
  return (
    normalizeCount(counts.選擇題) +
    normalizeCount(counts.填充題) +
    normalizeCount(counts.計算題) +
    normalizeCount(counts.簡答題)
  );
}

async function fetchQuestionsByType(params: {
  questionType: string;
  count: number;
  subject: string;
  grade: string;
}): Promise<QuestionItem[]> {
  const count = normalizeCount(params.count);

  if (count === 0) {
    return [];
  }

  let query = supabase
    .from("questions")
    .select("*")
    .eq("question_type", params.questionType);

  if (params.subject !== "全部科目") {
    query = query.eq("subject", params.subject);
  }

  if (params.grade !== "全部年級") {
    query = query.eq("grade", params.grade);
  }

  const fetchLimit = Math.max(count * 5, 50);

  const { data, error } = await query.limit(fetchLimit);

  if (error) {
    throw error;
  }

  return shuffleItems(data as QuestionItem[]).slice(0, count);
}

export async function fetchPracticeQuestions(
  options: FetchPracticeQuestionsOptions | number = 10,
): Promise<QuestionItem[]> {
  const normalizedOptions =
    typeof options === "number" ? { count: options } : options;

  const subject = normalizedOptions.subject ?? "全部科目";
  const grade = normalizedOptions.grade ?? "全部年級";
  const questionTypeCounts = normalizedOptions.questionTypeCounts;

  if (questionTypeCounts) {
    const totalCount = getTotalQuestionCount(questionTypeCounts);

    if (totalCount === 0) {
      return [];
    }

    if (normalizedOptions.candidates) {
      return fetchFromCandidates(
        normalizedOptions.candidates,
        questionTypeCounts,
      );
    }

    const questionGroups = await Promise.all(
      QUESTION_TYPES.map((questionType) =>
        fetchQuestionsByType({
          questionType,
          count: questionTypeCounts[questionType],
          subject,
          grade,
        }),
      ),
    );

    return shuffleItems(questionGroups.flat());
  }

  const count = normalizedOptions.count ?? 10;

  let query = supabase.from("questions").select("*");

  if (subject !== "全部科目") {
    query = query.eq("subject", subject);
  }

  if (grade !== "全部年級") {
    query = query.eq("grade", grade);
  }

  const fetchLimit = Math.max(count * 5, 100);

  const { data, error } = await query.limit(fetchLimit);

  if (error) {
    throw error;
  }

  return shuffleItems(data as QuestionItem[]).slice(0, count);
}