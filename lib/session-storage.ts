import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
const safe=(k:string)=>k.replace(/[^A-Za-z0-9_.-]/g,'_');
const chunkSize=1500;
export const sessionStorage={
 async getItem(key:string):Promise<string|null>{
  if(Platform.OS==='web')return typeof localStorage==='undefined'?null:localStorage.getItem(key);
  const k=safe(key),count=Number(await SecureStore.getItemAsync(k+'.count'));
  if(!count)return null;
  const chunks=await Promise.all(Array.from({length:Math.min(count,100)},(_,i)=>SecureStore.getItemAsync(k+'.'+i)));
  return chunks.some(x=>x===null)?null:chunks.join('');
 },
 async setItem(key:string,value:string){
  if(Platform.OS==='web'){if(typeof localStorage!=='undefined')localStorage.setItem(key,value);return;}
  const k=safe(key),count=Math.ceil(value.length/chunkSize);
  if(count>100)throw new Error('Auth session too large');
  const old=Number(await SecureStore.getItemAsync(k+'.count'))||0;
  for(let i=0;i<count;i++)await SecureStore.setItemAsync(k+'.'+i,value.slice(i*chunkSize,(i+1)*chunkSize));
  await SecureStore.setItemAsync(k+'.count',String(count));
  for(let i=count;i<old;i++)await SecureStore.deleteItemAsync(k+'.'+i);
 },
 async removeItem(key:string){
  if(Platform.OS==='web'){if(typeof localStorage!=='undefined')localStorage.removeItem(key);return;}
  const k=safe(key),count=Number(await SecureStore.getItemAsync(k+'.count'))||0;
  await SecureStore.deleteItemAsync(k+'.count');
  for(let i=0;i<count;i++)await SecureStore.deleteItemAsync(k+'.'+i);
 }
};
