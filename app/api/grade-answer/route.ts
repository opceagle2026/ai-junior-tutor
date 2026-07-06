import { NextRequest, NextResponse } from "next/server";
import { generateAiText } from "@/lib/aiProvider";
import { getGeminiErrorMessage } from "@/lib/geminiError";

type GradeAnswerResult = {
  isCorrect: boolean;
  reason: string;
};

function extractJsonObject(value: string) {
  const cleaned = value
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return cleaned;
  }

  return cleaned.slice(firstBrace, lastBrace + 1);
}

function parseAiGradeResult(value: string): GradeAnswerResult {
  try {
    const jsonText = extractJsonObject(value);
    const parsed = JSON.parse(jsonText) as Partial<GradeAnswerResult>;

    return {
      isCorrect: Boolean(parsed.isCorrect),
      reason:
        typeof parsed.reason === "string" && parsed.reason.trim()
          ? parsed.reason.trim()
          : "AI 已完成判斷。",
    };
  } catch {
    return {
      isCorrect: false,
      reason: "AI 判分結果格式無法解析，因此先判定為需要再確認。",
    };
  }
}

export async function POST(request: NextRequest) {
  try {
    const {
      grade,
      subject,
      unit,
      knowledgePoint,
      questionType,
      questionText,
      options,
      answer,
      explanation,
      studentAnswer,
    } = await request.json();

    if (!questionText) {
      return NextResponse.json(
        {
          error: "缺少題目內容",
        },
        {
          status: 400,
        },
      );
    }

    if (!studentAnswer) {
      return NextResponse.json({
        isCorrect: false,
        reason: "學生沒有作答。",
      });
    }

    if (!answer) {
      return NextResponse.json({
        isCorrect: false,
        reason: "缺少標準答案，無法判分。",
      });
    }

    const prompt = `
你是一位熟悉台灣國中課程的 AI 閱卷老師。

請判斷學生答案是否可以視為正確。

請特別注意：
1. 這是國中程度題目，請用寬鬆但合理的標準判斷。
2. 如果學生答案意思正確，即使字句不同，也可以判定正確。
3. 如果學生答案只是比較短，但包含核心概念，也可以判定正確。
4. 如果是英文題，學生用同義詞、簡短詞組或合理推論，只要意思符合就可以判定正確。
5. 如果是數學題，x=3、3、答案是3 這類表達都可以視為同一答案。
6. 不要因為大小寫、標點符號、單複數或輕微文法問題而判錯。
7. 但如果學生答案明顯和題目要求不同，或只猜到無關字詞，請判錯。
8. 請只回傳 JSON，不要加上 markdown，不要加上說明文字。

題目資訊：
年級：${grade || "未提供"}
科目：${subject || "未提供"}
單元：${unit || "未提供"}
知識點：${knowledgePoint || "未提供"}
題型：${questionType || "未提供"}

題目：
${questionText}

選項：
${Array.isArray(options) ? options.join("\n") : "無"}

標準答案：
${answer}

原本詳解：
${explanation || "未提供"}

學生答案：
${studentAnswer}

請回傳以下 JSON 格式：

{
  "isCorrect": true 或 false,
  "reason": "用一句話說明為什麼判對或判錯"
}
`;

    const resultText = await generateAiText(prompt);
    const result = parseAiGradeResult(resultText);

    return NextResponse.json(result);
  } catch (error) {
    console.error("Grade answer error:", error);

    return NextResponse.json(
      {
        error: getGeminiErrorMessage(error),
      },
      {
        status: 500,
      },
    );
  }
}