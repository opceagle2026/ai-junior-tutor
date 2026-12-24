"use client";

import Link from "next/link";
import { getExamQuestionDisplay } from "@/lib/exam-origin-badge";
import { useEffect, useMemo, useRef, useState } from "react";
import { countLabels, getLearningTags } from "@/lib/question-labels";
import { fetchQuestions, type QuestionItem } from "@/lib/questions";
import { ALL_EXAM_UNITS, batchQuestionCounts, EXAM_SCOPE, GENERATION_BATCH_SIZE, PICK_GRADES, PICK_TYPES, sumCounts, type PickFacet, type PickType } from "@/lib/question-picker";
import { SUPPORTED_SUBJECTS } from "@/types/subjects";

const SUBJECT_FILTERS = ["全部科目", ...SUPPORTED_SUBJECTS] as const;
const GRADE_FILTERS = ["全部年級", "國一", "國二", "國三"] as const;

const NO_TAG = "__untagged__";

type SubjectFilter = (typeof SUBJECT_FILTERS)[number];
type GradeFilter = (typeof GRADE_FILTERS)[number];

function getQuestionTypeStyle(questionType: string) {
  if (questionType === "選擇題") {
    return "bg-blue-100 text-blue-700";
  }

  if (questionType === "填充題") {
    return "bg-violet-100 text-violet-700";
  }

  if (questionType === "計算題") {
    return "bg-amber-100 text-amber-700";
  }

  if (questionType === "簡答題") {
    return "bg-emerald-100 text-emerald-700";
  }

  return "bg-slate-100 text-slate-700";
}

export default function QuestionsPage() {
  const [facets,setFacets]=useState<PickFacet[]>([]);
  const [pickGrade,setPickGrade]=useState("");
  const [pickSubject,setPickSubject]=useState("");
  const [pickUnit,setPickUnit]=useState("");
  const [counts,setCounts]=useState<Record<PickType,string>>({"選擇題":"10","填充題":"0","計算題":"0","簡答題":"0"});
  const [pickTypes,setPickTypes]=useState<PickType[]>(["選擇題"]);
  const requestedCounts=Object.fromEntries(pickTypes.map(t=>[t,Number(counts[t])])) as Partial<Record<PickType,number>>;
  const questionCount=sumCounts(requestedCounts);
  const validCounts=questionCount!==null&&questionCount>0&&pickTypes.every(t=>/^[0-9]+$/.test(counts[t])&&Number.isSafeInteger(Number(counts[t]))&&Number(counts[t])>=1);
  const stopAfterBatch=useRef(false);
  const generationBusy=useRef(false);
  const [stopping,setStopping]=useState(false);
  const [batchProgress,setBatchProgress]=useState("");
  const [pickerState,setPickerState]=useState("載入選題條件…");
  const subjects=[...new Set(facets.filter(x=>pickGrade===EXAM_SCOPE||x.grade===pickGrade).map(x=>x.subject))];
  const units=[...new Set(facets.filter(x=>(pickGrade===EXAM_SCOPE||x.grade===pickGrade)&&x.subject===pickSubject).map(x=>x.unit))].sort((a,b)=>a.localeCompare(b,"zh-Hant"));
  const pickGrades=PICK_GRADES.filter(g=>facets.some(x=>x.grade===g));
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(true);
  const [message, setMessage] = useState("");

  const [deletingQuestionId, setDeletingQuestionId] = useState<string | null>(
    null,
  );

  const [subjectFilter, setSubjectFilter] =
    useState<SubjectFilter>("全部科目");
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>("全部年級");
  const [unitFilter, setUnitFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");

  const scopedQuestions = useMemo(() => {
    return questions.filter((question) => {
      const matchesSubject =
        subjectFilter === "全部科目" || question.subject === subjectFilter;

      const matchesGrade =
        gradeFilter === "全部年級" || question.grade === gradeFilter;

      return matchesSubject && matchesGrade;
    });
  }, [questions, subjectFilter, gradeFilter]);
  const unitOptions = useMemo(
    () =>
      countLabels(
        scopedQuestions.map((question) => question.unit).filter(Boolean),
      ).sort((a, b) => a[0].localeCompare(b[0], "zh-Hant")),
    [scopedQuestions],
  );
  const unitQuestions = useMemo(
    () =>
      scopedQuestions.filter(
        (question) => !unitFilter || question.unit === unitFilter,
      ),
    [scopedQuestions, unitFilter],
  );
  const tagOptions = useMemo(
    () => countLabels(unitQuestions.flatMap(getLearningTags)),
    [unitQuestions],
  );
  const untaggedCount = unitQuestions.filter(
    (question) => getLearningTags(question).length === 0,
  ).length;
  const filteredQuestions = useMemo(
    () =>
      unitQuestions.filter((question) => {
        if (!tagFilter) return true;
        const tags = getLearningTags(question);
        return tagFilter === NO_TAG
          ? tags.length === 0
          : tags.includes(tagFilter);
      }),
    [unitQuestions, tagFilter],
  );

  async function loadQuestions() {
    setIsLoadingQuestions(true);

    try {
      const data = await fetchQuestions();
      setQuestions(data);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "載入題庫失敗");
    } finally {
      setIsLoadingQuestions(false);
    }
  }

  useEffect(() => {
    const controller=new AbortController();
    void fetchQuestions().then(data=>{if(!controller.signal.aborted)setQuestions(data);})
      .catch(()=>{if(!controller.signal.aborted)setMessage("載入題庫失敗");})
      .finally(()=>{if(!controller.signal.aborted)setIsLoadingQuestions(false);});
    void fetch("/api/generate-questions",{signal:controller.signal})
      .then(async response=>{
        if(!response.ok)throw Error();
        const {facets}=await response.json();
        if(!Array.isArray(facets))throw Error();
        setFacets(facets);
        setPickerState(facets.length?"":"目前沒有可出題的組合。");
      }).catch(()=>{if(!controller.signal.aborted)setPickerState("暫時無法載入選題條件，請重新整理頁面。");});
    return ()=>controller.abort();
  }, []);

  async function handleGenerate() {
    if (!pickUnit || !pickGrade || !pickSubject || !validCounts || !questionCount || generationBusy.current) return;
    generationBusy.current=true;
    stopAfterBatch.current=false;
    setStopping(false);
    setIsGenerating(true);
    setMessage("");
    setBatchProgress(`已完成 0／${questionCount} 題。`);
    const plan={...requestedCounts};
    let completed=0;
    let batchNo=0;
    let uncertain=false;
    try {
      for(const batch of batchQuestionCounts(plan)){
        if(stopAfterBatch.current)break;
        batchNo++;
        uncertain=true;
        const response=await fetch("/api/generate-questions",{
          method:"POST", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({filters:{grade:pickGrade,subject:pickSubject,unit:pickUnit,counts:batch.counts},count:batch.count}),
        });
        const result=await response.json();
        uncertain=!response.ok&&response.status>=500;
        if(!response.ok)throw Error(result.error || "本批出題失敗。");
        if(result.count!==batch.count){uncertain=true;throw Error("回傳題數與預期不符。");}
        uncertain=false;
        completed+=result.count;
        setBatchProgress(`已完成 ${completed}／${questionCount} 題。`);
      }
      setMessage(completed===questionCount?`成功建立 ${completed} 題。`:`已停止，保留已完成的 ${completed} 題。`);
    } catch(error){
      const why=error instanceof Error?error.message:"出題暫停。";
      setMessage(`第 ${batchNo} 批中止，已確認完成 ${completed}／${questionCount} 題。${why}${uncertain?"本批結果尚未確認，請刷新題庫後再重試。":""}`);
    } finally {
      generationBusy.current=false;
      setIsGenerating(false);setStopping(false);
      if(completed||uncertain) await loadQuestions();
    }
  }

  async function handleDeleteQuestion(question: QuestionItem) {
    if (deletingQuestionId !== null || isGenerating || isLoadingQuestions) {
      return;
    }

    const confirmed = window.confirm(
      `確定要刪除這一題嗎？\n\n題目：${question.question_text.slice(
        0,
        80,
      )}${question.question_text.length > 80 ? "..." : ""}\n\n這會一起刪除該題的錯題紀錄，且無法復原。`,
    );

    if (!confirmed) {
      return;
    }

    setDeletingQuestionId(question.id);
    setMessage("");

    try {
      const response = await fetch("/api/delete-question", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          questionId: question.id,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "刪除題目失敗");
      }

      setQuestions((prev) =>
        prev.filter((item) => item.id !== question.id),
      );

      setMessage("已刪除題目與相關錯題紀錄。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "刪除題目失敗");
    } finally {
      setDeletingQuestionId(null);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-gradient-to-br from-slate-50 via-indigo-50 to-sky-50 px-6 py-10 text-slate-900 sm:py-16">
      <div
        className="pointer-events-none absolute left-[-8rem] top-[-8rem] h-80 w-80 rounded-full bg-sky-300/25 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute right-[-8rem] top-32 h-96 w-96 rounded-full bg-violet-300/25 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute bottom-[-10rem] left-1/3 h-96 w-96 rounded-full bg-emerald-200/30 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative mx-auto flex w-full max-w-5xl flex-col gap-8">
        <section className="overflow-hidden rounded-[2rem] border border-white/70 bg-white/85 p-6 shadow-sm backdrop-blur sm:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <Link
              href="/"
              className="inline-flex w-fit items-center rounded-full border border-blue-100 bg-white px-4 py-2 text-sm font-semibold text-blue-700 shadow-sm hover:bg-blue-50"
            >
              ← 返回首頁
            </Link>

            <div className="flex flex-wrap gap-2">
              <Link
                href="/admin/sources"
                className="inline-flex w-fit items-center rounded-full border border-blue-100 bg-white px-4 py-2 text-sm font-bold text-blue-700 shadow-sm hover:bg-blue-50"
              >
                教材管理
              </Link>

              <Link
                href="/admin/ai-analysis"
                className="inline-flex w-fit items-center rounded-full bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:from-blue-700 hover:to-violet-700"
              >
                AI 分析狀態 →
              </Link>
            </div>
          </div>

          <div className="mt-8 grid gap-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
            <div>
              <div className="inline-flex w-fit items-center gap-2 rounded-full bg-violet-100 px-4 py-2 text-sm font-bold text-violet-700">
                <span aria-hidden="true">📝</span>
                後台題庫管理
              </div>

              <h1 className="mt-4 text-4xl font-black tracking-tight text-slate-950 sm:text-5xl">
                管理 AI 產生的題目
              </h1>

              <p className="mt-4 max-w-2xl text-base leading-8 text-slate-600">
                從 AI 已分析完成的教材自動建立題庫，並依科目與年級檢視、篩選與刪除題目。
              </p>
            </div>

            <div className="rounded-3xl bg-gradient-to-br from-violet-600 via-blue-600 to-indigo-700 p-6 text-white shadow-lg">
              <p className="text-sm font-semibold text-white/80">
                目前題庫
              </p>
              <p className="mt-2 text-4xl font-black">
                {questions.length}
                <span className="ml-1 text-lg font-bold text-white/80">
                  題
                </span>
              </p>
              <p className="mt-3 text-sm leading-6 text-white/85">
                目前顯示 {filteredQuestions.length} 題。
              </p>
            </div>
          </div>
        </section>

        {message && (
          <div className="rounded-2xl border border-blue-100 bg-white/90 px-4 py-3 text-sm leading-6 text-blue-800 shadow-sm backdrop-blur">
            {message}
          </div>
        )}

        <section className="overflow-hidden rounded-[2rem] border border-white/70 bg-white/85 shadow-sm backdrop-blur">
          <div
            className="h-2 bg-gradient-to-r from-violet-500 via-blue-500 to-sky-500"
            aria-hidden="true"
          />

          <div className="p-6 sm:p-8">
            <div className="flex flex-col gap-2">
              <div className="inline-flex w-fit items-center gap-2 rounded-full bg-blue-100 px-4 py-2 text-sm font-bold text-blue-700">
                <span aria-hidden="true">🤖</span>
                AI 出題
              </div>

              <h2 className="text-2xl font-black tracking-tight text-slate-900">
                設定 AI 出題
              </h2>

              <p className="text-sm leading-6 text-slate-600">
                選擇出題條件；較多題目會分批處理。
              </p>
            </div>

            <div className="mt-5 grid gap-4 rounded-3xl border border-slate-100 bg-slate-50/80 p-5">
              {pickerState && <p role="status" className="text-sm text-slate-600">{pickerState}</p>}
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1 text-sm font-bold">年級
                  <select value={pickGrade} onChange={e=>{setPickGrade(e.target.value);setPickSubject("");setPickUnit("");}} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                    <option value="">請選年級</option><option>{EXAM_SCOPE}</option>{pickGrades.map(g=><option key={g}>{g}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-bold">科目
                  <select value={pickSubject} disabled={!pickGrade} onChange={e=>{setPickSubject(e.target.value);setPickUnit("");}} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                    <option value="">請選科目</option>{subjects.map(v=><option key={v}>{v}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-bold">單元
                  <select value={pickUnit} disabled={!pickSubject} onChange={e=>setPickUnit(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                    <option value="">請選單元</option>{pickGrade===EXAM_SCOPE&&<option>{ALL_EXAM_UNITS}</option>}{units.map(v=><option key={v}>{v}</option>)}
                  </select>
                </label>
              </div>
              <fieldset>
                <legend className="mb-2 text-sm font-bold">題型與題數（可複選）</legend>
                <div className="grid gap-2 sm:grid-cols-2">{PICK_TYPES.map(v=><div key={v} className="flex items-center gap-2 text-sm">
                  <label className="flex min-w-[5.2rem] items-center gap-2">
                    <input type="checkbox" checked={pickTypes.includes(v)} onChange={e=>{
                      const checked=e.currentTarget.checked;
                      setPickTypes(previous=>checked?[...previous,v]:previous.filter(x=>x!==v));
                      setCounts(previous=>({...previous,[v]:checked?"1":"0"}));
                    }}/>{v}
                  </label>
                  <input aria-label={v+"題數"} type="number" min={pickTypes.includes(v)?1:0} step={1} value={counts[v]}
                    disabled={!pickTypes.includes(v)} onChange={e=>{const value=e.currentTarget.value;setCounts(previous=>({...previous,[v]:value}));}}
                    className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 disabled:bg-slate-100"/>
                  <span aria-hidden="true">題</span>
                </div>)}</div>
                <p className="mt-2 text-sm text-slate-600" aria-live="polite">合計 {questionCount??0} 題。{questionCount!==null&&questionCount>GENERATION_BATCH_SIZE&&" 系統會分批出題；請保持本頁開啟。"}{!validCounts&&" 已勾選的題型至少填 1 題。"}</p>
              </fieldset>

              <div className="grid gap-4">
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={!pickUnit || !validCounts || isGenerating}
                    className="rounded-full bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-3 font-bold text-white shadow-sm hover:from-blue-700 hover:to-violet-700 disabled:from-slate-300 disabled:to-slate-300"
                  >
                    {isGenerating ? "AI 出題中..." : "產生題目"}
                  </button>
                  {isGenerating&&<button type="button" disabled={stopping} onClick={()=>{stopAfterBatch.current=true;setStopping(true);}}
                    className="rounded-full border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 disabled:opacity-50">
                    {stopping?"本批完成後停止…":"完成本批後停止"}
                  </button>}
                  {batchProgress&&<p className="self-center text-sm text-slate-600" role="status">{batchProgress}</p>}

                  <button
                    type="button"
                    onClick={loadQuestions}
                    disabled={isLoadingQuestions || deletingQuestionId !== null}
                    className="rounded-full border border-slate-200 bg-white px-5 py-3 font-bold text-slate-700 shadow-sm hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    重新整理題庫
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-[2rem] border border-white/70 bg-white/90 shadow-sm backdrop-blur">
          <div
            className="h-2 bg-gradient-to-r from-slate-500 via-slate-600 to-slate-700"
            aria-hidden="true"
          />

          <div className="p-6 sm:p-8">
            <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm font-bold text-slate-500">題目列表</p>
                <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
                  已建立題目
                </h2>
                <p className="mt-1 text-sm leading-6 text-slate-500">
                  目前顯示 {filteredQuestions.length} / 全部 {questions.length} 題
                </p>
              </div>
            </div>

            {questions.length > 0 && (
              <div className="mb-5 grid gap-4 rounded-3xl border border-slate-100 bg-slate-50/80 p-5 sm:grid-cols-2">
                <label className="flex flex-col gap-2">
                  <span className="text-sm font-bold text-slate-700">
                    科目
                  </span>
                  <select
                    value={subjectFilter}
                    onChange={(event) => {
                      setSubjectFilter(event.target.value as SubjectFilter);
                      setUnitFilter("");
                      setTagFilter("");
                    }}
                    className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm outline-none focus:border-blue-300 focus:ring-4 focus:ring-blue-100"
                  >
                    {SUBJECT_FILTERS.map((subject) => (
                      <option key={subject} value={subject}>
                        {subject}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-2">
                  <span className="text-sm font-bold text-slate-700">
                    年級
                  </span>
                  <select
                    value={gradeFilter}
                    onChange={(event) => {
                      setGradeFilter(event.target.value as GradeFilter);
                      setUnitFilter("");
                      setTagFilter("");
                    }}
                    className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm outline-none focus:border-blue-300 focus:ring-4 focus:ring-blue-100"
                  >
                    {GRADE_FILTERS.map((grade) => (
                      <option key={grade} value={grade}>
                        {grade}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex min-w-0 flex-col gap-2">
                  <span className="text-sm font-bold text-slate-700">
                    單元
                  </span>
                  <select
                    value={unitFilter}
                    onChange={(event) => {
                      setUnitFilter(event.target.value);
                      setTagFilter("");
                    }}
                    className="w-full min-w-0 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm outline-none focus:border-blue-300 focus:ring-4 focus:ring-blue-100"
                  >
                    <option value="">全部單元</option>
                    {unitOptions.map(([label, count]) => (
                      <option key={label} value={label}>
                        {label}（{count} 題）
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex min-w-0 flex-col gap-2">
                  <span className="text-sm font-bold text-slate-700">
                    標籤
                  </span>
                  <select
                    value={tagFilter}
                    onChange={(event) => setTagFilter(event.target.value)}
                    className="w-full min-w-0 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm outline-none focus:border-blue-300 focus:ring-4 focus:ring-blue-100"
                  >
                    <option value="">全部標籤</option>
                    {untaggedCount > 0 && (
                      <option value={NO_TAG}>
                        未標注標籤（{untaggedCount} 題）
                      </option>
                    )}
                    {tagOptions.map(([label, count]) => (
                      <option key={label} value={label}>
                        {label}（{count} 題）
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {isLoadingQuestions ? (
              <div className="rounded-3xl border border-slate-100 bg-slate-50/80 p-6 text-slate-500">
                載入題庫中...
              </div>
            ) : questions.length === 0 ? (
              <div className="rounded-3xl border border-slate-100 bg-slate-50/80 p-6 text-slate-500">
                尚未建立題目。請先設定上方條件並出題。
              </div>
            ) : filteredQuestions.length === 0 ? (
              <div className="rounded-3xl border border-slate-100 bg-slate-50/80 p-6 text-slate-500">
                目前沒有符合篩選條件的題目。
              </div>
            ) : (
              <div className="space-y-4">
                {filteredQuestions.map((question, index) => {
                  const isDeleting = deletingQuestionId === question.id;
                  const display = getExamQuestionDisplay(question);
                  const questionTypeStyle = getQuestionTypeStyle(
                    question.question_type,
                  );

                  return (
                    <article
                      key={question.id}
                      className="overflow-hidden rounded-3xl border border-slate-100 bg-slate-50/80 shadow-sm"
                    >
                      <div
                        className="h-1.5 bg-gradient-to-r from-blue-500 via-violet-500 to-sky-500"
                        aria-hidden="true"
                      />

                      <div className="p-5">
                        <div className="mb-3 flex flex-wrap gap-2 text-xs">
                          <span className="rounded-full bg-blue-100 px-3 py-1 font-bold text-blue-700">
                            #{filteredQuestions.length - index}
                          </span>
                          <span className="rounded-full bg-violet-100 px-3 py-1 font-medium text-violet-700">
                            {question.subject}
                          </span>
                          <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
                            {question.grade}
                          </span>
                          <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
                            {question.unit}
                          </span>
                          <span
                            className={`rounded-full px-3 py-1 font-bold ${questionTypeStyle}`}
                          >
                            {question.question_type}
                          </span>
                          <span className="rounded-full bg-emerald-100 px-3 py-1 font-medium text-emerald-700">
                            {question.difficulty}
                          </span>
                          {display.label && (
                            <span className="rounded-full bg-amber-100 px-3 py-1 font-medium text-amber-900">
                              {display.label}
                            </span>
                          )}
                          {getLearningTags(question).length === 0 && (
                            <span className="rounded-full bg-red-50 px-3 py-1 font-medium text-red-700">
                              未標注標籤
                            </span>
                          )}
                          {getLearningTags(question).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-rose-50 px-3 py-1 font-medium text-rose-700"
                            >
                              # {tag}
                            </span>
                          ))}
                        </div>

                        <p className="whitespace-pre-wrap text-base font-bold leading-7 text-slate-900">
                          {display.text}
                        </p>

                        {Array.isArray(question.options) &&
                          question.options.length > 0 && (
                            <ul className="mt-4 space-y-2 text-sm text-slate-700">
                              {question.options.map((option, optionIndex) => (
                                <li
                                  key={`${question.id}-${optionIndex}`}
                                  className="rounded-2xl bg-white px-4 py-3 shadow-sm"
                                >
                                  {option}
                                </li>
                              ))}
                            </ul>
                          )}

                        <div className="mt-4 grid gap-3 border-t border-slate-200 pt-4 text-sm sm:grid-cols-2">
                          <div className="rounded-2xl bg-white p-4 shadow-sm">
                            <p className="font-black text-emerald-700">答案</p>
                            <p className="mt-2 whitespace-pre-wrap leading-7 text-slate-600">
                              {question.answer}
                            </p>
                          </div>

                          <div className="rounded-2xl bg-white p-4 shadow-sm">
                            <p className="font-black text-slate-700">詳解</p>
                            <p className="mt-2 whitespace-pre-wrap leading-7 text-slate-600">
                              {question.explanation}
                            </p>
                          </div>
                        </div>

                        {question.knowledge_point && (
                          <p className="mt-3 rounded-2xl bg-white px-4 py-3 text-xs font-medium leading-5 text-slate-500 shadow-sm">
                            知識點：{question.knowledge_point}
                          </p>
                        )}

                        <div className="mt-4 border-t border-slate-200 pt-4">
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(question)}
                            disabled={
                              isDeleting ||
                              deletingQuestionId !== null ||
                              isGenerating ||
                              isLoadingQuestions
                            }
                            className="rounded-full border border-red-200 bg-white px-4 py-2 text-sm font-bold text-red-700 shadow-sm hover:bg-red-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
                          >
                            {isDeleting ? "刪除中…" : "刪除題目"}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
