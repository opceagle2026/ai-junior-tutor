"use client";

import Link from "next/link";
import { useMemo, useState, type ChangeEvent } from "react";
import snapshot from "@/data/exam-catalog.json";
import { examTypes, rightsTypes, readCatalog, yearLabel } from "@/lib/exam-catalog";

const initial = readCatalog(snapshot);
const trustedHosts = new Set(initial.entries.map((entry) => new URL(entry.url).hostname));
const input = "rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900";

export default function ExamCatalogPage() {
  const [catalog, setCatalog] = useState(initial);
  const [text, setText] = useState("");
  const [year, setYear] = useState("");
  const [school, setSchool] = useState("");
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const years = [...new Set(catalog.entries.flatMap((v) => v.rocYear ? [v.rocYear] : []))].sort((a, b) => b-a);
  const schools = [...new Set(catalog.entries.flatMap((v) => v.school ? [v.school] : []))].sort((a, b) => a.localeCompare(b,"zh-Hant"));
  const subjects = [...new Set(catalog.entries.flatMap((v) => v.subject ? [v.subject] : []))].sort((a, b) => a.localeCompare(b, "zh-Hant"));
  const filtered = useMemo(() => {
    const query = text.trim().normalize("NFKC").toLowerCase();
    return catalog.entries.filter((e) => (!year || String(e.rocYear ?? "unknown") === year) &&
      (!school || (e.school ?? "none") === school) && (!category || e.category === category) && (!subject || (e.subject ?? "none") === subject) &&
      (!query || [e.title,e.school,e.publisher,e.subject,examTypes[e.category],e.memo].join(" ").normalize("NFKC").toLowerCase().includes(query)));
  }, [catalog, text, year, school, category, subject]);
  async function load(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
    if (!file) return;
    try {
      if (file.size > 1_500_000 || !file.name.toLowerCase().endsWith(".json")) throw new Error("請選擇 1.5 MB 以內的索引 JSON 快照。");
      const next = readCatalog(JSON.parse(await file.text()), trustedHosts);
      setCatalog(next); setSchool(""); setYear(""); setCategory(""); setSubject(""); setText("");
      setStatus(`已載入 ${next.entries.length} 筆來源。僅在目前分頁檢視，未上傳。`);
    } catch (e) {
      setStatus(e instanceof SyntaxError ? "不是有效的 JSON 快照；原清單不變。" : e instanceof Error ? e.message : "載入失敗。");
    }
  }
  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 text-slate-900">
      <Link href="/admin" className="font-bold text-sky-800 underline">← 返回管理後台</Link>
      <header className="space-y-2">
        <p className="text-sm font-bold text-sky-800">AI 國中家教題庫｜管理後台</p>
        <h1 className="text-3xl font-black">國中試題蒐整中心</h1>
        <p>查找台灣國中段考、會考模擬考、108 課綱正式會考與自學試題來源。</p>
        <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm">目前是來源索引，不是已匯入的題庫。未驗證授權、年份、來源或科目的項目不會自動發布給學生。</p>
      </header>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4" aria-label="篩選與快照">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="grid gap-1">關鍵字<input className={input} value={text} onChange={(e)=>setText(e.target.value)} placeholder="試題名稱、學校或單位" /></label>
          <label className="grid gap-1">民國年份或學年度<select className={input} value={year} onChange={(e)=>setYear(e.target.value)}><option value="">全部</option>{years.map((x)=><option key={x}>{x}</option>)}<option value="unknown">年份未核實</option></select></label>
          <label className="grid gap-1">學校<select className={input} value={school} onChange={(e)=>setSchool(e.target.value)}><option value="">全部</option>{schools.map((x)=><option key={x}>{x}</option>)}<option value="none">不適用或未核實</option></select></label>
          <label className="grid gap-1">考試種類<select className={input} value={category} onChange={(e)=>setCategory(e.target.value)}><option value="">全部</option>{Object.entries(examTypes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label className="grid gap-1">科目<select className={input} value={subject} onChange={(e)=>setSubject(e.target.value)}><option value="">全部</option>{subjects.map((x)=><option key={x}>{x}</option>)}<option value="none">綜合目錄或未核實</option></select></label>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="grid gap-1">載入 N95 索引快照（不會上傳）<input className={input} type="file" accept=".json,application/json" onChange={load}/></label>
          <button className={input} type="button" onClick={()=>{setCatalog(initial);setSchool("");setYear("");setCategory("");setSubject("");setText("");setStatus("已還原內建索引。");}}>還原內建索引</button>
        </div>
        {status && <p role="status">{status}</p>}
      </section>
      <section aria-label="試題來源索引">
        <p className="mb-3 text-sm" aria-live="polite">顯示 {filtered.length}／{catalog.entries.length} 筆來源。索引整理：{catalog.generatedAt.slice(0,16).replace("T"," ")}（台北）</p>
        {!filtered.length && <p>沒有符合的來源，試試調整篩選條件。</p>}
        <ul className="grid gap-3 lg:grid-cols-2">
          {filtered.map((e)=>(
            <li key={e.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-bold text-sky-900">{examTypes[e.category]}｜{yearLabel(e)}{e.subject && `｜${e.subject}`}</p>
              <h2 className="font-bold">{e.title}</h2>
              <p className="text-sm">學校：{e.school ?? "不適用或未核實"}<br/>出處：{e.publisher}</p>
              <p className="text-sm text-slate-700">{rightsTypes[e.rights]}。{e.memo}</p>
              <a href={e.url} target="_blank" rel="noopener noreferrer" className="inline-block font-bold text-sky-800 underline" aria-label={`查看來源：${e.title}（另開分頁）`}>查看原始來源 ↗</a>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
