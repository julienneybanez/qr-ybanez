import { useState } from 'react';
import { View, Text } from 'react-native';
import AppButton from '@/components/AppButton';
import { Field, Notice, Surface } from '@/components/ui/Primitives';
import { askAI, type AIDraft } from '@/lib/ai';
import { COLORS } from '@/constants/colors';
export default function SmartEventCreator({onDraft}:{onDraft:(draft:AIDraft)=>void}){
 const [expanded,setExpanded]=useState(false),[prompt,setPrompt]=useState(''),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const generate=async()=>{setLoading(true);setError('');try{const result=await askAI<{draft:AIDraft}>('draft',prompt.trim());onDraft(result.draft);setExpanded(false);}catch(e){setError(e instanceof Error?e.message:'AI unavailable');}finally{setLoading(false);}};
 return <Surface><AppButton title={expanded?'Close AI draft':'Create with AI'} icon="sparkles-outline" onPress={()=>setExpanded(x=>!x)}/>
 {expanded?<View style={{gap:12}}><Text style={{fontSize:14,color:COLORS.textSecondary}}>Describe the event in English or Cebuano. Omit personal information. You will review all fields before publishing.</Text><Field label="Describe your event" multiline value={prompt} onChangeText={setPrompt} placeholder="ICT Congress, December 10, 8 AM to 5 PM, CCS students, Gym, time-in and time-out…"/>{error?<Notice error message={error}/>:null}<AppButton theme="primary" title={loading?'Creating draft…':'Generate draft'} disabled={loading||!prompt.trim()} onPress={()=>void generate()}/></View>:null}</Surface>;
}
