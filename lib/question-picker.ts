export const PICK_TYPES = ["選擇題", "填充題", "計算題", "簡答題"] as const;
export const PICK_GRADES = ["國一", "國二", "國三"] as const;
export type PickType = (typeof PICK_TYPES)[number];
export type PickFacet = { grade:string; subject:string; unit:string };
export type PickInput = PickFacet & { types:PickType[]; count:number };

export function readPick(input: unknown, count: unknown, subjects: readonly string[]): PickInput | null {
 if (typeof input!=="object" || !input || Array.isArray(input)) return null;
 const {grade,subject,unit,types} = input as Record<string,unknown>;
 if (typeof grade!=="string" || !(PICK_GRADES as readonly string[]).includes(grade) ||
     typeof subject!=="string" || !subjects.includes(subject) ||
     typeof unit!=="string" || !unit.trim() || unit.trim()!==unit || unit.length>120 || /[\x00-\x1f\x7f]/.test(unit) ||
     !Array.isArray(types) || types.length<1 || types.length>4 || new Set(types).size!==types.length ||
     !types.every(x=>(PICK_TYPES as readonly unknown[]).includes(x)) ||
     typeof count!=="number" || !Number.isInteger(count) || count<types.length || count>30) return null;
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
   const key=q.questionText.normalize("NFKC").replace(/\s+/g,"");
   if(!key || used.has(key))return false;
   used.add(key);remaining.set(q.questionType,n-1);
   return true;
 });
 return [...remaining.values()].some(n=>n!==0)?null:filtered;
}
