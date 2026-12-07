import { getRemediationLinks, type RemediationInput } from "@/lib/remediation-links";

export function RemediationLinks({question}:{question:RemediationInput}){
  const links=getRemediationLinks(question);
  if(!links.length)return null;
  return <aside className="mt-3 rounded-2xl border border-indigo-100 bg-indigo-50/70 px-4 py-3" aria-label="這個觀念去哪裡補">
    <h3 className="text-sm font-bold text-indigo-900">這個觀念去哪裡補</h3>
    <ul className="mt-1 space-y-1">{links.map(link=>
      <li key={link.url}>
        <a href={link.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
           className="break-words text-sm font-semibold text-indigo-800 underline underline-offset-2 hover:text-indigo-950">
          {link.provider}｜{link.title}（另開分頁）
        </a>
      </li>)}</ul>
  </aside>;
}
