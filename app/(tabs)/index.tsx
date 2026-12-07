import Ionicons from '@expo/vector-icons/Ionicons';
import {router,useFocusEffect} from 'expo-router';
import {useCallback,useState} from 'react';
import {ActivityIndicator,Image,Pressable,ScrollView,StyleSheet,Text,View,RefreshControl,useWindowDimensions} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import AdminHome from '@/components/admin/AdminHome';
import AppButton from '@/components/AppButton';
import {Notice, Pill, RowAction, Section, Surface} from '@/components/ui/Primitives';
import {COLORS,TYPE} from '@/constants/colors';
import {getAttendanceHistory, type AttendanceRecord} from '@/lib/attendance';
import {useAuth} from '@/lib/auth';
import {getEventDisplayStatus,getEventsByTeacher,getStudentEvents,type CloudEvent} from '@/lib/events';
import {useCachedProfile} from '@/lib/profile-cache';
import {eventMetrics,type EventMetrics} from '@/lib/presense';
export default function Home(){
 const {user}=useAuth(),{profile}=useCachedProfile(user?.id);
 const teacher=profile?.role==='teacher';
 const [events,setEvents]=useState<CloudEvent[]>([]),[history,setHistory]=useState<AttendanceRecord[]>([]),[metrics,setMetrics]=useState<EventMetrics|null>(null),[loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const {width}=useWindowDimensions();
 const load=useCallback(async()=>{
   if(!user||!profile||profile.role==='admin')return;
   setLoading(true);setError('');
   try{
    const rows=teacher?await getEventsByTeacher(user.id):await getStudentEvents();setEvents(rows);
    if(!teacher)setHistory(await getAttendanceHistory(user.id));
    else {const active=rows.find(e=>getEventDisplayStatus(e)==='Ongoing');setMetrics(active?(await eventMetrics(active.id)).data:null);}
   }catch{setError('Could not refresh the dashboard.');}finally{setLoading(false);}
 },[user?.id,profile?.role,teacher]);
 useFocusEffect(useCallback(()=>{void load()},[load]));
 if(profile?.role==='admin')return <AdminHome/>;
 const active=events.find(e=>getEventDisplayStatus(e)==='Ongoing');
 const future=events.filter(e=>getEventDisplayStatus(e)==='Upcoming').sort((a,b)=>Date.parse(a.start_time??'')-Date.parse(b.start_time??'')).slice(0,3);
 const first=profile?.full_name?.trim().split(' ')[0]??'there';
 const attended=history.filter(h=>h.completedAt&&(h.status==='present'||h.status==='late')).length;
 const now=new Date(),greeting=now.getHours()<12?'Good morning':now.getHours()<18?'Good afternoon':'Good evening';
 return <SafeAreaView style={s.safe} edges={['top']}>
  <ScrollView refreshControl={<RefreshControl refreshing={loading} onRefresh={()=>void load()}/>} contentContainerStyle={[s.content,{maxWidth:width>800?840:560}]} showsVerticalScrollIndicator={false}>
   <View style={s.brand}><Image source={require('../../assets/images/icon.png')} style={s.logo}/><Text style={s.brandText}>Presense</Text><View style={{flex:1}}/><Pressable style={s.avatar} accessibilityRole="button" accessibilityLabel="My account" onPress={()=>router.push('/profile')}><Text style={s.avatarText}>{first[0]?.toUpperCase()}</Text></Pressable></View>
   <View style={{gap:4}}><Text style={s.date}>{now.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</Text><Text accessibilityRole="header" style={s.title}>{teacher?'Event control center':greeting+', '+first+'.'}</Text><Text style={s.muted}>{teacher?'Manage your sessions and attendance.':'Your campus day, in one place.'}</Text></View>
   {error?<Notice message={error} error/>:null}
   {loading&&events.length===0?<ActivityIndicator color={COLORS.primary}/>:active?<View style={s.hero}><View style={s.heroTop}><Text style={s.heroStatus}>●  CHECK-IN OPEN</Text><Ionicons name="qr-code-outline" size={26} color="#FFF"/></View><Text style={s.heroTitle}>{active.title}</Text><Text style={s.heroDetail}>{active.venue??'Campus event'} · {active.start_time?new Date(active.start_time).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'Now'}</Text>
    {teacher&&metrics?<><Text style={s.heroTitle}>{metrics.recorded} / {metrics.expected} checked in</Text><View style={s.progress}><View style={[s.fill,{width:(metrics.expected?Math.min(100,metrics.recorded/metrics.expected*100):0)+'%' as `${number}%`}]}/></View><Text style={s.heroDetail}>{metrics.completed} completed · {metrics.late} late</Text></>:!teacher&&history.some(h=>h.eventUuid===active.id)?<Text style={s.heroDetail}>{history.find(h=>h.eventUuid===active.id)?.completedAt?'All required checkpoints completed.':'Check-in recorded. Return for remaining checkpoints.'}</Text>:null}
    <Pressable accessibilityRole="button" style={s.heroButton} onPress={()=>router.push(teacher?'/teacher':'/scan')}><Ionicons name={teacher?'radio-outline':'scan-outline'} size={22} color={COLORS.primary}/><Text style={s.heroButtonText}>{teacher?'Open event workspace':'Scan to check in'}</Text></Pressable>
   </View>:<Surface><Pill label="No active check-in"/><Text style={s.heading}>{teacher?'Ready to create an event?':'You’re all caught up.'}</Text><Text style={s.muted}>{teacher?'Set up your next session or create a draft with AI.':'Your next eligible event will appear here when attendance opens.'}</Text><AppButton theme="primary" title={teacher?'Manage events':'Browse events'} icon={teacher?'add':'calendar-outline'} onPress={()=>router.push(teacher?'/teacher':'/events')}/></Surface>}
   <Section title={teacher?'Your event activity':'My attendance'}>
    <View style={s.stats}>
    {(teacher?[['Events',events.length],['Live now',events.filter(e=>getEventDisplayStatus(e)==='Ongoing').length],['Upcoming',future.length]]:[['Attended',attended],['Late',history.filter(h=>h.status==='late').length],['Upcoming',events.filter(e=>getEventDisplayStatus(e)==='Upcoming').length]]).map(([label,value])=><View key={label} style={s.stat}><Text style={s.number}>{value}</Text><Text style={s.muted}>{label}</Text></View>)}
    </View>
    <RowAction title={teacher?'Attendance records':'Attendance history'} detail="View records and corrections" icon="checkmark-done-outline" onPress={()=>router.push('/history')}/>
   </Section>
   <Section title="Coming up">
    {future.length?future.map(event=><Pressable accessibilityRole="button" key={event.id} onPress={()=>router.push(teacher?'/teacher':'/events')} style={s.eventRow}><View style={s.dateBlock}><Text style={s.month}>{event.start_time?new Date(event.start_time).toLocaleDateString(undefined,{month:'short'}).toUpperCase():'—'}</Text><Text style={s.day}>{event.start_time?new Date(event.start_time).getDate():'—'}</Text></View><View style={{flex:1,gap:4}}><Text style={s.heading}>{event.title}</Text><Text style={s.muted}>{event.venue??'Venue to be announced'}</Text><Text style={s.muted}>{event.is_required?'Required':'Optional'}</Text></View><Ionicons name="chevron-forward" size={18} color={COLORS.textSecondary}/></Pressable>):<Text style={s.muted}>No upcoming events right now.</Text>}
   </Section>
   <Section title={teacher?'Intelligence':'Campus life'}>
    {teacher?<RowAction title="Presense AI" detail="Event analysis, integrity review and reports" icon="sparkles-outline" onPress={()=>router.push('/insights')}/>:<><RowAction title="My Event Passport" detail="Your collection and earned stamps" icon="book-outline" onPress={()=>router.push('/passport')}/><RowAction title="Personal insights" detail="AI recommendations and semester recap" icon="sparkles-outline" onPress={()=>router.push('/insights')}/></>}
   </Section>
  </ScrollView>
 </SafeAreaView>;
}
const s=StyleSheet.create({safe:{flex:1,backgroundColor:COLORS.background},content:{width:'100%',alignSelf:'center',padding:20,paddingBottom:40,gap:24},brand:{flexDirection:'row',alignItems:'center',gap:10},logo:{width:36,height:36,borderRadius:9},brandText:{fontSize:19,fontWeight:'700',color:COLORS.navy},avatar:{width:44,height:44,borderRadius:22,backgroundColor:COLORS.primarySoft,alignItems:'center',justifyContent:'center'},avatarText:{fontSize:18,fontWeight:'700',color:COLORS.primary},date:{fontSize:13,color:COLORS.textSecondary},title:{fontSize:TYPE.title,fontWeight:'700',letterSpacing:-.8,color:COLORS.navy},muted:{fontSize:14,color:COLORS.textSecondary,lineHeight:20},heading:{fontSize:16,fontWeight:'600',color:COLORS.navy},hero:{backgroundColor:COLORS.primary,borderRadius:14,padding:20,gap:12},heroTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},heroStatus:{fontSize:13,color:'#DCE6FF',fontWeight:'600'},heroTitle:{fontSize:24,fontWeight:'700',color:'#fff'},heroDetail:{fontSize:14,color:'#EAF0FF'},heroButton:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:10,backgroundColor:'#FFF',borderRadius:9,minHeight:48},heroButtonText:{color:COLORS.primary,fontSize:16,fontWeight:'700'},stats:{flexDirection:'row',backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.border,borderRadius:12},stat:{flex:1,padding:14,gap:4},number:{fontSize:28,fontWeight:'700',color:COLORS.navy},eventRow:{flexDirection:'row',alignItems:'center',gap:14,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:COLORS.border},dateBlock:{width:52,borderRadius:8,backgroundColor:COLORS.primarySoft,padding:9,alignItems:'center'},month:{fontSize:12,fontWeight:'600',color:COLORS.primary},day:{fontSize:22,fontWeight:'700',color:COLORS.primary},progress:{height:8,backgroundColor:'#7292EA',borderRadius:4,overflow:'hidden'},fill:{height:8,backgroundColor:'#FFFFFF',borderRadius:4}});
