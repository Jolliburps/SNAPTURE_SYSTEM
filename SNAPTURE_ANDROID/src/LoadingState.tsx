import React,{useEffect,useRef} from 'react';
import {Animated,Easing,StyleSheet,Text,View} from 'react-native';
import Leaf from 'lucide-react-native/icons/leaf';
import {useReducedMotion} from './motion';

export default function LoadingState({label,fill=false,compact=false,dark=false}:{label:string;fill?:boolean;compact?:boolean;dark?:boolean}){
  const reduced=useReducedMotion();
  const scale=useRef(new Animated.Value(1)).current;
  useEffect(()=>{
    scale.setValue(1);
    if(reduced)return;
    const options={duration:700,easing:Easing.inOut(Easing.quad),useNativeDriver:true,isInteraction:false};
    const pulse=Animated.loop(Animated.sequence([
      Animated.timing(scale,{...options,toValue:1.13}),
      Animated.timing(scale,{...options,toValue:1}),
    ]));
    pulse.start();
    return ()=>pulse.stop();
  },[reduced,scale]);
  return <View style={[styles.center,compact && styles.compact,fill && styles.fill]}>
    <Animated.View importantForAccessibility="no-hide-descendants" style={[styles.mark,compact && styles.compactMark,{transform:[{scale}]}]}>
      <Leaf size={compact?17:27} color="#176b45" fill="#d9efdf"/>
    </Animated.View>
    <Text accessibilityLiveRegion="polite" style={[styles.text,dark && styles.lightText]}>{label}</Text>
  </View>;
}

const styles=StyleSheet.create({
  center:{minHeight:96,paddingVertical:12,justifyContent:'center',alignItems:'center',gap:10},
  compact:{minHeight:40,flexDirection:'row',paddingHorizontal:8,paddingVertical:5,gap:8},
  fill:{flexGrow:1},
  mark:{width:52,height:52,borderRadius:16,backgroundColor:'#e6f2e8',alignItems:'center',justifyContent:'center'},
  compactMark:{width:28,height:28,borderRadius:9},
  text:{color:'#4e6559',fontSize:14,textAlign:'center',flexShrink:1},
  lightText:{color:'#f1fff6'},
});
