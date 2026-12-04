export type NameLabel = { korean: string; english: string; selected: boolean };
const escapeHtml = (s:string) => s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function studentNamePrintHtml(rows:NameLabel[]) {
  const labels=rows.filter(r=>r.selected&&(r.korean.trim()||r.english.trim()));
  const pages=[];
  for(let i=0;i<labels.length;i+=3){
    const group=labels.slice(i,i+3);
    pages.push(`<section class="page">${group.map(r=>`<div class="label"><span>${escapeHtml([r.english.trim(),r.korean.trim()].filter(Boolean).join('  '))}</span></div>`).join('')}${'<div class="label blank"></div>'.repeat(3-group.length)}</section>`);
  }
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>입학생 이름표</title><style>
  *{box-sizing:border-box}body{margin:0;background:#e8ebf0;font-family:Arial,"Malgun Gothic",sans-serif;color:#000}.page{width:277mm;height:190mm;margin:16px auto;background:white;display:grid;grid-template-rows:repeat(3,1fr);padding:0;break-after:page;page-break-after:always}.page:last-child{break-after:auto;page-break-after:auto}.label{display:flex;align-items:center;justify-content:center;padding:0 8mm;border-bottom:1px dashed #aaa;overflow:hidden}.label:last-child{border:0}.label span{display:block;white-space:pre;font-size:52pt;font-weight:900;line-height:1.2;letter-spacing:-.02em}.blank{visibility:hidden}@page{size:A4 landscape;margin:10mm}@media print{body{background:white}.page{margin:0;box-shadow:none}}
  </style></head><body>${pages.join('')}<script>
  function fit(){document.querySelectorAll('.label span').forEach(function(el){el.style.fontSize='52pt';var available=el.parentElement.clientWidth-parseFloat(getComputedStyle(el.parentElement).paddingLeft)*2;var width=el.getBoundingClientRect().width;if(width>available)el.style.fontSize=(52*available/width)+'pt';});}
  document.fonts.ready.then(fit);window.addEventListener('beforeprint',fit);window.addEventListener('resize',fit);
  </script></body></html>`;
}
