// Explicit, owner-confirmed facts activation; no model output executes this action.
import {randomBytes,createHash} from 'node:crypto';
import {assertFactChannelAccessible,validateSmartSection} from './smartSettings.js';
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const snowflake=/^\d{17,20}$/;
export function createConfigFactEnabled({client,smart,now=Date.now,ttlMs=120000,maxPending=100}={}) {
 const pending=new Map();
 const bind=(guild,userId,session)=>{
  if(!guild||guild.id!==client.homeGuildId||!snowflake.test(userId||'')||typeof session!=='string'||session.length<16||session.length>512)throw error('Sesi atau server tidak valid.',403);
  return {guildId:guild.id,userId,session:createHash('sha256').update(session).digest('hex')};
 };
 const prune=()=>{const at=now();for(const [token,plan] of pending)if(plan.expiresAt<=at)pending.delete(token);return at;};
 return {
  async preview({guild,userId,session,enabled}) {
   const owner=bind(guild,userId,session);if(typeof enabled!=='boolean')throw error('Pilih status aktif atau nonaktif.');
   const before=await smart.store.readFactSchedule(guild.id);
   validateSmartSection('facts',{...before,enabled},enabled?guild:undefined);
   if(enabled)assertFactChannelAccessible(guild,before.channelId);
   if(before.enabled===enabled)throw error('Status fakta sudah sesuai.');
   const at=prune();if(pending.size>=maxPending)throw error('Terlalu banyak pratinjau tertunda. Coba lagi nanti.',429);
   const token=randomBytes(24).toString('base64url'),expiresAt=at+ttlMs;
   pending.set(token,{...owner,before:structuredClone(before),enabled,expiresAt});
   const channel=before.channelId?guild.channels?.cache?.get?.(before.channelId):null;
   return {token,expiresAt,before:before.enabled,after:enabled,channel:before.channelId?{id:before.channelId,name:typeof channel?.name==='string'?channel.name.slice(0,100):null}:null,times:[...before.times],zone:before.zone};
  },
  async apply({guild,userId,session,token}) {
   const owner=bind(guild,userId,session);prune();if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(token))throw error('Pratinjau tidak valid atau kedaluwarsa.',409);
   const plan=pending.get(token);if(!plan||plan.guildId!==owner.guildId||plan.userId!==owner.userId||plan.session!==owner.session)throw error('Pratinjau tidak valid atau kedaluwarsa.',409);
   pending.delete(token);
   try{await smart.applyFactEnabled(plan.before,plan.enabled,guild)}catch(e){if([400,403,409].includes(e?.status))throw e;throw error('Status penyimpanan tidak dapat dipastikan. Periksa pengaturan fakta sebelum mencoba lagi.',503)}
   return {enabled:plan.enabled};
  },
 };
}
