import React, {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Pressable,StyleSheet,View,useWindowDimensions,type NativeScrollEvent,type NativeSyntheticEvent,type ScrollViewInstance,type StyleProp,type ViewStyle} from 'react-native';
import Text from './PublicText';
import {u} from './UpcyclingUI';
import {useReducedMotion} from './motion';

type Card = {key:string; render:(nearby:boolean)=>React.ReactNode};

export default function SwipeCards({cards, name, disabled=false, autoAdvance=false, progressAtTop=false, style, cardStyle, children}:{
  cards:Card[]; name:string; disabled?:boolean; autoAdvance?:boolean; progressAtTop?:boolean;
  style?:StyleProp<ViewStyle>;
  cardStyle?:StyleProp<ViewStyle>;
  children?:(index:number,goTo:(page:number)=>void)=>React.ReactNode;
}) {
  const reduced=useReducedMotion();
  const {width:windowWidth}=useWindowDimensions();
  const [layoutWidth,setLayoutWidth]=useState(0);
  const [index,setIndex]=useState(0);
  const [paused,setPaused]=useState(false);
  const width=Math.max(1,layoutWidth || windowWidth);
  const active=useRef(0);
  const pager=useRef<ScrollViewInstance>(null);
  const scrollX=useRef(new Animated.Value(0)).current;
  const pageCount=cards.length;
  const onScroll=useMemo(()=>reduced?undefined:Animated.event(
    [{nativeEvent:{contentOffset:{x:scrollX}}}],{useNativeDriver:true},
  ),[reduced,scrollX]);
  const cardMotions=useMemo(()=>Array.from({length:pageCount},(_,page)=>{
    if(reduced)return null;
    const inputRange=[(page-1)*width,page*width,(page+1)*width];
    return {transform:[
      {translateX:scrollX.interpolate({inputRange,outputRange:[-24,0,24],extrapolate:'clamp'})},
      {scale:scrollX.interpolate({inputRange,outputRange:[.95,1,.95],extrapolate:'clamp'})},
    ]};
  }),[pageCount,reduced,scrollX,width]);
  const selectPage=(page:number)=>{
    active.current=page;
    setIndex(page);
  };
  useLayoutEffect(()=>{
    const page=Math.min(active.current,Math.max(0,pageCount-1));
    selectPage(page);
    const offset=page*width;
    scrollX.setValue(offset);
    pager.current?.scrollTo({x:offset,animated:false});
  },[pageCount,width,scrollX]);
  const goTo=useCallback((page:number)=>{
    if(disabled || page===active.current || page<0 || page>=pageCount)return;
    const animate=!reduced && Math.abs(page-active.current)===1;
    selectPage(page);
    pager.current?.scrollTo({x:page*width,animated:animate});
  },[disabled,pageCount,reduced,width]);
  const canAutoAdvance=autoAdvance && !reduced && pageCount>1;
  useEffect(()=>{
    if(!canAutoAdvance || disabled || paused || !layoutWidth)return;
    const timer=setTimeout(()=>goTo((index+1)%pageCount),4500);
    return ()=>clearTimeout(timer);
  },[canAutoAdvance,disabled,goTo,index,layoutWidth,pageCount,paused]);
  const settle=(event:NativeSyntheticEvent<NativeScrollEvent>)=>{
    if(disabled)return;
    const page=Math.round(event.nativeEvent.contentOffset.x/width);
    selectPage(Math.max(0,Math.min(pageCount-1,page)));
  };
  const progress=<View style={s.progress}>
    {pageCount>1?<View style={s.dots}>{cards.map(({key},page)=><Pressable key={key} accessibilityRole="button"
      accessibilityLabel={`Go to ${name} page ${page+1}`} accessibilityState={{selected:index===page,disabled}}
      disabled={disabled} onPress={()=>{if(canAutoAdvance)setPaused(true);goTo(page);}} style={s.dotButton}>
      <View style={[s.indicator,index===page && s.currentIndicator]}/>
    </Pressable>)}</View>:null}
    <Text style={u.small} accessibilityLiveRegion={canAutoAdvance && !paused?'none':'polite'}>{Math.min(index+1,pageCount)} of {pageCount}</Text>
  </View>;

  return <View style={style} testID={`${name}-viewport`} onLayout={event=>setLayoutWidth(event.nativeEvent.layout.width)}>
    {progressAtTop && progress}
    <Animated.ScrollView ref={pager} horizontal pagingEnabled disableIntervalMomentum decelerationRate="fast"
      scrollEnabled={!disabled && pageCount>1} showsHorizontalScrollIndicator={false} overScrollMode="never" removeClippedSubviews={false}
      style={s.pager} testID={`${name}-pager`} scrollEventThrottle={16}
      onScroll={onScroll}
      onScrollBeginDrag={canAutoAdvance?()=>setPaused(true):undefined}
      onScrollEndDrag={event=>{
        const offset=event.nativeEvent.contentOffset.x;
        if(Math.abs(offset-Math.round(offset/width)*width)<1)settle(event);
      }}
      onMomentumScrollEnd={settle}>
      {cards.map(({key,render},page)=>{
        const nearby=Math.abs(index-page)<=1;
        return <View key={key} style={[s.slide,{width}]} importantForAccessibility={index===page?'auto':'no-hide-descendants'} accessibilityElementsHidden={index!==page}>
          <View style={s.stack}>
            <View style={s.backCard} importantForAccessibility="no-hide-descendants"/>
            <Animated.View style={[s.card,cardStyle,nearby && cardMotions[page]]}>{render(nearby)}</Animated.View>
          </View>
        </View>;
      })}
    </Animated.ScrollView>
    {!progressAtTop && progress}
    {children?.(index,goTo)}
  </View>;
}

const s=StyleSheet.create({
  pager:{flexGrow:0,direction:'ltr'},
  slide:{paddingHorizontal:9,paddingTop:6,paddingBottom:16},
  stack:{flex:1},
  backCard:{position:'absolute',top:11,bottom:-7,left:10,right:10,borderRadius:23,backgroundColor:'#dcebe1',borderWidth:1,borderColor:'#cfe0d4'},
  card:{flex:1,borderRadius:23,backgroundColor:'#fff',borderWidth:1,borderColor:'#dce9df',padding:14,elevation:4,shadowColor:'#15392b',shadowOpacity:.15,shadowRadius:9,shadowOffset:{width:0,height:4}},
  progress:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:9,gap:6},
  dots:{flexDirection:'row',flexShrink:1},
  dotButton:{flexShrink:1,width:40,minHeight:44,alignItems:'center',justifyContent:'center'},
  indicator:{backgroundColor:'#b5c9bd',width:7,height:7,borderRadius:4},
  currentIndicator:{backgroundColor:'#176b45',width:18},
});
