import { useState,useEffect } from 'react';
import {router,useLocalSearchParams} from 'expo-router';
import {View,Text,ScrollView,Share,StyleSheet} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import {supabase} from '@/lib/supabase';
import {COLORS} from '@/constants/colors';
import PageHeader from '@/components/PageHeader';
import AppButton from '@/components/AppButton';
import {Field,Notice,Surface,Pill} from '@/components/ui/Primitives';
type Certificate={valid?:boolean;id:string;event:string;completed_at:string;issued_at:string};
export default function CertificateScreen(){
 const {eventId}=useLocalSearchParams<{eventId?:string}>();
 const [record,setRecord]=useState<Certificate|null>(null),[code,setCode]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{if(!eventId)return;setBusy(true);void supabase.rpc('presense_issue_certificate',{p_event:eventId}).then(r=>{if(r.error)setError(r.error.message);else setRecord(r.data as Certificate);setBusy(false);});},[eventId]);
 const verify=async()=>{setBusy(true);setError('');setRecord(null);try{const parsed=code.trim().replace(/^presense:certificate:/,'');if(!/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(parsed))throw new Error('Enter a valid verification code.');const r=await supabase.rpc('presense_verify_certificate',{p_code:parsed});if(r.error)throw r.error;if(!r.data?.valid)throw new Error('Certificate not found or no longer valid.');setRecord(r.data as Certificate);}catch(e:any){setError(e.message??'Verification failed.');}finally{setBusy(false);}};
 return <SafeAreaView style={s.safe} edges={['top']}><PageHeader title={eventId?'Participation certificate':'Verify certificate'}/><ScrollView contentContainerStyle={s.body}><AppButton title="Go back" icon="arrow-back" onPress={()=>router.back()}/>{!eventId?<><Field label="Verification code" value={code} onChangeText={setCode}/><AppButton theme="primary" title={busy?'Verifying…':'Verify'} disabled={busy||!code.trim()} onPress={()=>void verify()}/></>:null}{busy?<Text style={s.muted}>Loading certificate…</Text>:null}{error?<Notice message={error} error/>:null}{record?<Surface><View style={{alignItems:'center',gap:16}}><Pill label="Verified participation" tone="green"/><Text style={s.brand}>PRESENSE</Text><Text style={s.title}>{record.event}</Text><Text style={s.muted}>Completed {new Date(record.completed_at).toLocaleString()}</Text><QRCode value={'presense:certificate:'+record.id} size={180}/><Text selectable style={s.muted}>{record.id}</Text><Text style={s.muted}>The QR encodes a verification ID. It does not contain your name, email or student number.</Text><AppButton title="Share verification code" icon="share-outline" onPress={()=>void Share.share({message:'Presense participation certificate · '+record.event+'\nVerification code: '+record.id})}/></View></Surface>:null}</ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({safe:{flex:1,backgroundColor:COLORS.navy},body:{padding:20,gap:16,backgroundColor:COLORS.background,flexGrow:1},brand:{fontSize:24,fontWeight:'700',color:COLORS.primary,letterSpacing:3},title:{fontSize:22,textAlign:'center',fontWeight:'700',color:COLORS.navy},muted:{fontSize:14,textAlign:'center',color:COLORS.textSecondary,lineHeight:20}});
