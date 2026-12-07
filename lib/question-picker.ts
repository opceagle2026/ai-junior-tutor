export const PICK_TYPES = ["選擇題", "填充題", "計算題", "簡答題"] as const;
export const PICK_GRADES = ["國一", "國二", "國三"] as const;
export const EXAM_SCOPE = "會考範圍（全年級）";
export const ALL_EXAM_UNITS = "全部單元";
export type PickType = (typeof PICK_TYPES)[number];
export type PickFacet = { grade:string; subject:string; unit:string };
export type PickInput = PickFacet & { types:PickType[]; count:number; counts?:Record<PickType,number> };

export function readPick(input: unknown, count: unknown, subjects: readonly string[]): PickInput | null {
 if (typeof input!=="object" || !input || Array.isArray(input)) return null;
 const {grade,subject,unit,types,counts} = input as Record<string,unknown>;
 if (typeof grade!=="string" || !(grade===EXAM_SCOPE || (PICK_GRADES as readonly string[]).includes(grade)) ||
     typeof subject!=="string" || !subjects.includes(subject) ||
     typeof unit!=="string" || !unit.trim() || unit.trim()!==unit || unit.length>120 || /[\x00-\x1f\x7f]/.test(unit) ||
     (unit===ALL_EXAM_UNITS && grade!==EXAM_SCOPE)) return null;
 if(counts!==undefined){
  if(!counts || typeof counts!=="object" || Array.isArray(counts) || types!==undefined ||
      Object.keys(counts).some(k=>!(PICK_TYPES as readonly string[]).includes(k)))return null;
  const normalized={} as Record<PickType,number>;
  for(const t of PICK_TYPES){
    const n=(counts as Record<string,unknown>)[t]??0;
    if(typeof n!=="number" || !Number.isInteger(n) || n<0 || n>30)return null;
    normalized[t]=n;
  }
  const selected=PICK_TYPES.filter(t=>normalized[t]>0);
  const total=selected.reduce((n,t)=>n+normalized[t],0);
  if(total<1 || total>30 || (count!==undefined&&count!==total))return null;
  return {grade,subject,unit,types:selected,count:total,counts:normalized};
 }
 if(!Array.isArray(types) || types.length<1 || types.length>4 || new Set(types).size!==types.length ||
     !types.every(x=>(PICK_TYPES as readonly unknown[]).includes(x)) ||
     typeof count!=="number" || !Number.isInteger(count) || count<types.length || count>30)return null;
 return {grade,subject,unit,types:types as PickType[],count};
}

export function allocation(types:readonly PickType[],count:number) {
 return types.map((type,index)=>[type, Math.floor(count/types.length)+(index<count%types.length?1:0)] as const);
}

export function enforceAllocation<T extends {questionType:string;questionText:string;answer:string;explanation:string}>(questions:T[], targets:ReadonlyArray<readonly [string,number]>) {
 const remaining=new Map(targets), used=new Set<string>();
 const filtered=questions.filter(q=>{
   const n=remaining.get(q.questionType)??0;
   if(n<=0 || typeof q.questionText!=="string" || typeof q.answer!=="string" || typeof q.explanation!=="string" || !q.answer.trim() || !q.explanation.trim())return false;
   const key=questionFingerprint(q.questionText);
   if(!key || used.has(key))return false;
   used.add(key);remaining.set(q.questionType,n-1);
   return true;
 });
 return [...remaining.values()].some(n=>n!==0)?null:filtered;
}

export function targetCounts(pick:PickInput) {
 return pick.counts ? pick.types.map(t=>[t,pick.counts![t]] as const) : allocation(pick.types,pick.count);
}


export const GENERATION_BATCH_SIZE=16;
export function sumCounts(counts:Partial<Record<PickType,number>>){
 const values=PICK_TYPES.map(t=>counts[t]??0);
 const sum=values.reduce((n,v)=>n+v,0);
 return values.every(v=>Number.isSafeInteger(v)&&v>=0)&&Number.isSafeInteger(sum)?sum:null;
}

export function* batchQuestionCounts(request: Partial<Record<PickType,number>>, size=GENERATION_BATCH_SIZE){
 if(!Number.isSafeInteger(size)||size<1||size>30)throw Error("每批題數無效");
 const total=sumCounts(request);
 if(total===null||total<1)throw Error("請填入正整數題數。");
 const remaining=PICK_TYPES.map(t=>request[t]??0);
 let left=total;
 let cursor=0;
 while(left>0){
  const n=Math.min(left,size);
  const batch:Partial<Record<PickType,number>>={};
  for(let i=0;i<n;i++){
   while(remaining[cursor]===0)cursor=(cursor+1)%PICK_TYPES.length;
   const t=PICK_TYPES[cursor];
   batch[t]=(batch[t]??0)+1;
   remaining[cursor]--;
   cursor=(cursor+1)%PICK_TYPES.length;
  }
  left-=n;
  yield {counts:batch,count:n};
 }
}

export function questionFingerprint(stem:string){
 return stem.normalize("NFKC").replace(/\s+/g,"");
}
