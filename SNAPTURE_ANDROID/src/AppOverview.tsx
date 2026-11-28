import React, {useRef,useState} from 'react';
import {ScrollView,StyleSheet,View,useWindowDimensions} from 'react-native';
import Camera from 'lucide-react-native/icons/camera';
import Recycle from 'lucide-react-native/icons/recycle';
import Sprout from 'lucide-react-native/icons/sprout';
import ScanLine from 'lucide-react-native/icons/scan-line';
import Check from 'lucide-react-native/icons/check';
import Leaf from 'lucide-react-native/icons/leaf';
import Text from './PublicText';
import {Action,u} from './UpcyclingUI';
import SwipeCards from './SwipeCards';

const pages = [
  {title:'Scan a household item', detail:'Take a photo to see what kind of material you have.', Icon:Camera, Accent:ScanLine, colors:{ink:'#14583d',base:'#dcf0e3',rim:'#c0e4ce',badge:'#f5ffef'}},
  {title:'Know what to do next', detail:'See whether you can reuse it or should keep it separate for collection.', Icon:Recycle, Accent:Check, colors:{ink:'#1d516b',base:'#deedf4',rim:'#bfdbe9',badge:'#f4fcff'}},
  {title:'Make something useful', detail:'Find an upcycling project for your material and follow its steps.', Icon:Sprout, Accent:Leaf, colors:{ink:'#73521e',base:'#f5ebd0',rim:'#ecd895',badge:'#fffaf0'}},
];

export default function AppOverview({onFinish}:{onFinish:()=>Promise<void>}) {
  const {width,height}=useWindowDimensions();
  const illustrationHeight=Math.max(192,Math.min(320,Math.round(width*.74),Math.round(height*.43)));
  const iconSize=Math.round(illustrationHeight*.65);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const finishing=useRef(false);
  const finish=async()=>{
    if(finishing.current)return;
    finishing.current=true;
    setBusy(true);
    setError('');
    try{await onFinish();}
    catch(reason){setError(reason instanceof Error?reason.message:'Could not save your choice. Try again.');}
    finally{finishing.current=false;setBusy(false);}
  };
  return <ScrollView contentContainerStyle={[u.page,styles.page]}>
    <View style={styles.header}>
      <Leaf size={24} color="#176b45" fill="#d9efdf" accessible={false} />
      <Text accessibilityRole="header" style={styles.brand}>SNAPTURE</Text>
    </View>
    <View style={styles.carouselArea}>
      <SwipeCards name="overview" disabled={busy} cards={pages.map(({title,detail,Icon,Accent,colors})=>({key:title,render:()=><>
          <View style={[styles.illustration,{height:illustrationHeight,backgroundColor:colors.base}]} importantForAccessibility="no-hide-descendants">
            <View style={[styles.wave,{backgroundColor:colors.rim}]}/>
            <View style={styles.artwork}>
              <View style={[styles.icon,{width:iconSize,height:iconSize,borderRadius:iconSize/2,backgroundColor:colors.badge}]}><Icon size={Math.round(iconSize*.54)} strokeWidth={1.6} color={colors.ink}/></View>
              <View style={[styles.badge,{backgroundColor:colors.ink}]}><Accent size={25} color="#fff"/></View>
            </View>
          </View>
          <Text accessibilityRole="header" style={[u.title,styles.cardTitle]}>{title}</Text>
          <Text style={u.body}>{detail}</Text>
      </>}))}>
        {index=>{
          const last=index===pages.length-1;
          return <View style={styles.controls}>
            {!last?<Text style={styles.swipeHint}>Swipe or tap a dot to continue.</Text>:null}
            {error?<Text accessibilityRole="alert" style={u.error}>{error}</Text>:null}
            {last?<Action title="Start" variant="primary" disabled={busy} onPress={()=>{void finish();}}/>:null}
            {!last?<Action title="Skip" variant="ghost" disabled={busy} onPress={()=>{void finish();}}/>:null}
          </View>;
        }}
      </SwipeCards>
    </View>
  </ScrollView>;
}

const styles=StyleSheet.create({
  page:{paddingHorizontal:7,paddingTop:16,paddingBottom:16},
  header:{flexDirection:'row',alignItems:'center',gap:9,marginHorizontal:9,marginBottom:10},
  brand:{fontSize:22,fontWeight:'800',letterSpacing:2,color:'#176b45'},
  carouselArea:{flexGrow:1,justifyContent:'center'},
  illustration:{borderRadius:18,overflow:'hidden',alignItems:'center',justifyContent:'center',marginBottom:14},
  cardTitle:{fontSize:23,lineHeight:29,marginBottom:7},
  wave:{position:'absolute',width:'128%',height:95,borderRadius:48,bottom:-56,transform:[{rotate:'-9deg'}]},
  artwork:{alignItems:'center',justifyContent:'center'},
  icon:{alignItems:'center',justifyContent:'center'},
  badge:{position:'absolute',right:-17,bottom:0,width:46,height:46,borderRadius:23,alignItems:'center',justifyContent:'center'},
  controls:{paddingHorizontal:9},
  swipeHint:{color:'#526a5d',fontSize:14,lineHeight:20,marginBottom:8},
});
