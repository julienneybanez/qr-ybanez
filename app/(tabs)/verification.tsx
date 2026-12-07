import {useState,useCallback} from 'react';
import {useFocusEffect} from 'expo-router';
import {Alert,ScrollView,Text,View,StyleSheet} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {COLORS} from '@/constants/colors';
import PageHeader from '@/components/PageHeader';
import AppButton from '@/components/AppButton';
import {Field,Notice,Pill,Section,Surface} from '@/components/ui/Primitives';
import {useAuth} from '@/lib/auth';
import {useCachedProfile} from '@/lib/profile-cache';
import {getAdminUsers,type AdminUser} from '@/lib/admin';
import {saveRoster,reviewAccount,resetDevice,type RosterRow} from '@/lib/presense';
import {supabase} from '@/lib/supabase';

export default function Verification(){
 const {user}=useAuth(),{profile}=useCachedProfile(user?.id);
 const [users,setUsers]=useState<AdminUser[]>([]),[count,setCount]=useState(0),[input,setInput]=useState(''),[search,setSearch]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(false),[busy,setBusy]=useState(false);
 const [preview,setPreview]=useState<RosterRow[]>([]);
 const load=useCallback(async()=>{const [accounts,roster]=await Promise.all([getAdminUsers(),supabase.from('school_roster').select('*',{count:'exact',head:true})]);setUsers(accounts.data);setCount(roster.count??0);if(accounts.error||roster.error){setMessage(accounts.error??roster.error?.message??'Could not load roster');setError(true);}},[]);
 useFocusEffect(useCallback(()=>{if(profile?.role==='admin')void load()},[profile?.role,load]));
 const parse=()=>{
  try{const rows=input.trim().split(/\r?\n/).filter(Boolean).map((line,i)=>{
   const [student_number,email,full_name,department,course,year,section,...rest]=line.split('\t').map(x=>x.trim());
   if(rest.length||!student_number||!email?.includes('@')||!full_name||!department||!course||!Number.isInteger(Number(year))||Number(year)<1||Number(year)>10||!section)throw new Error('Invalid row '+(i+1)+'. Use seven tab-separated fields.');
   return {student_number,school_email:email.toLowerCase(),full_name,department,course,year_level:Number(year),section,active:true};
  });if(rows.length>500)throw new Error('Import at most 500 students per batch.');
  if(new Set(rows.map(x=>x.student_number)).size!==rows.length||new Set(rows.map(x=>x.school_email)).size!==rows.length)throw new Error('Duplicate ID or email in import.');
  setPreview(rows);setMessage('Review the '+rows.length+' rows before importing.');setError(false);
  }catch(e){setPreview([]);setMessage(e instanceof Error?e.message:'Invalid roster');setError(true);}
 };
 const importRows=async()=>{setBusy(true);try{const result=await saveRoster(preview);if(result.error)throw result.error;setInput('');setPreview([]);setMessage('Roster imported successfully. Review matching accounts below.');setError(false);await load();}catch(e:any){setError(true);setMessage(e.message??'Import failed.');}finally{setBusy(false);}};
 const review=async(id:string,approve:boolean)=>{setBusy(true);const result=await reviewAccount(id,approve);setError(!!result.error);setMessage(result.error?.message??(approve?'Account verified.':'Account rejected.'));await load();setBusy(false);};
 const reset=(id:string)=>Alert.alert('Reset registered device?','The student can enroll a new device at the next valid scan. This action is audited.',[{text:'Cancel',style:'cancel'},{text:'Reset',onPress:async()=>{const result=await resetDevice(id);setError(!!result.error);setMessage(result.error?.message??'Device reset.');}}]);
 if(profile?.role!=='admin')return <SafeAreaView style={s.root}><PageHeader title="Restricted"/><Notice error message="Only administrators can access verification."/></SafeAreaView>;
 const filtered=users.filter(u=>u.role!=='admin'&&[u.full_name,u.email,u.student_id].some(v=>v?.toLowerCase().includes(search.toLowerCase()))).sort((a,b)=>Number(a.verification_status==='verified')-Number(b.verification_status==='verified'));
 return <SafeAreaView style={s.root} edges={['top']}><PageHeader title="Identity & roster" subtitle="Verify campus accounts before attendance"/><ScrollView contentContainerStyle={s.body}>
 {message?<Notice message={message} error={error}/>:null}
 <Section title="School roster" subtitle={count+' active or archived roster entries'}><Surface><Text style={s.text}>Paste authorized school roster rows from a spreadsheet: Student ID, School email, Name, Department, Course, Year, Section (tab-separated, no header).</Text><Field label="Roster rows" multiline value={input} onChangeText={v=>{setInput(v);setPreview([]);}} placeholder="20260001  student@school.edu  Student name  CCS  BSIT  3  A"/><AppButton title="Preview import" disabled={!input.trim()||busy} onPress={parse}/>{preview.length?<><Text style={s.text}>{preview.length} students ready for import.</Text>{preview.slice(0,3).map(r=><Text key={r.student_number} style={s.text}>{r.student_number} · {r.full_name} · {r.course} {r.year_level}</Text>)}<AppButton theme="primary" title="Confirm authorized roster import" disabled={busy} onPress={()=>void importRows()}/></>:null}</Surface></Section>
 <Section title="Account review" subtitle="Match students against the authorized roster. Verify teacher identities independently before approving."><Field label="Search accounts" value={search} onChangeText={setSearch}/>{filtered.length===0?<Text style={s.text}>No matching accounts.</Text>:filtered.map(account=><Surface key={account.id}><Pill label={account.verification_status} tone={account.verification_status==='verified'?'green':account.verification_status==='rejected'?'red':'amber'}/><Text style={s.name}>{account.full_name??'Unnamed account'}</Text><Text style={s.text}>{account.email} · {account.role} {account.student_id??''}</Text><AppButton title="Verify account" theme="primary" disabled={busy||account.verification_status==='verified'} onPress={()=>void review(account.id,true)}/><AppButton title="Reject / revoke verification" disabled={busy||account.verification_status==='rejected'} variant="danger" onPress={()=>Alert.alert('Revoke verification?','This blocks new attendance for the account.',[{text:'Cancel',style:'cancel'},{text:'Revoke',style:'destructive',onPress:()=>void review(account.id,false)}])}/>{account.role==='student'?<AppButton title="Reset registered device" onPress={()=>reset(account.id)} disabled={busy}/>:null}</Surface>)}</Section>
 <Section title="Data retention"><Surface><Text style={s.text}>Prune operational scan-attempt and AI request logs older than 90 days. Attendance records and audit trails are retained.</Text><AppButton title="Prune old telemetry" variant="danger" onPress={()=>Alert.alert('Prune old telemetry?','Attendance and audit records will not be deleted.',[{text:'Cancel',style:'cancel'},{text:'Prune',style:'destructive',onPress:async()=>{const r=await supabase.rpc('presense_purge_telemetry');setError(!!r.error);setMessage(r.error?.message??'Old telemetry pruned.');}}])}/></Surface></Section>
 </ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:COLORS.navy},body:{padding:20,gap:20,paddingBottom:50,backgroundColor:COLORS.background,flexGrow:1},text:{fontSize:14,lineHeight:20,color:COLORS.textSecondary},name:{fontSize:17,fontWeight:'700',color:COLORS.textPrimary}});
