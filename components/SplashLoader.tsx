import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { COLORS } from '@/constants/colors';
export default function SplashLoader() {
  return <View style={styles.root}>
    <Image source={require('../assets/images/icon.png')} style={styles.logo}/>
    <Text style={styles.title}>Presense</Text>
    <Text style={styles.subtitle}>Presence powered by intelligence.</Text>
    <ActivityIndicator color={COLORS.primary} style={{marginTop:32}} accessibilityLabel="Loading Presense"/>
  </View>;
}
const styles=StyleSheet.create({root:{flex:1,backgroundColor:COLORS.card,alignItems:'center',justifyContent:'center',padding:24},logo:{height:96,width:96,borderRadius:20},title:{fontSize:32,fontWeight:'700',color:COLORS.navy,marginTop:16},subtitle:{fontSize:14,color:COLORS.textSecondary,marginTop:6}});
