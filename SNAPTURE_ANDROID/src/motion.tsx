import React,{createContext,useContext,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,Easing,View,type StyleProp,type ViewStyle} from 'react-native';

const ReducedMotion = createContext(true);

export function MotionProvider({children}:{children:React.ReactNode}){
  const [reduced,setReduced]=useState(true);
  useEffect(()=>{
    let current=true;
    let changed=false;
    const subscription=AccessibilityInfo.addEventListener('reduceMotionChanged',value=>{
      changed=true;
      setReduced(value);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(value=>{
      if(current && !changed)setReduced(value);
    }).catch(()=>undefined);
    return ()=>{current=false;subscription.remove();};
  },[]);
  return <ReducedMotion.Provider value={reduced}>{children}</ReducedMotion.Provider>;
}

export const useReducedMotion=()=>useContext(ReducedMotion);

export function ScreenTransition({screen,children,enabled=true,style,tabIndex}:{
  screen:string;children:React.ReactNode;enabled?:boolean;style?:StyleProp<ViewStyle>;tabIndex?:number;
}){
  const reduced=useReducedMotion();
  const progress=useRef(new Animated.Value(1)).current;
  const previous=useRef<string|null>(null);
  const previousTab=useRef<number|undefined>(tabIndex);
  const offset=useRef(new Animated.Value(0)).current;
  useLayoutEffect(()=>{
    const changed=previous.current!==screen;
    const from=previousTab.current;
    previous.current=screen;
    previousTab.current=tabIndex;
    if(!enabled || reduced || !changed){
      progress.setValue(1);
      return;
    }
    offset.setValue(from===undefined || tabIndex===undefined?0:Math.sign(tabIndex-from)*10);
    progress.setValue(0);
    const animation=Animated.timing(progress,{
      toValue:1,duration:140,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false,
    });
    animation.start();
    return ()=>animation.stop();
  },[enabled,offset,progress,reduced,screen,tabIndex]);
  if(!enabled || reduced){
    // Keep the wrapper mounted across preference changes so children retain their state.
    return <Animated.View style={style}>{children}</Animated.View>;
  }
  return <Animated.View style={[style,{
    opacity:progress.interpolate({inputRange:[0,1],outputRange:[.8,1]}),
    transform:[{translateX:Animated.multiply(offset,Animated.subtract(1,progress))},{translateY:progress.interpolate({inputRange:[0,1],outputRange:[4,0]})}],
  }]}>{children}</Animated.View>;
}

export function DisclosureMotion({expanded,children}:{expanded:boolean;children:React.ReactNode}){
  const reduced=useReducedMotion();
  const position=useRef(new Animated.Value(expanded?1:0)).current;
  useEffect(()=>{
    if(reduced){position.setValue(expanded?1:0);return;}
    const animation=Animated.timing(position,{toValue:expanded?1:0,duration:160,useNativeDriver:true,isInteraction:false});
    animation.start();
    return ()=>animation.stop();
  },[expanded,position,reduced]);
  if(reduced)return <View style={{transform:[{rotate:expanded?'180deg':'0deg'}]}}>{children}</View>;
  return <Animated.View style={{transform:[{rotate:position.interpolate({inputRange:[0,1],outputRange:['0deg','180deg']})}]}}>
    {children}
  </Animated.View>;
}
