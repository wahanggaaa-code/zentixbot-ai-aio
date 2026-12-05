// User-authored multi-field preview; AI cannot submit or approve this plan.
import {randomBytes,createHash} from 'node:crypto';
import {validateFactPlanCandidate} from './smartSettings.js';
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const snowflake=/^\d{17,20}$/;
export function createConfigFactPlan({client,smart,now=Date.now,ttlMs=120000,maxPending=100}={}) {
 const pending=new Map();
 const bind=(guild,userId,session)=>{
  if(!guild||guild.id!==client.homeGuildId||!snowflake.test(userId||'')||typeof session!=='string'||session.length<16||session.length>512)throw fail('Sesi atau server tidak valid.',403);
  return {guildId:guild.id,userId,session:createHash('sha256').update(session).digest('hex')};
 };
 const prune=()=>{const at=now();for(const [id,plan] of pending)if(plan.expiresAt<=at)pending.delete(id);return at};
 const take=(guild,userId,session,token)=>{
  const owner=bind(guild,userId,session);prune();
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(token))throw fail('Pratinjau tidak valid atau kedaluwarsa.',409);
  const plan=pending.get(token);if(!plan||plan.guildId!==owner.guildId||plan.userId!==owner.userId||plan.session!==owner.session)throw fail('Pratinjau tidak valid atau kedaluwarsa.',409);
  pending.delete(token);return plan;
 };
 return {
  async preview({guild,userId,session,changes}) {
   const owner=bind(guild,userId,session),before=await smart.store.readFactSchedule(guild.id);
   const after=validateFactPlanCandidate(before,changes,guild),diff={};
   for(const key of Object.keys(changes))if(JSON.stringify(before[key])!==JSON.stringify(after[key]))diff[key]=structuredClone(after[key]);
   if(!Object.keys(diff).length)throw fail('Tidak ada perubahan fakta untuk ditinjau.');
   const at=prune();if(pending.size>=maxPending)throw fail('Terlalu banyak pratinjau tertunda. Coba lagi nanti.',429);
   const token=randomBytes(24).toString('base64url'),expiresAt=at+ttlMs;
   pending.set(token,{...owner,before:structuredClone(before),changes:diff,expiresAt});
   const name=id=>{const channel=id?guild.channels?.cache?.get?.(id):null;return typeof channel?.name==='string'?channel.name.slice(0,100):null};
   return {token,expiresAt,before,after,fields:Object.keys(diff),channelNames:{before:name(before.channelId),after:name(after.channelId)}};
  },
  async apply({guild,userId,session,token}) {
   const plan=take(guild,userId,session,token);
   try{await smart.applyFactPlan(plan.before,plan.changes,guild)}catch(e){if([400,403,409].includes(e?.status))throw e;throw fail('Status penyimpanan tidak dapat dipastikan. Periksa pengaturan fakta sebelum mencoba lagi.',503)}
   return {ok:true};
  },
  cancel({guild,userId,session,token}) {take(guild,userId,session,token);return {ok:true}},
 };
}
