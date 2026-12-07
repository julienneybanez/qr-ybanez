import { StyleSheet, Text, View } from 'react-native';
import { COLORS, TYPE } from '@/constants/colors';

export default function PageHeader({title, subtitle}:{title:string;subtitle?:string}) {
  return <View style={styles.header}>
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
  </View>;
}
const styles=StyleSheet.create({
  header:{backgroundColor:COLORS.navy,paddingHorizontal:20,paddingVertical:16},
  title:{color:COLORS.textOnPrimary,fontSize:TYPE.title,fontWeight:'700',letterSpacing:-.6},
  subtitle:{color:'#DCE6FF',fontSize:TYPE.caption,marginTop:4},
});
