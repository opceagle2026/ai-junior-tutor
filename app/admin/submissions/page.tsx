"use client";
import Link from "next/link";
import { useEffect,useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { SUPPORTED_SUBJECTS } from "@/types/subjects";
type Entry={id:string;title:string;kind:string;source_note:string;object_path:string;created_at:string;status:string;review_note:string;question_count:number};
type Draft={subject:string;grade:string;unit:string;stem:string;answer:string;explanation:string;question_type:string;choices:string[]};
const empty=():Draft=>({subject:"數學",grade:"國三",unit:"",stem:"",answer:"",explanation:"",question_type:"選擇題",choices:["","","",""]});
const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2";
const action="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold disabled:opacity-50";
async function getQueue() {
 const {data,error}=await supabase.from("member_submissions").select("id,title,kind,source_note,object_path,created_at,status,review_note,question_count").order("created_at",{ascending:false}).limit(50);
 if(error) throw new Error("無法載入審核清單。");
 return data as Entry[];
}
export default function ReviewSubmissions() {
 const [rows,setRows]=useState<Entry[]>([]);
 const [selected,setSelected]=useState<Entry>();
 const [items,setItems]=useState<Draft[]>([empty()]);
 const [note,setNote]=useState("");
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [fileLink,setFileLink]=useState<{url:string;expires:number}>();
 useEffect(()=>{void getQueue().then(setRows).catch((e:Error)=>setMessage(e.message));},[]);
 function pick(row:Entry){setSelected(row);setItems([empty()]);setNote("");setConfirmed(false);setFileLink(undefined);setMessage("");}
 function patch(i:number,data:Partial<Draft>){setItems(x=>x.map((v,j)=>i===j?{...v,...data}:v));}
 async function file() {
  if(!selected || busy)return;
  setBusy(true);setFileLink(undefined);
  try {
   const {data,error}=await supabase.storage.from("member-submissions").createSignedUrl(selected.object_path,60,{download:"submission."+selected.object_path.split(".").at(-1)});
   if(error||!data?.signedUrl)throw new Error("附件尚未上傳完成，或帳號未獲授權。");
   setFileLink({url:data.signedUrl,expires:Date.now()+60000});setMessage("下載連結有效 60 秒。請只在可信的 PDF／圖片檢視器開啟。");
  } catch(e){setMessage(e instanceof Error?e.message:"無法取得附件。");} finally{setBusy(false);}
 }
 async function review(decision:"approved"|"rejected"){
   if(!selected||selected.status!=="pending"||busy||!note.trim())return;
   if(decision==="approved"&&!confirmed){setMessage("請先核對使用權、個資、題幹及答案。");return;}
   const payload=decision==="approved"?items.map(({choices,...x})=>({...x,answer:x.answer.trim(),options:x.question_type==="選擇題"?choices.map((v,i)=>v.trim()?"ABCD"[i]+". "+v.trim():""):null})):[];
   setBusy(true);setMessage("");
   try {
    const {data,error}=await supabase.rpc("review_member_submission",{submission_id:selected.id,decision,note:note.trim(),items:payload});
    if(error)throw new Error(error.code==="42501"?"此帳號未獲審核授權。":error.message);
    setRows(await getQueue());setSelected(undefined);setFileLink(undefined);setMessage(decision==="approved"?`已核准並入庫 ${data} 道題；未發布原始附件。`:"已退件，沒有題目入庫。");
   }catch(e){setMessage(e instanceof Error?e.message:"未完成審核。");}finally{setBusy(false);}
 }
 return <main className="mx-auto max-w-5xl space-y-5 p-6 text-slate-900">
  <Link href="/admin" className="text-blue-700 underline">← 返回管理後台</Link>
  <h1 className="text-3xl font-bold">會員投稿審核</h1>
  <p>題目與教材先留在私人待審區。核准時逐題填寫題幹、答案與解析，不發布整份附件。</p>
  {message&&<p role="status" className="rounded-lg border bg-white p-3">{message}</p>}
  <section aria-label="送審清單" className="space-y-2">{rows.map(r=><button key={r.id} type="button" onClick={()=>pick(r)} className={action+" mr-2"}>{r.title}｜{r.status==="pending"?"待審":r.status==="approved"?`已入庫 ${r.question_count} 題`:"退件"}</button>)}{rows.length===0&&<p>目前沒有可查看的送件。</p>}</section>
  {selected&&<section className="space-y-4 rounded-xl border bg-white p-4">
    <h2 className="text-xl font-bold">{selected.title}（{selected.kind==="material"?"教材":"試題"}）</h2><p className="whitespace-pre-wrap break-words">投稿來源：{selected.source_note}</p>
    <button type="button" className={action} disabled={busy} onClick={()=>void file()}>取得私人附件下載連結</button>
    {fileLink&&<a href={fileLink.url} className="ml-3 text-blue-700 underline" onClick={e=>{if(Date.now()>=fileLink.expires){e.preventDefault();setMessage("下載連結已過期，請重新取得。");}}} rel="noreferrer">下載原始附件</a>}
    {selected.status==="pending"?<div className="space-y-4">
      {items.map((x,i)=><fieldset key={i} disabled={busy} className="space-y-2 rounded-xl border p-3">
        <legend>第 {i+1} 道審核題目</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          <label>科目<select value={x.subject} onChange={e=>patch(i,{subject:e.target.value})} className={field}>{[...SUPPORTED_SUBJECTS,"自然","社會"].map(v=><option key={v}>{v}</option>)}</select></label>
          <label>年級<select value={x.grade} onChange={e=>patch(i,{grade:e.target.value})} className={field}>{["國一","國二","國三"].map(v=><option key={v}>{v}</option>)}</select></label>
          <label>題型<select value={x.question_type} onChange={e=>patch(i,{question_type:e.target.value,answer:""})} className={field}>{["選擇題","填充題","計算題","簡答題"].map(v=><option key={v}>{v}</option>)}</select></label>
        </div>
        <label>單元<input className={field} value={x.unit} maxLength={100} onChange={e=>patch(i,{unit:e.target.value})}/></label>
        <label>題幹<textarea className={field} value={x.stem} maxLength={4000} onChange={e=>patch(i,{stem:e.target.value})}/></label>
        {x.question_type==="選擇題"&&x.choices.map((v,j)=><label key={j}>選項 {"ABCD"[j]}<input className={field} value={v} maxLength={497} onChange={e=>patch(i,{choices:x.choices.map((old,k)=>j===k?e.target.value:old)})}/></label>)}
        <label>正解{x.question_type==="選擇題"?<select className={field} value={x.answer} onChange={e=>patch(i,{answer:e.target.value})}><option value="">選擇正解</option>{["A","B","C","D"].map(v=><option key={v}>{v}</option>)}</select>:<textarea className={field} maxLength={2000} value={x.answer} onChange={e=>patch(i,{answer:e.target.value})}/>}</label>
        <label>解析<textarea className={field} maxLength={4000} value={x.explanation} onChange={e=>patch(i,{explanation:e.target.value})}/></label>
        {items.length>1&&<button type="button" className={action} onClick={()=>setItems(a=>a.filter((_,j)=>j!==i))}>移除這道草稿題</button>}
      </fieldset>)}
      <button type="button" className={action} disabled={busy||items.length>=20} onClick={()=>setItems(a=>[...a,empty()])}>新增下一道題</button>
      <label className="block">審核說明（投稿人可見）<textarea maxLength={400} className={field} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <label className="flex gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>已核對使用依據、去除個資並檢查題幹、答案與解析。</label>
      <button type="button" className={action} disabled={busy||!confirmed||!note.trim()} onClick={()=>void review("approved")}>核准並逐題入庫</button>{" "}
      <button type="button" className={action} disabled={busy||!note.trim()} onClick={()=>void review("rejected")}>退件，不入庫</button>
    </div>:<p>審核紀錄：{selected.review_note}</p>}
  </section>}
 </main>;
}
