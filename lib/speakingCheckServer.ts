import 'server-only';
import {createHash,createHmac} from 'node:crypto';
import {NextResponse} from 'next/server';
import {portalDb,getStaffIdentity} from './portalAuth';
export const BUCKET='prearrival-speaking';
export const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
export function reply(data:unknown,status=200){return NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});}
export function originOK(req:Request){const origin=req.headers.get('origin');if(!origin)return true;try{const u=new URL(origin);return u.host===(req.headers.get('host')||new URL(req.url).host)&&['http:','https:'].includes(u.protocol);}catch{return false;}}
export function ipHash(req:Request){const ip=(req.headers.get('x-vercel-forwarded-for')||req.headers.get('x-forwarded-for')||'local').split(',')[0].trim();return createHmac('sha256',process.env.STAFF_SESSION_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY!).update('speaking:'+ip).digest('hex');}
export async function ownSession(req:Request,id:unknown){
 if(!originOK(req)||!uuid(id))return null;
 const token=req.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];if(!token)return null;
 const tokenHash=hash(token);const db=portalDb();
 const {data,error}=await db.from('speaking_check_sessions').select('*').eq('id',id).eq('token_hash',tokenHash).maybeSingle();
 if(error)throw error;if(!data)return null;return {db,session:data,tokenHash};
}
export async function reviewer(req:Request){if(!originOK(req))return null;const s=await getStaffIdentity(req);return s&&['korean_admin','local_teacher'].includes(s.role)?s:null;}
export function unavailable(){return reply({error:'연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요. / Connection unavailable. Please retry.'},503);}
