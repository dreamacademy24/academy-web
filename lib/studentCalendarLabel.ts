import { ageNum } from './format';
export function calendarAge(raw:string, now=new Date()):number|null{
 const value=String(raw||'').trim();
 const birth=value.match(/^((?:19|20)\d{2})(?:\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})|(\d{2})(\d{2}))?/);
 if(birth){
  const year=Number(birth[1]),month=Number(birth[2]||birth[4]||0),day=Number(birth[3]||birth[5]||0);
  let years=now.getFullYear()-year;
  if(month&&(now.getMonth()+1<month||(now.getMonth()+1===month&&now.getDate()<day)))years--;
  if(year>1900&&years>=0&&years<100&&month<=12&&day<=31)return years;
 }
 const numeric=value.match(/^(\d{1,2})\s*(?:세|살|y)$/i)?.[1];
 return ageNum(value)??(numeric?Number(numeric):null);
}
export function studentCalendarMeta(s:{age:string;academyWeeks:string;academyStart:string;academyEnd:string}){
 const years=calendarAge(s.age);
 let weeks=String(s.academyWeeks||'').trim().match(/^(\d+(?:\.\d+)?)(?:\s*(?:주|w))?$/i)?.[1]||'';
 if(!weeks&&s.academyStart&&s.academyEnd){
  const days=(Date.parse(s.academyEnd)-Date.parse(s.academyStart))/86400000+1;
  if(days>0)weeks=String(Math.ceil(days/7));
 }
 const age=years!==null?`${years}y`:(String(s.age||'').trim()||'나이 미입력');
 return `(${age},${weeks?`${weeks}w`:'주수 미입력'})`;
}
