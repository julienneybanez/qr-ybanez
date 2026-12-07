import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import type { ReactNode } from 'react';
import { COLORS, TYPE } from '@/constants/colors';
export function Section({title,children,subtitle}:{title:string;children:ReactNode;subtitle?:string}){
 return <View style={s.section}><Text accessibilityRole="header" style={s.heading}>{title}</Text>{subtitle?<Text style={s.muted}>{subtitle}</Text>:null}{children}</View>;
}
export function Surface({children}:{children:ReactNode}){return <View style={s.surface}>{children}</View>;}
export function Label({children}:{children:ReactNode}){return <Text style={s.label}>{children}</Text>;}
export function Field({label,...props}:TextInputProps&{label:string}){return <View style={{gap:5}}><Label>{label}</Label><TextInput {...props} accessibilityLabel={label} placeholderTextColor={COLORS.textSecondary} style={[s.input,props.multiline&&{minHeight:100,textAlignVertical:'top'},props.style]}/></View>;}
export function RowAction({title,detail,icon,onPress}:{title:string;detail?:string;icon:keyof typeof Ionicons.glyphMap;onPress:()=>void}){
 return <Pressable accessibilityRole="button" onPress={onPress} style={({pressed})=>[s.row,pressed&&{opacity:.7}]}><Ionicons name={icon} size={23} color={COLORS.primary}/><View style={{flex:1,gap:4}}><Text style={s.label}>{title}</Text>{detail?<Text style={s.muted}>{detail}</Text>:null}</View><Ionicons name="chevron-forward" size={18} color={COLORS.textSecondary}/></Pressable>;
}
export function Pill({label,tone='blue'}:{label:string;tone?:'blue'|'green'|'amber'|'red'}){
 const colors={blue:[COLORS.primarySoft,COLORS.primary],green:[COLORS.successSoft,COLORS.success],amber:[COLORS.warningSoft,COLORS.warning],red:[COLORS.dangerSoft,COLORS.danger]}[tone];
 return <View style={{alignSelf:'flex-start',paddingHorizontal:9,paddingVertical:5,borderRadius:6,backgroundColor:colors[0]}}><Text style={{fontSize:13,fontWeight:'600',color:colors[1]}}>{label}</Text></View>;
}
export function Notice({message,error=false}:{message:string;error?:boolean}){return <View accessibilityRole={error?'alert':undefined} style={{borderRadius:8,padding:12,backgroundColor:error?COLORS.dangerSoft:COLORS.primarySoft}}><Text style={{color:error?COLORS.danger:COLORS.textPrimary,fontSize:14,lineHeight:20}}>{message}</Text></View>;}
const s=StyleSheet.create({section:{gap:12},heading:{fontSize:TYPE.section,fontWeight:'700',color:COLORS.textPrimary},muted:{color:COLORS.textSecondary,fontSize:14,lineHeight:20},surface:{backgroundColor:COLORS.card,borderWidth:1,borderColor:COLORS.border,borderRadius:12,padding:16,gap:12},label:{color:COLORS.textPrimary,fontSize:15,fontWeight:'600'},input:{backgroundColor:COLORS.card,borderColor:COLORS.border,borderWidth:1,borderRadius:8,minHeight:48,padding:12,fontSize:16,color:COLORS.textPrimary},row:{flexDirection:'row',alignItems:'center',gap:14,minHeight:64,borderBottomColor:COLORS.border,borderBottomWidth:StyleSheet.hairlineWidth,paddingVertical:12}});
