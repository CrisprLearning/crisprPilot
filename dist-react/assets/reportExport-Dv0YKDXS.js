import{e as u}from"./html-Bspkrxok.js";import{f as x,g as y,d as w}from"./money-Da5piqNf.js";import{f as $}from"./instituteTime-BY2b_tuj.js";const b=(o,t)=>!!o?.money&&typeof t=="number";function g(o){let t=String(o??"");return typeof o=="string"&&/^[=+\-@\t\r]/.test(t)&&!/^-?\d+(\.\d+)?$/.test(t)&&(t=`'${t}`),/[",\n]/.test(t)?`"${t.replace(/"/g,'""')}"`:t}function k(o){return String(o||"report").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"")||"report"}function C(o,{meta:t=[],columns:a,rows:c}){const i=a.some(r=>r.money),h=[...t.map(([r,s])=>[r,s].map(g).join(",")),...i?[g(y(a.find(r=>r.money)?.currency))]:[],...t.length||i?[""]:[],a.map(r=>g(r.label)).join(","),...c.map(r=>r.map((s,d)=>g(b(a[d],s)?w(s,{currency:a[d].currency}):s)).join(","))],e=URL.createObjectURL(new Blob(["\uFEFF",h.join(`
`)],{type:"text/csv;charset=utf-8"})),l=document.createElement("a");l.href=e,l.download=o,l.click(),URL.revokeObjectURL(e)}function L({title:o,documentTitle:t,meta:a=[],highlights:c=[],columns:i,rows:h}){const e=u,l=n=>i[n].numeric?"num":"",r=i.map((n,p)=>`<th class="${l(p)}">${e(n.label)}</th>`).join(""),s=h.map(n=>`<tr>${n.map((p,f)=>`<td class="${l(f)}">${e(b(i[f],p)?x(p,{currency:i[f].currency}):p??"")}</td>`).join("")}</tr>`).join(""),d=`<!doctype html><html><head><meta charset="utf-8"><title>${e(t||o)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #16353c; margin: 28px; }
  h2 { margin: 0 0 2px; }
  .brand { color: #59757b; font-size: 12px; margin: 0 0 14px; }
  .meta { font-size: 13px; margin: 0 0 4px; }
  .meta strong { display: inline-block; min-width: 110px; }
  .highlights { display: flex; flex-wrap: wrap; gap: 12px; margin: 16px 0; }
  .highlight { border: 1px solid #d7e5e8; border-radius: 8px; padding: 10px 16px; }
  .highlight small { display: block; color: #59757b; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  .highlight strong { font-size: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-top: 6px; }
  th, td { border: 1px solid #d7e5e8; padding: 6px 8px; text-align: left; }
  thead th { background: #006073; color: #fff; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  .footer { margin-top: 18px; font-size: 11px; color: #59757b; }
  @media print { body { margin: 10mm; } thead { display: table-header-group; } }
</style></head><body>
  <h2>${e(o)}</h2>
  <p class="brand">Crispr Pilot · Educational Platform · www.crisprlearning.com</p>
  ${a.map(([n,p])=>`<p class="meta"><strong>${e(n)}:</strong> ${e(p)}</p>`).join("")}
  ${c.length?`<div class="highlights">${c.map(n=>`<div class="highlight"><small>${e(n.label)}</small><strong>${e(n.value)}</strong></div>`).join("")}</div>`:""}
  <table><thead><tr>${r}</tr></thead><tbody>${s}</tbody></table>
  <p class="footer">Generated on ${e($(Date.now()))}. Computer-generated report, no signature required.</p>
  <script>window.onload = function () { window.print(); };<\/script>
</body></html>`,m=window.open("","_blank");return m?(m.document.open(),m.document.write(d),m.document.close(),!0):!1}export{C as d,k as f,L as p};
