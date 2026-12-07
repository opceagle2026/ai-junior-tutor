import { NextRequest, NextResponse } from "next/server";
import { getTutorEditorSession } from "@/lib/tutor-editor-session";

export async function POST(request: NextRequest) {
  const gate = await getTutorEditorSession();
  if (gate.response) return gate.response;
  const supabase = gate.client;

  try {
    const body = await request.json();
    const questionId = body.questionId;

    if (!questionId || typeof questionId !== "string") {
      return NextResponse.json({ error: "缺少 questionId" }, { status: 400 });
    }

    const {data:removed,error}=await supabase.rpc("delete_tutor_question_checked",{target_question:questionId});
    if(error)throw new Error(error.message);
    if(removed!==true)return NextResponse.json({error:"找不到指定題目。"}, {status:404});

    return NextResponse.json({
      ok: true,
      questionId,
    });
  } catch (error) {
    console.error("Delete question error:", error);

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "刪除題目失敗",
      },
      { status: 500 },
    );
  }
}
