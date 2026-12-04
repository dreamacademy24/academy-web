import { ageNum } from './format';
export function studentCalendarMeta(s:{age:string;academyWeeks:string;academyStart:string;academyEnd:string}){
 const years=ageNum(s.age);
 let weeks=String(s.academyWeeks||'').trim().match(/^(\d+(?:\.\d+)?)(?:\s*(?:주|w))?$/i)?.[1]||'';
 if(!weeks&&s.academyStart&&s.academyEnd){
  const days=(Date.parse(s.academyEnd)-Date.parse(s.academyStart))/86400000+1;
  if(days>0)weeks=String(Math.ceil(days/7));
 }
 return `(${years??'?'}y,${weeks||'?'}w)`;
}
