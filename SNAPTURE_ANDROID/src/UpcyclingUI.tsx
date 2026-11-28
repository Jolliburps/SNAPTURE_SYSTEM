import React,{useEffect,useState} from 'react';
import {ActivityIndicator,Image,Pressable,StyleSheet,Text as NativeText,TextInput,View,type ImageStyle,type StyleProp,type ViewStyle} from 'react-native';
import Text from './PublicText';
import {getStoredToken,imageUrl} from './api';
import type {LucideIcon} from 'lucide-react-native';
import Leaf from 'lucide-react-native/icons/leaf';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import RotateCw from 'lucide-react-native/icons/rotate-cw';
import {DisclosureMotion,useReducedMotion} from './motion';

export function ScreenHeader({onBack,onRefresh,disabled=false,backLabel='Profile',backAccessibilityLabel='Back to profile'}:{onBack:()=>void;onRefresh?:()=>void;disabled?:boolean;backLabel?:string;backAccessibilityLabel?:string}){
  return <View style={u.screenHeader}>
    <Pressable accessibilityRole="button" accessibilityLabel={backAccessibilityLabel} disabled={disabled} onPress={onBack} style={({pressed})=>[u.headerControl,disabled && {opacity:.4},pressed && {opacity:.7}]}>
      <ChevronLeft size={20} color="#176b45"/><Text style={u.headerText}>{backLabel}</Text>
    </Pressable>
    {onRefresh?<Pressable accessibilityRole="button" accessibilityLabel="Refresh my upcycling records" disabled={disabled} onPress={onRefresh} style={({pressed})=>[u.headerControl,disabled && {opacity:.4},pressed && {opacity:.7}]}>
      <RotateCw size={16} color="#176b45"/><Text style={u.headerText}>Refresh</Text>
    </Pressable>:null}
  </View>;
}

export function Action({title,onPress,disabled=false,variant='secondary',label,expanded,icon:Icon,style}:{title:string;onPress:()=>void;disabled?:boolean;variant?:'primary'|'secondary'|'ghost'|'danger';label?:string;expanded?:boolean;icon?:LucideIcon;style?:StyleProp<ViewStyle>}){
  const reduced=useReducedMotion();
  const iconColor=variant==='primary'?'#fff':'#176b45';
  return <Pressable accessibilityRole="button" accessibilityLabel={title}
    accessibilityState={{disabled,...(expanded===undefined?{}:{expanded})}} disabled={disabled} onPress={onPress}
    android_ripple={reduced?undefined:{color:variant==='primary'?'#ffffff28':'#176b4520',foreground:true}}
    style={({pressed})=>[u.action,variant==='primary' && u.primary,variant==='ghost' && u.ghost,variant==='danger' && u.danger,style,disabled && {opacity:.4},pressed && !disabled && {opacity:.8}]}>
    {Icon && <Icon size={19} color={iconColor} accessible={false}/>}
    <Text style={[u.link,variant==='primary' && {color:'#fff'},variant==='danger' && {color:'#a13c33'}]}>{label || title}</Text>
    {expanded!==undefined && <View style={u.actionIcon}>
      <DisclosureMotion expanded={expanded}><ChevronDown size={19} color={iconColor}/></DisclosureMotion>
    </View>}
  </Pressable>;
}
export function Chip({title,selected,onPress,disabled=false,label,style,verbatim=false,icon:Icon}:{title:string;selected:boolean;onPress:()=>void;disabled?:boolean;label?:string;style?:StyleProp<ViewStyle>;verbatim?:boolean;icon?:LucideIcon}){
  const reduced=useReducedMotion();
  const Label=verbatim?NativeText:Text;
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress}
    android_ripple={reduced?undefined:{color:selected?'#ffffff28':'#176b4520',foreground:true}}
    style={[u.chip,style,selected && u.chipActive,disabled && {opacity:.45}]}>
    {Icon && <View style={u.chipIcon}><Icon size={16} color={selected?'#fff':'#4d6454'} accessible={false}/></View>}
    <Label style={[u.chipText,selected && {color:'#fff'}]}>{label || title}</Label>
  </Pressable>;
}
export function Hero({eyebrow,title,subtitle}:{eyebrow:string;title:string;subtitle:string}){return <View style={u.hero}><View style={u.heroTop}><View style={u.heroMark}><Leaf size={19} color="#176b45"/></View><Text style={u.eyebrow}>{eyebrow}</Text></View><Text accessibilityRole="header" style={u.heroTitle}>{title}</Text><Text style={u.heroSubtitle}>{subtitle}</Text></View>;}
export function Badge({text,positive=false}:{text:string;positive?:boolean}){return <View style={[u.badge,positive && {backgroundColor:'#e1f2e7'}]}><View style={[u.dot,positive && {backgroundColor:'#28764b'}]}/><Text style={[u.badgeText,positive && {color:'#246542'}]}>{text}</Text></View>;}
export function Field({label,value,onChange,numeric=false,placeholder,editable=true}:{label:string;value:string;onChange:(v:string)=>void;numeric?:boolean;placeholder?:string;editable?:boolean}){return <View style={u.field}><Text style={u.fieldLabel}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={editable} keyboardType={numeric?'decimal-pad':'default'} placeholder={placeholder} placeholderTextColor="#89978f" maxLength={160} style={u.input}/></View>;}
export function PrivatePhoto({path,label,compact=false,style}:{
  path:string;label:string;compact?:boolean;style?:StyleProp<ImageStyle & ViewStyle>;
}){
  const [token,setToken]=useState<string|null>(null);
  useEffect(()=>{let active=true;getStoredToken().then(t=>{if(active)setToken(t);});return()=>{active=false;};},[]);
  const frame=[u.photo,compact && {height:64,marginVertical:0,borderRadius:10},style];
  return token
    ? <Image accessibilityLabel={label} source={{uri:imageUrl(path),headers:{Authorization:`Bearer ${token}`}}} resizeMode="contain" style={frame}/>
    : <View accessibilityLabel={`Loading ${label}`} style={[...frame,{alignItems:'center',justifyContent:'center'}]}><ActivityIndicator size="small" color="#477052"/></View>;
}
export const u=StyleSheet.create({
  chipIcon:{flexShrink:0,marginRight:6},
  screen:{flex:1},
  safeArea:{flex:1,backgroundColor:'#f7f9f5'},screenHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,minHeight:44,marginBottom:12},headerControl:{minHeight:44,flexDirection:'row',alignItems:'center',gap:5,paddingHorizontal:2},headerText:{fontSize:14,lineHeight:21,fontWeight:'700',color:'#176b45'},hubTabs:{flexDirection:'row',flexWrap:'wrap',gap:10,marginBottom:16,alignItems:'stretch'},hubTab:{flexBasis:'45%',flexGrow:1,minWidth:0},hubTabButton:{flex:1},
  page:{padding:20,paddingBottom:45,backgroundColor:'#f7f9f5',flexGrow:1},title:{fontSize:26,lineHeight:33,fontWeight:'800',color:'#143f30',marginBottom:12},heading:{fontSize:18,lineHeight:25,fontWeight:'700',color:'#143f30',marginVertical:10},body:{fontSize:15,lineHeight:23,color:'#35483e',marginBottom:6},small:{fontSize:13,lineHeight:20,color:'#63756a',marginBottom:8},
  hero:{backgroundColor:'#e8f1e5',padding:22,borderRadius:24,marginBottom:18},heroTop:{flexDirection:'row',alignItems:'center',gap:9,marginBottom:14},heroMark:{backgroundColor:'#fff',width:34,height:34,borderRadius:12,alignItems:'center',justifyContent:'center'},eyebrow:{fontSize:11,letterSpacing:1.5,fontWeight:'800',color:'#477052',textTransform:'uppercase'},heroTitle:{fontSize:28,lineHeight:34,fontWeight:'800',color:'#143f30',marginBottom:8},heroSubtitle:{fontSize:14,lineHeight:22,color:'#4d6655'},
  card:{padding:18,borderWidth:1,borderColor:'#e0e8df',backgroundColor:'#fff',borderRadius:20,marginVertical:10},section:{marginTop:12,marginBottom:16},sectionHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:12},action:{minHeight:54,paddingHorizontal:16,paddingVertical:14,borderRadius:14,borderWidth:1,borderColor:'transparent',backgroundColor:'#edf3e9',marginVertical:8,justifyContent:'center',alignItems:'center',flexDirection:'row',gap:10},primary:{backgroundColor:'#176b45'},ghost:{backgroundColor:'transparent'},danger:{backgroundColor:'#fbefeb'},link:{color:'#176b45',fontWeight:'700',fontSize:14,lineHeight:21,textAlign:'center',flexShrink:1},actionIcon:{width:20,height:20,alignItems:'center',justifyContent:'center',flexShrink:0},
  field:{marginVertical:10},fieldLabel:{fontSize:13,fontWeight:'600',lineHeight:19,color:'#42584b',marginBottom:9},input:{borderWidth:1,borderColor:'#d8e2d7',borderRadius:12,paddingHorizontal:14,paddingVertical:12,color:'#143f30',backgroundColor:'#fafcf9',fontSize:15,minHeight:48},error:{color:'#9c352c',backgroundColor:'#fff0eb',borderRadius:12,padding:12,marginVertical:10,fontSize:14,lineHeight:21},photo:{width:'100%',height:220,backgroundColor:'#edf3ef',marginVertical:10,borderRadius:16},row:{flexDirection:'row',flexWrap:'wrap',columnGap:10,rowGap:12,alignItems:'center',marginVertical:8},buttonRow:{flexDirection:'row',gap:12,marginVertical:8,alignItems:'stretch'},buttonSlot:{flex:1,minWidth:0},statusSlot:{minHeight:28,justifyContent:'center',marginBottom:6},
  chip:{minHeight:46,maxWidth:'100%',borderRadius:14,paddingHorizontal:14,paddingVertical:12,borderWidth:1,borderColor:'#dce6d8',backgroundColor:'#fff',flexDirection:'row',alignItems:'center',justifyContent:'center',flexShrink:1},chipActive:{backgroundColor:'#176b45',borderColor:'#176b45'},chipText:{fontSize:13,lineHeight:19,fontWeight:'600',color:'#4d6454',flexShrink:1,textAlign:'center'},badge:{alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:10,paddingVertical:6,borderRadius:20,backgroundColor:'#fff3db',marginBottom:8},badgeText:{fontSize:11,fontWeight:'700',color:'#826327'},dot:{width:6,height:6,borderRadius:3,backgroundColor:'#ad852f'},
  progressTrack:{height:7,borderRadius:6,backgroundColor:'#e0e8dd',overflow:'hidden',marginVertical:12},progressFill:{height:7,borderRadius:6,backgroundColor:'#176b45'},stepCircle:{height:32,width:32,borderRadius:16,alignItems:'center',justifyContent:'center',backgroundColor:'#e8eee5'},stepCircleActive:{backgroundColor:'#176b45'},stepNumber:{fontSize:13,fontWeight:'700',color:'#5d725f'},empty:{padding:24,alignItems:'center',backgroundColor:'#edf3e9',borderRadius:20,marginTop:12,gap:8},count:{fontSize:26,fontWeight:'800',color:'#143f30'},stat:{flex:1,backgroundColor:'#fff',padding:14,borderRadius:16,borderWidth:1,borderColor:'#e0e8df'},
});
