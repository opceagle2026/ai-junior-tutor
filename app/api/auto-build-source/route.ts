import { NextRequest, NextResponse } from "next/server";
import { getGeminiErrorMessage } from "@/lib/geminiError";
import { POST as analyze } from "@/app/api/analyze-source/route";
import { POST as generate } from "@/app/api/generate-questions/route";
import { getTutorEditorSession } from "@/lib/tutor-editor-session";

export async function POST(request: NextRequest) {
  const gate = await getTutorEditorSession();
  if (gate.response) return gate.response;
  try {
    const { sourceId } = await request.json();

    if (!sourceId) {
      return NextResponse.json(
        {
          error: "缺少 sourceId",
        },
        {
          status: 400,
        }
      );
    }

    // Dispatch in-process so the original authenticated request context is retained.
    const nested = (path: string, input: object) => new NextRequest(new URL(path, request.url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const analyzeResponse = await analyze(nested("/api/analyze-source", { sourceId }));

    const analyzeResult = await analyzeResponse.json();

    if (!analyzeResponse.ok) {
      throw new Error(
        analyzeResult.error || "教材分析失敗"
      );
    }

    // 2. AI 出題
    const questionResponse = await generate(nested("/api/generate-questions", { sourceId, count: 10 }));

    const questionResult = await questionResponse.json();

    if (!questionResponse.ok) {
      throw new Error(
        questionResult.error || "AI 出題失敗"
      );
    }

    return NextResponse.json({
      success: true,
      count: questionResult.count,
    });
  } catch (error) {
    console.error("Auto build source error:", error);

    return NextResponse.json(
      {
        error: getGeminiErrorMessage(error),
      },
      {
        status: 500,
      }
    );
  }
}
