export function studentCalendarMeta(s:{age:string;academyWeeks:string;academyStart:string;academyEnd:string}){
 const age=String(s.age||'').trim();
 let years=age.match(/^(\d{1,2})(?:\s*(?:세|살|y))?$/i)?.[1]||'';
 if(/^\d{4}-\d{2}-\d{2}$/.test(age)&&s.academyStart){
  const born=new Date(age+'T00:00:00Z'),start=new Date(s.academyStart+'T00:00:00Z');
  let n=start.getUTCFullYear()-born.getUTCFullYear();
  if(s.academyStart.slice(5)<age.slice(5))n--;
  if(Number.isFinite(n)&&n>=0&&n<100)years=String(n);
 }
 let weeks=String(s.academyWeeks||'').trim().match(/^(\d+(?:\.\d+)?)(?:\s*(?:주|w))?$/i)?.[1]||'';
 if(!weeks&&s.academyStart&&s.academyEnd){
  const days=(Date.parse(s.academyEnd)-Date.parse(s.academyStart))/86400000+1;
  if(days>0)weeks=String(Math.ceil(days/7));
 }
 return `(${years||'?'}y,${weeks||'?'}w)`;
}
