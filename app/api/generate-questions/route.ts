import { NextRequest, NextResponse } from "next/server";
import { generateAiText } from "@/lib/aiProvider";
import { getGeminiErrorMessage } from "@/lib/geminiError";
import { supabase } from "@/lib/supabaseClient";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { ALL_EXAM_UNITS, EXAM_SCOPE, enforceAllocation, PICK_GRADES, questionFingerprint, readPick, targetCounts, type PickFacet } from "@/lib/question-picker";
import {
  isSupportedSubject,
  SUBJECT_UNITS,
  SUPPORTED_SUBJECTS,
  type SupportedSubject,
} from "@/types/subjects";

type GeneratedQuestion = {
  materialKey?: string;
  knowledgePoint: string;
  questionType: string;
  difficulty: string;
  questionText: string;
  options: string[] | null;
  answer: string;
  explanation: string;
  tags: string[];
};

const VALID_QUESTION_TYPES = ["選擇題", "填充題", "計算題", "簡答題"] as const;
const VALID_DIFFICULTIES = ["基礎", "中等", "進階"] as const;
const CHOICE_LETTERS = ["A", "B", "C", "D"] as const;

function safeJsonParse(text: string): GeneratedQuestion[] {
  const cleaned = text.replace(/```json/g, "").replace(/```/g, "").trim();

  const jsonStart = cleaned.indexOf("[");
  const jsonEnd = cleaned.lastIndexOf("]");

  if (jsonStart === -1 || jsonEnd === -1) {
    throw new Error("AI 回傳格式錯誤，找不到題目 JSON 陣列。");
  }

  const jsonText = cleaned.slice(jsonStart, jsonEnd + 1);

  return JSON.parse(jsonText) as GeneratedQuestion[];
}

function buildSupportedSubjectText() {
  return SUPPORTED_SUBJECTS.map((subject) => {
    const units = SUBJECT_UNITS[subject].join("、");
    return `${subject}：${units}`;
  }).join("\n");
}

function normalizeQuestionCount(value: unknown): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return 10;
  }

  if (value < 1) {
    return 1;
  }

  if (value > 30) {
    return 30;
  }

  return Math.floor(value);
}

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) {
    return [];
  }

  return tags.filter(
    (tag): tag is string => typeof tag === "string" && tag.trim().length > 0,
  );
}

function normalizeQuestionType(value: unknown): GeneratedQuestion["questionType"] {
  if (typeof value !== "string") {
    return "選擇題";
  }

  const normalized = value.trim();

  if (VALID_QUESTION_TYPES.includes(normalized as never)) {
    return normalized;
  }

  if (normalized.includes("選擇")) {
    return "選擇題";
  }

  if (normalized.includes("填充") || normalized.includes("填空")) {
    return "填充題";
  }

  if (normalized.includes("計算")) {
    return "計算題";
  }

  if (normalized.includes("簡答") || normalized.includes("問答")) {
    return "簡答題";
  }

  return "選擇題";
}

function normalizeDifficulty(value: unknown): GeneratedQuestion["difficulty"] {
  if (typeof value !== "string") {
    return "基礎";
  }

  const normalized = value.trim();

  if (VALID_DIFFICULTIES.includes(normalized as never)) {
    return normalized;
  }

  if (normalized.includes("易") || normalized.includes("基礎")) {
    return "基礎";
  }

  if (normalized.includes("中")) {
    return "中等";
  }

  if (normalized.includes("難") || normalized.includes("進階")) {
    return "進階";
  }

  return "基礎";
}

function extractChoiceLetter(value: string) {
  const normalized = value.trim();
  const match = normalized.match(/^\(?([A-Da-d])\)?[.、\s：:]?/);

  return match?.[1]?.toUpperCase() ?? "";
}

function removeChoicePrefix(value: string) {
  return value.trim().replace(/^\(?[A-Da-d]\)?[.、\s：:]?/, "").trim();
}

function normalizeChoiceOption(option: string, index: number) {
  const expectedLetter = CHOICE_LETTERS[index];

  if (!expectedLetter) {
    return null;
  }

  const textWithoutPrefix = removeChoicePrefix(option);

  if (!textWithoutPrefix) {
    return null;
  }

  return `${expectedLetter}. ${textWithoutPrefix}`;
}

function normalizeChoiceOptions(options: unknown): string[] | null {
  if (!Array.isArray(options)) {
    return null;
  }

  const stringOptions = options.filter(
    (option): option is string =>
      typeof option === "string" && option.trim().length > 0,
  );

  if (stringOptions.length < 4) {
    return null;
  }

  const normalized = stringOptions
    .slice(0, 4)
    .map((option, index) => normalizeChoiceOption(option, index));

  if (normalized.some((option) => option === null)) {
    return null;
  }

  return normalized as string[];
}

function findAnswerLetterFromOptions(answer: string, options: string[]) {
  const normalizedAnswer = answer.trim().toLowerCase();
  const answerWithoutPrefix = removeChoicePrefix(answer).toLowerCase();

  const matchedIndex = options.findIndex((option) => {
    const normalizedOption = option.trim().toLowerCase();
    const optionWithoutPrefix = removeChoicePrefix(option).toLowerCase();

    return (
      normalizedAnswer === normalizedOption ||
      answerWithoutPrefix === optionWithoutPrefix
    );
  });

  if (matchedIndex === -1) {
    return "";
  }

  return CHOICE_LETTERS[matchedIndex] ?? "";
}

function normalizeChoiceAnswer(answer: unknown, options: string[]) {
  if (typeof answer !== "string") {
    return "";
  }

  const trimmed = answer.trim();

  if (!trimmed) {
    return "";
  }

  const letter = extractChoiceLetter(trimmed);

  if (letter && CHOICE_LETTERS.includes(letter as never)) {
    return letter;
  }

  return findAnswerLetterFromOptions(trimmed, options);
}

function normalizeQuestion(question: GeneratedQuestion): GeneratedQuestion | null {
  const questionType = normalizeQuestionType(question.questionType);
  const difficulty = normalizeDifficulty(question.difficulty);
  const questionText = question.questionText || "";

  if (questionText.trim().length === 0) {
    return null;
  }

  if (questionType === "選擇題") {
    const options = normalizeChoiceOptions(question.options);

    if (!options) {
      return null;
    }

    const answer = normalizeChoiceAnswer(question.answer, options);

    if (!answer) {
      return null;
    }

    return {
      knowledgePoint: question.knowledgePoint || "未分類知識點",
      questionType,
      difficulty,
      questionText,
      options,
      answer,
      explanation: question.explanation || "",
      tags: normalizeTags(question.tags),
    };
  }

  return {
    knowledgePoint: question.knowledgePoint || "未分類知識點",
    questionType,
    difficulty,
    questionText,
    options: null,
    answer: question.answer || "",
    explanation: question.explanation || "",
    tags: normalizeTags(question.tags),
  };
}

async function pickerClient() {
  const store = await cookies();
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {cookies:{getAll:()=>store.getAll(),setAll:(values)=>{for(const {name,value,options} of values) store.set(name,value,options);}}},
  );
  const {data:{user},error}=await client.auth.getUser();
  if(error||!user)return null;
  const {data:profile,error:profileError}=await client.from("profiles").select("role").eq("id",user.id).maybeSingle();
  return !profileError && ["admin","teacher"].includes(profile?.role??"")?client:null;
}

export async function GET() {
  const client=await pickerClient();
  if(!client)return NextResponse.json({error:"請以管理帳號登入。"}, {status:403});
  const unique=new Map<string,PickFacet>();
  for(let offset=0;offset<10000;offset+=500){
    const {data,error}=await client.from("sources").select("grade,subject,unit")
      .eq("status","completed").gt("file_size",0).in("grade",[...PICK_GRADES]).in("subject",[...SUPPORTED_SUBJECTS])
      .or("extracted_text.not.is.null,summary.not.is.null").order("id").range(offset,offset+499);
    if(error)return NextResponse.json({error:"目前無法載入選題條件。"}, {status:503});
    for(const {grade,subject,unit} of data??[]){
      if(typeof unit!=="string"||!unit.trim()||unit.trim()!==unit||unit.length>120||/[\x00-\x1f\x7f]/.test(unit)||unit==="AI 尚未分析")continue;
      unique.set(JSON.stringify([grade,subject,unit]),{grade,subject,unit});
    }
    if(!data||data.length<500)break;
  }
  return NextResponse.json({facets:[...unique.values()]},{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request: NextRequest) {
  let isPicker=false;
  try {
    const body = await request.json();
    isPicker=body.filters!==undefined;
    const pick = body.filters === undefined ? null : readPick(body.filters,body.count,SUPPORTED_SUBJECTS);
    if (body.filters !== undefined && (!pick || body.sourceId !== undefined)){
      return NextResponse.json({ error:"請選擇年級、科目、單元並填各題型題數；各題型須填正整數，每批最多 30 題；大量出題由系統分批。" },{status:400});
    }
    const count = pick?.count ?? normalizeQuestionCount(body.count ?? 10);
    const client = pick ? await pickerClient() : supabase;
    if(!client) return NextResponse.json({error:"請以管理帳號登入。"},{status:403});
    if(!pick && !body.sourceId)return NextResponse.json({error:"缺少 sourceId"},{status:400});
    const fields="id,grade,subject,unit,knowledge_points,summary,extracted_text";
    const exam=pick?.grade===EXAM_SCOPE;
    const pickResults=pick?await Promise.all((exam?[...PICK_GRADES]:[pick.grade]).map(async grade=>{
      const query=client.from("sources").select(fields).eq("status","completed").gt("file_size",0).eq("grade",grade).eq("subject",pick.subject);
      const {data,error}=await (exam&&pick.unit===ALL_EXAM_UNITS?query:query.eq("unit",pick.unit))
        .or("extracted_text.not.is.null,summary.not.is.null").order("created_at",{ascending:false}).order("id").limit(8);
      const valid=(data??[]).filter(row=>row.unit!=="AI 尚未分析"&&(row.extracted_text?.trim()||row.summary?.trim()));
      const rows=valid.filter((row,index)=>valid.findIndex(other=>other.unit===row.unit)===index).slice(0,exam&&pick.unit===ALL_EXAM_UNITS?2:1);
      return {rows,error};
    })):null;
    if(pickResults?.some(r=>r.error))return NextResponse.json({error:"目前無法比對選題條件。"}, {status:503});
    const legacy=pick?null:await client.from("sources").select(fields).eq("id",body.sourceId).single();
    if(legacy?.error)throw new Error(legacy.error.message);
    const materials=pickResults?pickResults.flatMap(r=>r.rows):legacy?.data?[legacy.data]:[];
    const source=materials[0];
    if(!source)return NextResponse.json({error:"沒有符合這組條件的已分析資料，未送出 AI 出題。"}, {status:422});

    if (!source.extracted_text && !source.summary) {
      throw new Error("這份教材尚未完成 AI 分析，請先執行 AI 分析教材。");
    }

    if (!isSupportedSubject(source.subject)) {
      return NextResponse.json(
        {
          error: `這份教材的科目「${
            source.subject || "未提供"
          }」不在目前支援的 9 個國中主要科目內，請先重新分析教材。`,
        },
        { status: 422 },
      );
    }

    const subject = source.subject as SupportedSubject;
    const suggestedUnits = SUBJECT_UNITS[subject].join("、");
    const knowledgePoints = Array.isArray(source.knowledge_points)
      ? source.knowledge_points.join("、")
      : "";

    const targets=pick?targetCounts(pick):null;
    const neededGrades=Math.min(count,new Set(materials.map(row=>row.grade)).size);
    const sourceByKey=new Map(materials.map((row,i)=>["M"+(i+1),row]));
    const materialText=exam?[...sourceByKey].map(([key,row])=>[
      key+"｜"+row.grade+"｜"+row.unit,
      String(row.summary??"").slice(0,800),
      String(row.extracted_text??"").slice(0,2200)
    ].join("\n")).join("\n\n"):`年級：${source.grade}
單元：${source.unit}
知識點：${knowledgePoints}
教材摘要：
${source.summary || ""}
教材主要文字：
${source.extracted_text || ""}`;
    const prior = pick ? await client.from("questions").select("question_text").in("source_id",materials.map(item=>item.id))
      .not("question_text","is",null).order("created_at",{ascending:false}).limit(60):null;
    if(prior?.error)return NextResponse.json({error:"目前無法檢查既有題目，本批未出題。"}, {status:503});
    const past=[...new Set((prior?.data??[]).map(row=>row.question_text).filter((s):s is string=>typeof s==="string"&&!!s.trim()))];
    const usedStems=new Set(past.map(questionFingerprint));
    const prompt = `
你是一位熟悉台灣國中課程與國中會考命題方向的家教老師。

請根據以下教材內容產生國中練習題。

重要限制：
1. 本系統目前只支援以下 9 個國中主要科目：
${SUPPORTED_SUBJECTS.join("、")}

2. 這份教材已經分析完成，科目已確定為「${subject}」。
3. 你只能依「${subject}」這個科目出題。
4. 不可以自行改成「語文」、「社會」、「自然」、「其他」或任何不在 9 科清單內的分類。
5. 題目必須符合台灣國中程度。
6. 題目只能根據教材內容、教材摘要、單元與知識點產生，不要超出範圍太多。
7. 請產生 ${count} 題。
${exam?"會考全年級模式：優先均衡涵蓋已提供的年級，至少涵蓋 "+neededGrades+" 個不同年級。每題必填 materialKey（依該題的資料段標籤，例如 M1），不得自造標籤；僅用下列對應段落中的內容。":""}
8. 如果教材內容不足，請產生最貼近教材主題的國中基礎練習題。
9. 題目文字要清楚，避免只寫「下列何者正確」但沒有情境。
10. ${targets ? "題型與題數必須完全符合：" + targets.map(([name,n])=>name+" "+n+" 題").join("、")+"。不得引入未選的題型。" : "questionType 只能使用：選擇題、填充題、計算題、簡答題。"}
13. ${pick ? "只針對所選單元出題；題幹不得包含教材名稱、出版社、檔名、上傳人、頁碼或管理資訊。":"題幹需完整且可獨立作答。"}
11. difficulty 只能使用：基礎、中等、進階。
12. 每題都要有答案與詳解。

選擇題格式規則：
1. 選擇題 options 必須剛好有 4 個選項。
2. 選項格式必須固定為：
   ["A. ...", "B. ...", "C. ...", "D. ..."]
3. 選擇題 answer 必須只回傳選項代號：
   "A"、"B"、"C" 或 "D"
4. 不可以讓選擇題 options 為 null。
5. 不可以讓選擇題只有 2 個或 3 個選項。

非選擇題格式規則：
1. 填充題、計算題、簡答題 options 必須為 null。
2. answer 請填完整答案。

支援科目與常見單元參考：
${buildSupportedSubjectText()}

本教材科目：
${subject}

本教材科目的常見單元：
${suggestedUnits}

${past.length ? "以下為已存在的題幹，不得重複或只改數值後照抄：\n"+past.slice(0,35).map(x=>x.slice(0,100)).join("\n") : ""}
請只回傳 JSON array，不要加入任何說明、markdown 或 code fence。

每一題格式如下：
{
  "knowledgePoint": "知識點",
  "questionType": "選擇題/填充題/計算題/簡答題",
  "difficulty": "基礎/中等/進階",
  "questionText": "題目文字",
  "options": ["A. ...", "B. ...", "C. ...", "D. ..."] 或 null,
  "answer": "選擇題只填 A/B/C/D；非選擇題填完整答案",
  "explanation": "詳解",
  "tags": ["標籤1", "標籤2"]
}

可用教材內容：
${materialText}
`;

    const text = await generateAiText(prompt);

    const candidates = safeJsonParse(text)
      .map(raw=>{
        if(!raw||typeof raw!=="object"||typeof raw.questionText!=="string")return null;
        if(exam&&(!raw.materialKey || !sourceByKey.has(raw.materialKey)))return null;
        const entry=normalizeQuestion(raw);
        return entry?{...entry,materialKey:raw.materialKey}:null;
      })
      .filter(question => question !== null);

    const questions=targets?enforceAllocation(candidates.filter(q=>!usedStems.has(questionFingerprint(q.questionText))),targets):candidates;
    if(pick&&!questions)return NextResponse.json({error:"AI 未產出符合所選題型及題數的完整題組，沒有寫入題庫。"}, {status:422});
    if(exam&&questions&&new Set(questions.map(q=>sourceByKey.get(q.materialKey??"")?.grade)).size<neededGrades){
      return NextResponse.json({error:"AI 題組未涵蓋足夠的可用年級，沒有寫入題庫。"}, {status:422});
    }
    if (!questions || questions.length === 0) {
      throw new Error(
        "AI 沒有產生有效題目。請重新產生，或確認教材內容是否足夠。",
      );
    }

    const rows = questions.map((question) => {
      const material=exam?sourceByKey.get(question.materialKey??"")!:source;
      return {
      source_id: material.id,
      subject,
      grade: material.grade,
      unit: material.unit,
      knowledge_point: question.knowledgePoint,
      question_type: question.questionType,
      difficulty: question.difficulty,
      question_text: question.questionText,
      options: question.options,
      answer: question.answer,
      explanation: question.explanation,
      tags: question.tags,
      approved: false,
    };});

    const { data, error } = await client
      .from("questions")
      .insert(rows)
      .select();

    if (error) {
      throw new Error(error.message);
    }

    if(pick)return NextResponse.json({count:data.length});
    return NextResponse.json({
      questions: data,
      count: data.length,
    });
  } catch (error) {
    console.error("Generate questions error:", error);

    const message = isPicker ? "出題暫未完成，沒有取得有效題組；請稍後重試。" : getGeminiErrorMessage(error);

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
