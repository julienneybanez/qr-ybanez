import * as Haptics from 'expo-haptics';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AppButton from '@/components/AppButton';
import StampUnlockModal from '@/components/passport/StampUnlockModal';
import { COLORS } from '@/constants/colors';
import { registerAttendance, type RegisterResult } from '@/lib/attendance';
import { useAuth } from '@/lib/auth';
import { getMyPassport, type PassportStamp } from '@/lib/passport';

export default function ScanScreen() {
  const { user } = useAuth();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const busy=useRef(false);
  const [torch,setTorch]=useState(false);
  const [scanned,setScanned]=useState(false);
  const [processing,setProcessing]=useState(false);
  const [result,setResult]=useState<RegisterResult|null>(null);
  const [unlockedStamp,setUnlockedStamp]=useState<PassportStamp|null>(null);

  useEffect(()=>{
    if(!isFocused){
      busy.current=false;
      setTorch(false);
      setScanned(false);
      setProcessing(false);
      setResult(null);
      setUnlockedStamp(null);
    }
  },[isFocused]);

  const handleBarcodeScanned=useCallback(async({data}:{data:string})=>{
    if(busy.current||scanned||processing||!isFocused)return;
    busy.current=true;
    setScanned(true);
    setProcessing(true);
    setResult(null);

    try{
      const next=await registerAttendance(data,user?.id??'unknown');
      if(!isFocused)return;
      setResult(next);
      if(Platform.OS!=='web')void Haptics.notificationAsync(next.success?Haptics.NotificationFeedbackType.Success:next.alreadyCheckedIn?Haptics.NotificationFeedbackType.Warning:Haptics.NotificationFeedbackType.Error).catch(()=>{});
      // Attendance is recorded first; passport decoration must never delay QR validation.
      if(next.success && !next.alreadyCheckedIn && next.eventCode && next.recordedAt){
        void getMyPassport().then(response=>{
          if(!response.data || !isFocused)return;
          const recorded=new Date(next.recordedAt!).getTime();
          const earned=[...response.data.signature,...response.data.regular].find(stamp=>
            stamp.earnedAt && stamp.eventCodes.includes(next.eventCode!) &&
            Math.abs(new Date(stamp.earnedAt).getTime()-recorded)<1000
          );
          if(earned)setUnlockedStamp(earned);
        }).catch(()=>{});
      }
    }catch{setResult({success:false,message:'Connection interrupted. Please try again.'});}finally{
      if(isFocused)setProcessing(false);
    }
  },[scanned,processing,isFocused,user?.id]);

  const handleScanAgain=()=>{
    busy.current=false;
    setScanned(false);
    setProcessing(false);
    setResult(null);
    setUnlockedStamp(null);
  };

  if(!permission){
    return <View style={styles.permissionContainer}><ActivityIndicator size="large" color={COLORS.primary}/></View>;
  }

  if(!permission.granted){
    return <View style={styles.permissionContainer}>
      <View style={styles.permissionIcon}><Ionicons name="camera-outline" size={30} color={COLORS.primary}/></View>
      <Text style={styles.permissionTitle}>Camera permission needed</Text>
      <Text style={styles.permissionSubtitle}>Presense needs camera access to scan event QR codes.</Text>
      <AppButton theme="primary" title="Grant Permission" icon="camera-outline" onPress={requestPermission}/>
    </View>;
  }

  return <SafeAreaView style={styles.safeArea} edges={['top']}>
    <View style={styles.header}>
      <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}><Text style={styles.headerTitle}>Scan QR Code</Text><Pressable accessibilityRole="button" accessibilityLabel={torch?"Turn flashlight off":"Turn flashlight on"} onPress={()=>setTorch(x=>!x)} style={{padding:12}}><Ionicons name={torch?"flashlight":"flashlight-outline"} size={24} color="#FFFFFF"/></Pressable></View>
    </View>

    {!scanned ? (
      <>
        <View style={styles.cameraSection}>
          {isFocused ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={torch}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={handleBarcodeScanned}
            />
          ) : null}
          <View style={styles.frame}>
            <View style={[styles.corner,styles.topLeft]}/>
            <View style={[styles.corner,styles.topRight]}/>
            <View style={[styles.corner,styles.bottomLeft]}/>
            <View style={[styles.corner,styles.bottomRight]}/>
            <View style={styles.scanLine}/>
          </View>
          <View style={styles.cameraHint}>
            <Ionicons name="scan-outline" size={20} color="#fff"/>
            <Text style={styles.cameraHintText}>Align the event QR within the frame</Text>
          </View>
        </View>
        <View style={styles.readyCard}>
          <View style={styles.resultIcon}>
            <Ionicons name="qr-code-outline" size={22} color={COLORS.primary}/>
          </View>
          <Text style={styles.resultTitle}>Ready to scan</Text>
          <Text style={styles.resultMessage}>Hold your phone steady and keep the QR code inside the guide.</Text>
        </View>
      </>
    ) : (
      <ScrollView
        style={styles.resultScroll}
        contentContainerStyle={styles.resultCard}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {processing ? (
          <>
            <ActivityIndicator size="small" color={COLORS.primary}/>
            <Text style={styles.resultTitle}>Verifying attendance...</Text>
          </>
        ) : result?.alreadyCheckedIn ? (
          <AlreadyCheckedInResult result={result} onScanAgain={handleScanAgain}/>
        ) : result?.success ? (
          <SuccessResult result={result} onScanAgain={handleScanAgain}/>
        ) : result ? (
          <ErrorResult result={result} onScanAgain={handleScanAgain}/>
        ) : (
          <ActivityIndicator size="small" color={COLORS.primary}/>
        )}
      </ScrollView>
    )}
    <StampUnlockModal stamp={unlockedStamp} onClose={()=>setUnlockedStamp(null)} onViewPassport={()=>{setUnlockedStamp(null);router.push('/passport');}}/>
  </SafeAreaView>;
}

function SuccessResult({result,onScanAgain}:{result:RegisterResult;onScanAgain:()=>void}){
  const status=result.attendanceStatus??'present';
  const late=status==='late';
  const color=late?COLORS.warning:COLORS.success;
  const background=late?COLORS.warningSoft:COLORS.successSoft;
  const recordedAt=result.recordedAt?new Date(result.recordedAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'Just now';

  return <>
    <View style={[styles.resultIcon,{backgroundColor:background}]}><Ionicons name={late?'time-outline':'checkmark-outline'} size={23} color={color}/></View>
    <Text style={styles.resultTitle}>{result.checkpoint??"Attendance"} recorded</Text>
    <Text style={styles.eventTitle}>{result.eventTitle||'School Event'}</Text>
    {result.eventCode?<Text style={styles.eventCode}>{result.eventCode}</Text>:null}

    <View style={styles.confirmationBox}>
      <Detail label="Status" value={late?'Late':'Present'} valueColor={color}/>
      {result.required!==undefined?<><View style={styles.divider}/><Detail label="Checkpoints" value={`${result.completed}/${result.required} completed`}/></>:null}
      <View style={styles.divider}/>
      <Detail label="Recorded at" value={recordedAt}/>
      {result.studentNumber?<><View style={styles.divider}/><Detail label="Student ID" value={result.studentNumber}/></>:null}
    </View>

    <Text style={styles.resultMessage}>
      {result.required!==undefined&&result.completed!==result.required?'Return for the remaining attendance checkpoints.':late
        ? 'This scan was after the event\'s '+(result.lateAfterMinutes??15)+'-minute late threshold.'
        : 'Your attendance was recorded within the event\'s allowed on-time window.'}
    </Text>
    <AppButton theme="primary" title="Scan Another" icon="refresh-outline" onPress={onScanAgain}/>
  </>;
}

function AlreadyCheckedInResult({result,onScanAgain}:{result:RegisterResult;onScanAgain:()=>void}){
  const status=result.attendanceStatus??'present';
  const statusLabel=status.charAt(0).toUpperCase()+status.slice(1);
  const statusColor=status==='late'?COLORS.warning:status==='excused'?COLORS.primary:COLORS.success;
  const originalTime=result.recordedAt
    ?new Date(result.recordedAt).toLocaleString(undefined,{
      month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'
    })
    :'Unavailable';

  return <>
    <View style={[styles.resultIcon,{backgroundColor:COLORS.successSoft}]}>
      <Ionicons name="checkmark-done-outline" size={23} color={COLORS.success}/>
    </View>
    <Text style={styles.resultTitle}>Already Checked In</Text>
    <Text style={styles.eventTitle}>{result.eventTitle||'School Event'}</Text>
    {result.eventCode?<Text style={styles.eventCode}>{result.eventCode}</Text>:null}

    <View style={styles.confirmationBox}>
      <Detail label="Attendance status" value={statusLabel} valueColor={statusColor}/>
      <View style={styles.divider}/>
      <Detail label="Originally recorded" value={originalTime}/>
      {result.studentNumber?<><View style={styles.divider}/><Detail label="Student ID" value={result.studentNumber}/></>:null}
    </View>
    <Text style={styles.resultMessage}>
      This checkpoint has already been recorded. Return for any remaining checkpoints.
    </Text>
    <AppButton theme="primary" title="Scan Another" icon="refresh-outline" onPress={onScanAgain}/>
  </>;
}

function ErrorResult({result,onScanAgain}:{result:RegisterResult;onScanAgain:()=>void}){
  return <>
    <View style={[styles.resultIcon,styles.resultIconError]}><Ionicons name="alert-outline" size={23} color={COLORS.danger}/></View>
    <Text style={styles.resultTitle}>Unable to record</Text>
    {result.eventTitle?<Text style={styles.eventTitle}>{result.eventTitle}</Text>:null}
    <Text style={styles.resultMessage}>{result.message}</Text>
    <AppButton theme="primary" title="Scan Another" icon="refresh-outline" onPress={onScanAgain}/>
  </>;
}

function Detail({label,value,valueColor}:{label:string;value:string;valueColor?:string}){
  return <View style={styles.detailRow}><Text style={styles.detailLabel}>{label}</Text><Text style={[styles.detailValue,valueColor?{color:valueColor}:null]}>{value}</Text></View>;
}

const C=34,W=4;
const styles=StyleSheet.create({
  safeArea:{flex:1,backgroundColor:COLORS.navy},
  header:{backgroundColor:COLORS.navy,paddingHorizontal:20,paddingTop:14,paddingBottom:16},
  headerTitle:{color:'#fff',fontSize: 21,fontWeight: '700',letterSpacing:-.35},
  cameraSection:{flex:1,minHeight:350,backgroundColor:'#101726',position:'relative',alignItems:'center',justifyContent:'center'},
  frame:{width:230,height:230,position:'relative'},
  corner:{position:'absolute',width:C,height:C,borderColor:'#fff'},
  topLeft:{top:0,left:0,borderTopWidth:W,borderLeftWidth:W,borderTopLeftRadius:13},
  topRight:{top:0,right:0,borderTopWidth:W,borderRightWidth:W,borderTopRightRadius:13},
  bottomLeft:{bottom:0,left:0,borderBottomWidth:W,borderLeftWidth:W,borderBottomLeftRadius:13},
  bottomRight:{bottom:0,right:0,borderBottomWidth:W,borderRightWidth:W,borderBottomRightRadius:13},
  scanLine:{position:'absolute',left:14,right:14,top:'50%',height:3,borderRadius:2,backgroundColor:'#5F82FF',shadowColor:'#5F82FF',shadowOpacity:.9,shadowRadius:9,elevation:7},
  cameraHint:{position:'absolute',left:22,right:22,bottom:18,backgroundColor:'rgba(9,14,31,.7)',borderRadius:16,paddingHorizontal:14,paddingVertical:12,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8},
  cameraHintText:{color:'#fff',fontSize: 12,fontWeight:'600'},
  readyCard:{backgroundColor:COLORS.card,paddingHorizontal:20,paddingTop:12,paddingBottom:18,alignItems:'center'},
  resultScroll:{flex:1,backgroundColor:COLORS.card},
  resultCard:{flexGrow:1,backgroundColor:COLORS.card,paddingHorizontal:20,paddingTop:24,paddingBottom:24,alignItems:'center',justifyContent:'center'},
  resultIcon:{width:46,height:46,borderRadius:15,backgroundColor:COLORS.primarySoft,alignItems:'center',justifyContent:'center',marginBottom:8},
  resultIconError:{backgroundColor:COLORS.dangerSoft},
  resultTitle:{fontSize: 16,fontWeight: '700',color:COLORS.textPrimary,textAlign:'center',marginTop:4},
  eventTitle:{fontSize: 13,fontWeight: '700',color:COLORS.textPrimary,textAlign:'center',marginTop:6},
  eventCode:{fontSize: 12,fontWeight:'700',color:COLORS.primary,marginTop:2},
  resultMessage:{fontSize: 12,lineHeight:17,color:COLORS.textSecondary,textAlign:'center',marginTop:8,marginBottom:12},
  confirmationBox:{width:'100%',marginTop:11,backgroundColor:COLORS.surface,borderRadius:15,paddingHorizontal:12},
  detailRow:{minHeight:38,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  detailLabel:{fontSize: 12,color:COLORS.textSecondary},
  detailValue:{fontSize: 12,fontWeight: '700',color:COLORS.textPrimary},
  divider:{height:1,backgroundColor:COLORS.border},
  permissionContainer:{flex:1,backgroundColor:COLORS.background,justifyContent:'center',alignItems:'center',paddingHorizontal:28},
  permissionIcon:{width:64,height:64,borderRadius: 12,backgroundColor:COLORS.primarySoft,alignItems:'center',justifyContent:'center',marginBottom:18},
  permissionTitle:{fontSize: 20,fontWeight: '700',color:COLORS.textPrimary,marginBottom:8,textAlign:'center'},
  permissionSubtitle:{fontSize: 14,lineHeight:20,color:COLORS.textSecondary,textAlign:'center',marginBottom:20},
});
