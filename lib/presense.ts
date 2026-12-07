import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as Location from 'expo-location';
import { supabase } from './supabase';
import type { EventOptions } from './events';

let tokenPromise:Promise<string>|null=null;
async function deviceToken(){
 return tokenPromise??=(async()=>{
   const key='presense.device.v1';
   const existing=Platform.OS==='web'?localStorage.getItem(key):await SecureStore.getItemAsync(key);
   if(existing)return existing;
   const token=Crypto.randomUUID()+Crypto.randomUUID();
   if(Platform.OS==='web')localStorage.setItem(key,token);else await SecureStore.setItemAsync(key,token);
   return token;
 })().catch(e=>{tokenPromise=null;throw e;});
}
export async function getScanContext(eventCode:string){
 const {data,error}=await supabase.from('events').select('venue_radius_m').eq('event_code',eventCode).maybeSingle();
 if(error)throw new Error('Could not verify event. Check your connection.');
 if(!data)throw new Error('Event not found, or your account is not eligible.');
 const result={p_device:await deviceToken(),p_lat:null as number|null,p_lng:null as number|null,p_accuracy:null as number|null};
 if(data.venue_radius_m){
   const permission=await Location.requestForegroundPermissionsAsync();
   if(!permission.granted)throw new Error('This event requires venue location. Allow location or ask the organizer for manual check-in.');
   const found=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.High});
   if(found.mocked)throw new Error('Mock location cannot be used for attendance.');
   result.p_lat=found.coords.latitude;result.p_lng=found.coords.longitude;result.p_accuracy=found.coords.accuracy;
 }
 return result;
}
export type RosterRow={student_number:string;school_email:string;full_name:string;department:string;course:string;year_level:number;section:string;active:boolean};
export async function saveRoster(rows:RosterRow[]){return supabase.from('school_roster').upsert(rows,{onConflict:'student_number'});}
export async function reviewAccount(id:string,approve:boolean){return supabase.rpc('presense_review_account',{p_id:id,p_approve:approve});}
export async function resetDevice(id:string){return supabase.rpc('presense_reset_device',{p_id:id});}
export type EventMetrics={event:string;expected:number;recorded:number;late:number;completed:number;manual:number;excused:number;rejected_attempts:number;device_conflicts:number;integrity_flag_count?:number;ended:boolean};
export async function eventMetrics(id:string){
 const {data,error}=await supabase.rpc('presense_event_metrics',{p_event:id});return {data:data as EventMetrics|null,error:error?.message??null};
}
export async function getCheckpoints(eventId:string){
 const {data,error}=await supabase.from('event_checkpoints').select('id,ordinal,label,opens_at,closes_at').eq('event_id',eventId).order('ordinal');
 return {data:data??[],error:error?.message??null};
}
export function optionsOf(e:Partial<EventOptions>):EventOptions {
 return {audience_department:e.audience_department??null,audience_course:e.audience_course??null,audience_year:e.audience_year??null,audience_section:e.audience_section??null,is_required:e.is_required??false,checkpoint_mode:e.checkpoint_mode??'single',venue_lat:e.venue_lat??null,venue_lng:e.venue_lng??null,venue_radius_m:e.venue_radius_m??null};
}

export type IntegrityFlag={student_id:string;student_number:string|null;name:string|null;type:'repeated_rejections'|'device_conflict'|'close_venue_checkins';occurrences:number;reviewed:boolean;note:string|null};
export async function getIntegrityFlags(eventId:string){
 const {data,error}=await supabase.rpc('presense_integrity_flags',{p_event:eventId});
 return {data:(data??[]) as IntegrityFlag[],error:error?.message??null};
}
export async function reviewIntegrityFlag(eventId:string,flag:IntegrityFlag,note:string){
 return supabase.rpc('presense_review_flag',{p_event:eventId,p_student:flag.student_id,p_flag:flag.type,p_note:note});
}
