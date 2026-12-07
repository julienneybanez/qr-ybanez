import { View, Text, Switch, Pressable, StyleSheet } from 'react-native';
import { COLORS } from '@/constants/colors';
import { Field, Label, Notice } from '@/components/ui/Primitives';
import type { EventOptions } from '@/lib/events';
import * as Location from 'expo-location';
import { useState } from 'react';
import AppButton from '@/components/AppButton';
export default function EventOptionsEditor({value,onChange,stage}:{value:EventOptions;onChange:(v:EventOptions)=>void;stage:'audience'|'attendance'}){
 const patch=(v:Partial<EventOptions>)=>onChange({...value,...v});
 const [error,setError]=useState('');
 const [locBusy,setLocBusy]=useState(false);
 const capture=async()=>{setLocBusy(true);setError('');try{
   const p=await Location.requestForegroundPermissionsAsync();
   if(!p.granted)throw new Error('Location permission denied.');
   const pos=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.High});
   if(pos.mocked||!pos.coords.accuracy||pos.coords.accuracy>50)throw new Error('Location is not accurate enough. Try outdoors.');
   patch({venue_lat:pos.coords.latitude,venue_lng:pos.coords.longitude,venue_radius_m:100});
 }catch(e){setError(e instanceof Error?e.message:'Location unavailable.');}finally{setLocBusy(false);}};
 return <View style={{gap:12}}>
 {stage==='audience'?<>
   <Notice message="Leave filters blank for the entire school. The school roster determines eligibility; only verified accounts may check in."/>
   <Field label="Department (optional)" value={value.audience_department??''} onChangeText={v=>patch({audience_department:v||null})} placeholder="e.g. CCS"/>
   <Field label="Course (optional)" value={value.audience_course??''} onChangeText={v=>patch({audience_course:v||null})} placeholder="e.g. BSIT"/>
   <Field label="Year level (optional)" keyboardType="number-pad" value={value.audience_year?String(value.audience_year):''} onChangeText={v=>patch({audience_year:v?Number(v):null})}/>
   <Field label="Section (optional)" value={value.audience_section??''} onChangeText={v=>patch({audience_section:v||null})}/>
   <View style={s.row}><Label>Required event</Label><Switch value={value.is_required} onValueChange={v=>patch({is_required:v})}/></View>
 </>:<>
   <Label>Attendance mode</Label>
   {([['single','Check-in only','One verified scan.'],['in_out','Time-in and time-out','Time-out opens during the final quarter.'],['multi','Three checkpoints','Time-in, mid-event and time-out.']] as const).map(([key,title,detail])=><Pressable key={key} accessibilityRole="radio" accessibilityState={{selected:value.checkpoint_mode===key}} onPress={()=>patch({checkpoint_mode:key})} style={[s.choice,value.checkpoint_mode===key&&{borderColor:COLORS.primary,backgroundColor:COLORS.primarySoft}]}><Text style={s.title}>{title}</Text><Text style={s.detail}>{detail}</Text></Pressable>)}
   <Notice message="Checkpoints use the event's schedule. Device registration always applies. Venue proximity is optional and is not proof of identity."/>
   <AppButton title={locBusy?'Finding location…':'Use current venue location'} icon="location-outline" disabled={locBusy} onPress={()=>void capture()}/>
   {value.venue_lat!==null?<><Text style={s.detail}>Location configured · {value.venue_lat.toFixed(4)}, {value.venue_lng?.toFixed(4)}</Text><Field label="Venue radius (25–500 meters)" keyboardType="number-pad" value={value.venue_radius_m===null?'':String(value.venue_radius_m)} onChangeText={v=>patch({venue_radius_m:v?Number(v):null})}/><AppButton title="Remove venue restriction" variant="ghost" onPress={()=>patch({venue_lat:null,venue_lng:null,venue_radius_m:null})}/></>:null}
   {error?<Notice message={error} error/>:null}
 </>}
 </View>;
}
const s=StyleSheet.create({row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},choice:{borderWidth:1,borderColor:COLORS.border,borderRadius:8,padding:14,gap:4},title:{fontWeight:'600',color:COLORS.textPrimary,fontSize:16},detail:{fontSize:14,color:COLORS.textSecondary}});
