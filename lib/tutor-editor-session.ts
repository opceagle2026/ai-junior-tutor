import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export async function getTutorEditorSession() {
  const store = await cookies();
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => store.getAll(), setAll: (values) => {
      for (const {name,value,options} of values) store.set(name,value,options);
    } } },
  );
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return { response: NextResponse.json({ error: "請先登入" }, { status: 401 }) };
  const check = await client.rpc("can_manage_tutor_questions");
  if (check.error || check.data !== true) {
    return { response: NextResponse.json({ error: "需要題庫管理權限" }, { status: 403 }) };
  }
  return { client };
}
