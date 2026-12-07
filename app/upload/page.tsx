"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const mime: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
type Submission = { id: string; title: string; status: "pending" | "approved" | "rejected"; review_note: string; question_count: number };
const field = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2";
const statuses = { pending: "待審核", approved: "已核准", rejected: "退件" };

async function mySubmissions() {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("請先登入會員帳號。");
  const { data, error } = await supabase.from("member_submissions").select("id,title,status,review_note,question_count").eq("user_id",user.id).order("created_at",{ascending:false}).limit(30);
  if (error) throw new Error("暫時讀不到送審紀錄。");
  return data as Submission[];
}

export default function Upload() {
  const [mine,setMine]=useState<Submission[]>([]);
  const [kind,setKind]=useState("question");
  const [title,setTitle]=useState("");
  const [source,setSource]=useState("");
  const [file,setFile]=useState<File>();
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [draft,setDraft]=useState<{id:string;path:string;file:File}>();
  const [message,setMessage]=useState("");
  useEffect(()=>{void mySubmissions().then(setMine).catch((e:Error)=>setMessage(e.message));},[]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !file || !consent || !title.trim() || !source.trim()) return;
    const extension=mime[file.type];
    if (!extension || file.size<1 || file.size>10*1024*1024) {setMessage("僅接受 10 MB 以內的 PDF、PNG、JPG 或 WebP。");return;}
    setBusy(true);setMessage("");
    try {
      const {data:{user}}=await supabase.auth.getUser();
      if (!user) throw new Error("登入已失效，請重新登入。");
      let submission=draft;
      if (!submission) {
        const id=crypto.randomUUID();
        const {error}=await supabase.from("member_submissions").insert({id,title:title.trim(),kind,source_note:source.trim(),extension});
        if(error) throw new Error("無法建立送審資料，請稍後再試。");
        submission={id,path:`${user.id}/${id}.${extension}`,file};
        setDraft(submission);
      }
      if (submission.file!==file || !submission.path.startsWith(user.id+"/")) throw new Error("請在原登入帳號下重試同一附件。");
      const bucket=supabase.storage.from("member-submissions");
      const {error}=await bucket.upload(submission.path,file,{upsert:false,contentType:file.type});
      if(error) {
        const {data:found,error:verifyError}=await bucket.createSignedUrl(submission.path,20);
        if(verifyError || !found?.signedUrl) throw new Error("附件尚未上傳成功，請按重試；不會重複建立送件。");
      }
      setDraft(undefined);setFile(undefined);setTitle("");setSource("");setConsent(false);
      setMessage("已收到附件，待管理者審核。未核准前不會進正式題庫。");
      void mySubmissions().then(setMine).catch(()=>{});
    } catch(e) {setMessage(e instanceof Error?e.message:"無法送審。");}
    finally {setBusy(false);}
  }
  return <main className="mx-auto max-w-3xl space-y-6 p-6 text-slate-900">
    <Link href="/" className="text-blue-700 underline">← 返回首頁</Link>
    <h1 className="text-3xl font-bold">掃描或上傳題目與教材</h1>
    <p>拍照、掃描或選檔。原始附件只供送件者和管理者查看；正式題庫只收管理者核准的逐題內容，不發布整份教材。</p>
    <form onSubmit={submit} className="space-y-4 rounded-xl bg-white p-5">
      <fieldset disabled={busy||!!draft} className="space-y-4">
        <label className="block">類別<select className={field} value={kind} onChange={e=>setKind(e.target.value)}><option value="question">試題</option><option value="material">教材</option></select></label>
        <label className="block">標題<input className={field} value={title} onChange={e=>setTitle(e.target.value)} maxLength={120} required/></label>
        <label className="block">來源與使用依據<textarea className={field} value={source} onChange={e=>setSource(e.target.value)} maxLength={400} required placeholder="例如：自行命題，或附公開來源及可使用的依據"/></label>
        <label className="block">選擇檔案<input className={field} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>{setFile(e.target.files?.[0]);e.currentTarget.value="";}}/></label>
        <label className="block">用手機相機拍照掃描<input className={field} type="file" accept="image/*" capture="environment" onChange={e=>{setFile(e.target.files?.[0]);e.currentTarget.value="";}}/></label>
        {file&&<p>已選：{file.name}</p>}
        <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} required/>我有權提供這份內容，已遮蔽姓名、學號與其他個資。</label>
      </fieldset>
      <button disabled={!file||!consent||busy} className="rounded-xl bg-blue-700 px-4 py-2 text-white disabled:opacity-50">{busy?"送出中…":draft?"重試上傳附件":"送管理者審核"}</button>
      {message&&<p role="status">{message}</p>}
    </form>
    <h2 className="text-xl font-bold">我的送審紀錄</h2>
    <ul className="space-y-2">{mine.map(row=><li key={row.id} className="rounded-xl border bg-white p-3">{row.title}｜{statuses[row.status]}{row.question_count>0?`｜${row.question_count} 道已入庫`:""}{row.review_note&&<p>{row.review_note}</p>}</li>)}</ul>
    {mine.length===0&&<p>目前沒有送審紀錄。</p>}
  </main>;
}
