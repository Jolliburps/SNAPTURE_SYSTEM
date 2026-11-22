import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Text from './PublicText';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import type { IdeaReference } from './api';
import IdeaDetails, { ideaStatus } from './IdeaDetails';
import TutorialPhoto from './TutorialPhoto';

export default function MaterialIdeaReferences({ideas,material,label,heading,showThumbnails=false}:{
  ideas:IdeaReference[];material:string;label:string;heading?:string;showThumbnails?:boolean;
}) {
  const [expanded,setExpanded]=useState<Record<string,boolean>>({});
  if(!ideas.length)return null;
  return <View>{heading?<Text accessibilityRole="header" style={[s.title,s.sectionHeading]}>{heading}</Text>:null}{ideas.map(reference=>{
    const idea={...reference,material,guideLabel:label};
    const isExpanded=Boolean(expanded[idea.id]);
    return <View key={idea.id} style={s.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Read idea: ${idea.title}`} accessibilityState={{expanded:isExpanded}} onPress={()=>setExpanded(previous=>({...previous,[idea.id]:!previous[idea.id]}))}>
        {showThumbnails && !isExpanded && idea.photos?.finished.url?<TutorialPhoto photo={idea.photos.finished} label={`${idea.title}: finished product`}/>:null}
        <View style={s.header}>
          <View style={s.copy}><Text style={s.title}>{idea.title}</Text><Text style={s.badge}>{ideaStatus(idea)}</Text></View>
          {isExpanded?<ChevronUp size={22} color="#176b45"/>:<ChevronDown size={22} color="#176b45"/>}
        </View>
      </Pressable>
      {isExpanded?<IdeaDetails idea={idea} showHeading={false}/>:null}
    </View>;
  })}</View>;
}
const s=StyleSheet.create({card:{padding:16,borderRadius:16,borderWidth:1,borderColor:'#dce9df',backgroundColor:'#fff',marginBottom:12},header:{minHeight:56,flexDirection:'row',alignItems:'center',gap:10},copy:{flex:1,minWidth:0},title:{fontSize:17,lineHeight:25,fontWeight:'700',color:'#143f30'},sectionHeading:{marginBottom:12},badge:{fontSize:14,lineHeight:22,color:'#71511b',marginTop:5,marginBottom:10}});
