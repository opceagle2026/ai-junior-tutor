export type RemediationInput={subject:string;unit?:string|null;knowledge_point?:string|null;question_text?:string|null};
type Family="math"|"science";
export type RemediationLink={provider:"均一教育平台"|"LIS 情境科學教材";title:string;url:string};
type Rule=RemediationLink&{family:Family;terms:readonly string[]};

function junyi(title:string,path:string,...terms:string[]):Rule {
 return {family:"math",provider:"均一教育平台",title,url:"https://www.junyiacademy.org/topics/"+path,terms};
}
function lis(title:string,id:number,...terms:string[]):Rule {
 return {family:"science",provider:"LIS 情境科學教材",title,url:"https://lis.org.tw/posts/"+id,terms};
}

// Fixed links to provider pages. No question, score, student ID or search phrase leaves the site.
const rules:readonly Rule[]=[
 junyi("一元一次方程式","masc-juni-ma-g7-3","一元一次方程式","一元一次式"),
 junyi("二元一次聯立方程式","mjaey7b","二元一次聯立方程式","聯立方程式","代入消去","加減消去"),
 junyi("二次函數及其圖形","teacherpreneur-001-9b-01","二次函數","拋物線"),
 junyi("函數與函數圖形","k-m8b-c02-1","函數與函數圖形","函數圖形","函數"),
 junyi("機率","mjdjt9d","機率","等可能","樣本空間"),
 junyi("畢氏定理","j-m8a-diff-basic-ch2-3","畢氏定理","勾股定理"),
 junyi("比例線段與相似形","masc-juni-ma-g9-1","比例線段","相似形","相似三角形"),
 junyi("等差數列","mjnsl8a","等差數列","等差級數","首項與公差"),
 junyi("比例式","mjnbl7a","比例式","正比","反比"),
 lis("電流磁效應",127,"電流磁效應","電磁作用","電與磁","通電導線","磁針偏轉"),
 lis("安培右手定則",128,"右手定則","安培右手","右手螺旋"),
 lis("電磁感應與馬達",129,"電磁感應","馬達原理","電動馬達"),
 lis("電荷與靜電",340,"靜電","同性電相斥","異性電相吸"),
 lis("海底擴張與板塊",43,"海底擴張","中洋脊","板塊張裂","板塊構造","板塊運動"),
 lis("地震與彈性回跳",44,"彈性回跳","斷層位移","斷層移動"),
 lis("顯隱性與孟德爾遺傳",3,"孟德爾","顯性遺傳","隱性遺傳","顯隱性","遺傳因子"),
 lis("酸鹼與指示劑",74,"酸鹼指示劑","酸鹼中和","酸鹼反應","酸鹼性"),
];

const norm=(s:string|null|undefined)=>(s??"").normalize("NFKC").replace(/\s+/gu,"").trim();
const science=new Set(["自然","自然科","自然科學","理化","生物","地球科學","地科","物理","化學"]);
export function getRemediationLinks(q:RemediationInput):RemediationLink[]{
 const subject=norm(q.subject), family=subject==="數學"?"math":science.has(subject)?"science":null;
 if(!family)return [];
 const fields=[norm(q.knowledge_point),norm(q.question_text).slice(0,4000),norm(q.unit)];
 for(const [index,text] of fields.entries()){
  if(!text)continue;
  const hits=rules.filter(r=>r.family===family).flatMap(rule=>rule.terms
      .map(term=>({term,rule})).filter(x=>index===2?text===x.term:text.includes(x.term)));
  hits.sort((a,b)=>b.term.length-a.term.length);
  if(hits.length){
   const {provider,title,url}=hits[0].rule;
   return [{provider,title,url}];
  }
 }
 return [];
}
