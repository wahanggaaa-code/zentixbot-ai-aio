// Narrow, deterministic, single-use dashboard preview; never accepts an AI action or arbitrary fields.
import { randomBytes, createHash } from 'node:crypto';
import { validateSmartSection } from './smartSettings.js';
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const identity=/^\d{17,20}$/;
const sessionHash=value=>createHash('sha256').update(value).digest('hex');
export function createConfigFactSchedule({client,smart,now=Date.now,ttlMs=120000,maxPending=100}={}) {
 const pending=new Map();
 const binding=(guild,userId,session)=>{
  if(!guild||guild.id!==client.homeGuildId||!identity.test(userId||'')||typeof session!=='string'||session.length<16||session.length>512)throw error('Sesi atau server tidak valid.',403);
  return {guildId:guild.id,userId,session:sessionHash(session)};
 };
 const prune=()=>{const at=now();for(const [id,item] of pending)if(item.expiresAt<=at)pending.delete(id);return at;};
 return {
  async preview({guild,userId,session,time}) {
   const owner=binding(guild,userId,session);
   if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw error('Pilih jam valid dalam format HH:MM.');
   const before=await smart.store.readFactSchedule(guild.id,guild);
   validateSmartSection('facts',{...before,times:[time]},guild);
   if(before.times.length===1&&before.times[0]===time)throw error('Jadwal fakta sudah menggunakan waktu tersebut.');
   const at=prune();if(pending.size>=maxPending)throw error('Terlalu banyak pratinjau tertunda. Coba lagi nanti.',429);
   const token=randomBytes(24).toString('base64url'),expiresAt=at+ttlMs;
   pending.set(token,{...owner,before:structuredClone(before),times:[time],expiresAt});
   return {token,expiresAt,before:[...before.times],after:[time],zone:before.zone,enabled:before.enabled};
  },
  async apply({guild,userId,session,token}) {
   const owner=binding(guild,userId,session);prune();
   if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(token))throw error('Pratinjau tidak valid atau kedaluwarsa.',409);
   const plan=pending.get(token);
   if(!plan||plan.guildId!==owner.guildId||plan.userId!==owner.userId||plan.session!==owner.session)throw error('Pratinjau tidak valid atau kedaluwarsa.',409);
   pending.delete(token); // Consume synchronously, even if the save later fails.
   try { await smart.applyFactSchedule(plan.before,plan.times,guild); }
   catch (e) {
    if(e?.status===400||e?.status===409)throw e;
    // A lost COMMIT response can leave the outcome unknown. Never claim nothing was saved.
    throw error('Status penyimpanan tidak dapat dipastikan. Periksa pengaturan fakta sebelum mencoba lagi.',503);
   }
   return {times:plan.times,zone:plan.before.zone};
  },
 };
}
