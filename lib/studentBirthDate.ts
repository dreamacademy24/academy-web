export function birthDateToday(now=new Date()):string{
 return new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
}
export function validBirthDate(value:unknown,today=birthDateToday()):boolean{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1901-01-01'||value>today)return false;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
// Rebooking can retain a known full date, but must never invent a birthday from a year or age.
export function normalizeBirthDate(value:unknown):string{
 const m=String(value||'').trim().match(/^((?:19|20)\d{2})(?:\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})|(\d{2})(\d{2}))/);
 if(!m)return '';
 const date=`${m[1]}-${(m[2]||m[4]).padStart(2,'0')}-${(m[3]||m[5]).padStart(2,'0')}`;
 return validBirthDate(date)?date:'';
}
