// Owner-selected channel only: model output is never used as an ID or authorization.
import {randomBytes,createHash} from 'node:crypto';
import {assertFactChannelAccessible,validateSmartSection} from './smartSettings.js';
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const snowflake=/^\d{17,20}$/;
export function createConfigFactChannel({client,smart,now=Date.now,ttlMs=120000,maxPending=100}={}) {
 const pending=new Map();
 const bind=(guild,userId,session)=>{
  if(!guild||guild.id!==client.homeGuildId||!snowflake.test(userId||'')||typeof session!=='string'||session.length<16||session.length>512)throw error('Sesi atau server tidak valid.',403);
  return {guildId:guild.id,userId,session:createHash('sha256').update(session).digest('hex')};
 };
 const prune=()=>{const at=now();for(const [token,plan] of pending)if(plan.expiresAt<=at)pending.delete(token);return at;};
 return {
  list({guild,userId,session}) {
   bind(guild,userId,session);
   if(!guild.members?.me||!guild.channels?.cache)throw error('Daftar channel belum tersedia.',503);
   const channels=[];for(const channel of guild.channels.cache.values()){
    try{assertFactChannelAccessible(guild,channel.id);if(typeof channel.name==='string'&&snowflake.test(channel.id))channels.push({id:channel.id,name:channel.name.slice(0,100)})}catch{}
   }
   channels.sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
   return {channels:channels.slice(0,500),truncated:channels.length>500};
  },
  async preview({guild,userId,session,channelId}) {
   const owner=bind(guild,userId,session);if(typeof channelId!=='string'||!snowflake.test(channelId))throw error('Pilih channel teks yang valid.');
   const channel=assertFactChannelAccessible(guild,channelId);
   if(typeof channel.name!=='string')throw error('Nama channel belum tersedia.',503);
   const before=await smart.store.readFactSchedule(guild.id);validateSmartSection('facts',{...before,channelId},guild);
   if(before.channelId===channelId)throw error('Channel fakta sudah menggunakan channel tersebut.');
   const at=prune();if(pending.size>=maxPending)throw error('Terlalu banyak pratinjau tertunda. Coba lagi nanti.',429);
   const token=randomBytes(24).toString('base64url'),expiresAt=at+ttlMs;
   pending.set(token,{...owner,before:structuredClone(before),channelId,expiresAt});
   const old=before.channelId?guild.channels.cache.get(before.channelId):null;
   return {token,expiresAt,before:before.channelId?{id:before.channelId,name:typeof old?.name==='string'?old.name.slice(0,100):null}:null,after:{id:channelId,name:channel.name.slice(0,100)},enabled:before.enabled};
  },
  async apply({guild,userId,session,token}) {
   const owner=bind(guild,userId,session);prune();if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(token))throw error('Pratinjau tidak valid atau kedaluwarsa.',409);
   const plan=pending.get(token);if(!plan||plan.guildId!==owner.guildId||plan.userId!==owner.userId||plan.session!==owner.session)throw error('Pratinjau tidak valid atau kedaluwarsa.',409);
   pending.delete(token);
   try{await smart.applyFactChannel(plan.before,plan.channelId,guild)}catch(e){if([400,403,409].includes(e?.status))throw e;throw error('Status penyimpanan tidak dapat dipastikan. Periksa pengaturan fakta sebelum mencoba lagi.',503)}
   return {channelId:plan.channelId};
  },
 };
}
