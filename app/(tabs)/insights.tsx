import { useState,useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { ScrollView,Text,View,Pressable,Share,StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS } from '@/constants/colors';
import PageHeader from '@/components/PageHeader';
import AppButton from '@/components/AppButton';
import { Field, Notice, Section, Surface, Pill } from '@/components/ui/Primitives';
import { askAI,type AIResult,type AIOperation } from '@/lib/ai';
import { useAuth } from '@/lib/auth';
import { useCachedProfile } from '@/lib/profile-cache';
import { getEventsByTeacher,type CloudEvent } from '@/lib/events';
import { getAdminEvents } from '@/lib/admin';
import { eventMetrics,getIntegrityFlags,reviewIntegrityFlag,type IntegrityFlag,type EventMetrics } from '@/lib/presense';
const staffModes=[['analysis','Event analysis'],['integrity','Integrity review'],['question','Ask AI'],['correction','Summarize correction']] as const;
const studentModes=[['recap','Semester recap'],['recommendations','Event recommendations']] as const;
export default function Insights(){
 const {user}=useAuth(),{profile}=useCachedProfile(user?.id);
 const student=profile?.role==='student';
 const [mode,setMode]=useState<AIOperation>('analysis'),[events,setEvents]=useState<CloudEvent[]>([]),[eventId,setEventId]=useState(''),[prompt,setPrompt]=useState(''),[result,setResult]=useState<AIResult|null>(null),[metrics,setMetrics]=useState<EventMetrics|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 useFocusEffect(useCallback(()=>{if(!user||!profile)return;setResult(null);setError('');setMode(student?'recap':'analysis');if(!student)void (profile.role==='admin'?getAdminEvents().then(x=>x.data):getEventsByTeacher(user.id)).then(rows=>{setEvents(rows);setEventId(rows[0]?.id??'');});},[user?.id,profile?.role,student]));
 const [flags,setFlags]=useState<IntegrityFlag[]>([]),[notes,setNotes]=useState<Record<string,string>>({});
 const loadFlags=async()=>{if(!eventId)return;const r=await getIntegrityFlags(eventId);setFlags(r.data);if(r.error)setError(r.error);};
 const run=async()=>{
  setLoading(true);setResult(null);setError('');
  try{
   if(!student&&mode!=='correction'&&eventId){const stats=await eventMetrics(eventId);setMetrics(stats.data);}
   else setMetrics(null);
   if(mode==='integrity')await loadFlags();
   setResult(await askAI<AIResult>(mode,prompt,student||mode==='correction'?undefined:eventId||undefined));
  }catch(e){setError(e instanceof Error?e.message:'AI is unavailable.');}finally{setLoading(false);}
 };
 const share=async()=>{if(!result)return;await Share.share({message:['Presense · AI-generated insights',result.summary,...result.observations.map(x=>'• '+x),...result.recommendations.map(x=>'→ '+x),'Human review required. Generated '+result.generatedAt].join('\n')});};
 if(!profile)return null;
 return <SafeAreaView style={s.root} edges={['top']}><PageHeader title="Presense Intelligence" subtitle={student?'Your campus journey':'Evidence-based attendance insights'}/><ScrollView contentContainerStyle={s.body}>
 <Notice message="AI provides explanations and suggestions, not attendance decisions. Avoid personal information in prompts."/>
 <View style={s.modes}>{(student?studentModes:staffModes).map(([key,label])=><Pressable accessibilityRole="button" accessibilityState={{selected:mode===key}} key={key} style={[s.mode,mode===key&&{backgroundColor:COLORS.primarySoft,borderColor:COLORS.primary}]} onPress={()=>{setMode(key);setResult(null);setError('');setMetrics(null);}}><Text style={{fontSize:14,fontWeight:'600',color:mode===key?COLORS.primary:COLORS.textPrimary}}>{label}</Text></Pressable>)}</View>
 {!student&&mode!=='correction'?<Section title="Event scope"><View style={s.modes}>{mode==='question'?<Pressable style={s.mode} onPress={()=>setEventId('')}><Text style={{color:!eventId?COLORS.primary:COLORS.textPrimary}}>All my events</Text></Pressable>:null}{events.slice(0,25).map(event=><Pressable accessibilityRole="radio" accessibilityState={{selected:eventId===event.id}} key={event.id} style={[s.mode,eventId===event.id&&{borderColor:COLORS.primary,backgroundColor:COLORS.primarySoft}]} onPress={()=>{setEventId(event.id);setResult(null);setMetrics(null);setFlags([]);}}><Text style={{color:COLORS.textPrimary,fontSize:14}}>{event.title}</Text></Pressable>)}</View></Section>:null}
 {mode==='question'||mode==='correction'?<Field multiline label={mode==='question'?'Ask about attendance':'De-identified correction explanation'} value={prompt} onChangeText={setPrompt} placeholder={mode==='question'?'How many students were late?':'Remove names, IDs, contact details and any sensitive information.'}/>:null}
 <AppButton theme="primary" title={loading?'Analyzing…':'Generate AI insights'} icon="sparkles-outline" onPress={()=>void run()} disabled={loading||((mode==='question'||mode==='correction')&&!prompt.trim())||(!student&&mode!=='correction'&&mode!=='question'&&!eventId)}/>
 {metrics?<Section title="Verified metrics"><Surface><Text style={s.title}>{metrics.event}</Text><View style={s.grid}>{[['Expected',metrics.expected],['Checked in',metrics.recorded],['Completed',metrics.completed],['Late',metrics.late],['Rejected scans',metrics.rejected_attempts],['Device conflicts',metrics.device_conflicts]].map(([label,n])=><View key={label} style={{width:'46%',gap:3}}><Text style={s.num}>{n}</Text><Text style={s.muted}>{label}</Text></View>)}</View>{metrics.ended?<Text style={s.muted}>Expected not recorded/excused: {Math.max(0,metrics.expected-metrics.recorded-metrics.excused)} (current roster)</Text>:null}</Surface></Section>:null}
 {mode==='integrity'&&eventId?<Section title="Review queue" subtitle="Deterministic indicators, not proof of misconduct."><AppButton title="Refresh evidence" onPress={()=>void loadFlags()}/>{flags.length===0?<Text style={s.muted}>No loaded flags. Refresh to check the selected event.</Text>:flags.map(flag=>{const key=flag.student_id+flag.type;return <Surface key={key}><Pill label={flag.reviewed?'Reviewed':'Needs review'} tone={flag.reviewed?'green':'amber'}/><Text style={s.title}>{flag.name??'Student'} · {flag.student_number??'—'}</Text><Text style={s.summary}>{flag.type.replace(/_/g,' ')} ({flag.occurrences})</Text>{flag.note?<Text style={s.muted}>{flag.note}</Text>:null}{profile.role==='admin'?<><Field label="Review note" value={notes[key]??''} onChangeText={v=>setNotes(prev=>({...prev,[key]:v}))}/><AppButton title="Record human review" disabled={(notes[key]??'').trim().length<5} onPress={async()=>{const response=await reviewIntegrityFlag(eventId,flag,notes[key]);if(response.error)setError(response.error.message);else void loadFlags();}}/></>:null}</Surface>})}</Section>:null}
 {error?<Notice error message={error}/>:null}
 {result?<Section title="AI-generated analysis"><Surface><Pill label="Human review recommended"/><Text style={s.summary}>{result.summary}</Text>{result.observations.map((line,i)=><Text style={s.summary} key={i}>• {line}</Text>)}<Text style={s.title}>Recommendations</Text>{result.recommendations.map((line,i)=><Text style={s.summary} key={i}>• {line}</Text>)}<AppButton title="Share report" icon="share-outline" onPress={()=>void share()}/></Surface></Section>:null}
 </ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:COLORS.navy},body:{backgroundColor:COLORS.background,padding:20,gap:16,paddingBottom:50,flexGrow:1},modes:{flexDirection:'row',flexWrap:'wrap',gap:8},mode:{minHeight:44,justifyContent:'center',borderRadius:8,borderWidth:1,borderColor:COLORS.border,backgroundColor:COLORS.card,paddingHorizontal:12,paddingVertical:8},title:{fontSize:18,fontWeight:'700',color:COLORS.textPrimary},grid:{flexDirection:'row',flexWrap:'wrap',gap:14},num:{fontSize:26,fontWeight:'700',color:COLORS.primary},muted:{color:COLORS.textSecondary,fontSize:13},summary:{fontSize:15,lineHeight:23,color:COLORS.textPrimary}});
