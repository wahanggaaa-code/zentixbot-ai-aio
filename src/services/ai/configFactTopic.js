// Explicit, owner-confirmed topic edit; model output is never accepted as a write.
import {randomBytes,createHash} from 'node:crypto';
import {validateSmartSection} from './smartSettings.js';
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const snowflake=/^\d{17,20}$/;
export function createConfigFactTopic({client,smart,now=Date.now,ttlMs=120000,maxPending=100}={}) {
 const pending=new Map();
 const bind=(guild,userId,session)=>{
  if(!guild||guild.id!==client.homeGuildId||!snowflake.test(userId||'')||typeof session!=='string'||session.length<16||session.length>512)throw error('Sesi atau server tidak valid.',403);
  return {guildId:guild.id,userId,session:createHash('sha256').update(session).digest('hex')};
 };
 const prune=()=>{const at=now();for(const [token,plan] of pending)if(plan.expiresAt<=at)pending.delete(token);return at;};
 return {
  async preview({guild,userId,session,topics}) {
   const owner=bind(guild,userId,session);if(typeof topics!=='string'||topics.length>120)throw error('Topik harus berupa teks maksimal 120 karakter.');
   const before=await smart.store.readFactSchedule(guild.id),after=validateSmartSection('facts',{...before,topics}).topics;
   if(before.topics===after)throw error('Topik fakta sudah sesuai.');
   const at=prune();if(pending.size>=maxPending)throw error('Terlalu banyak pratinjau tertunda. Coba lagi nanti.',429);
   const token=randomBytes(24).toString('base64url'),expiresAt=at+ttlMs;
   pending.set(token,{...owner,before:structuredClone(before),topics:after,expiresAt});
   return {token,expiresAt,before:before.topics,after,enabled:before.enabled};
  },
  async apply({guild,userId,session,token}) {
   const owner=bind(guild,userId,session);prune();if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(token))throw error('Pratinjau tidak valid atau kedaluwarsa.',409);
   const plan=pending.get(token);if(!plan||plan.guildId!==owner.guildId||plan.userId!==owner.userId||plan.session!==owner.session)throw error('Pratinjau tidak valid atau kedaluwarsa.',409);
   pending.delete(token);
   try{await smart.applyFactTopic(plan.before,plan.topics)}catch(e){if([400,403,409].includes(e?.status))throw e;throw error('Status penyimpanan tidak dapat dipastikan. Periksa pengaturan fakta sebelum mencoba lagi.',503)}
   return {topics:plan.topics};
  },
 };
}
