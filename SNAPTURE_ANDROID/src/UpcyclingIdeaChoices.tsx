import React, {useState} from 'react';
import {projectFit} from './projectFit';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import type {Recommendation} from './api';
import TutorialPhoto, {PhotoCredits} from './TutorialPhoto';
import {photoFirstRecommendations} from './recommendationOrder';

export type IdeaChoice=Recommendation & {existing_project_id?:number;existing_project_status?:'active'|'completed'};
/** The original material-specific chooser, shared by first selection and change. */
export default function UpcyclingIdeaChoices({material,ideas,onChoose,selectedId,busyId='',error='',changing=false}:{
  material:string;ideas:IdeaChoice[];onChoose?:((id:string)=>void);selectedId?:string;busyId?:string;error?:string;changing?:boolean;
}) {
  const [checking,setChecking]=useState('');
  return <View style={s.section}>
    <Text accessibilityRole="header" style={s.heading}>Upcycling ideas for {material}</Text>
    <Text style={s.note}>Ideas for clean, suitable material. Check its condition and previous contents before starting.</Text>
    {error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:null}
    {photoFirstRecommendations(ideas).map(idea=>{
      const selected=idea.id===selectedId;
      const label=selected?'Current idea':busyId===idea.id?'Saving...':changing && idea.existing_project_id?(idea.existing_project_status==='completed'?'View completed project':'Continue saved project'):`Choose task: ${idea.title}`;
      return <View key={idea.id} style={s.card}>
        <Text style={s.title}>{idea.title}</Text><Text style={s.body}>{idea.summary}</Text>
        <Text style={s.note}>{idea.basis==='educational_catalog'?'Educational catalog suggestion; not expert approval.':idea.review?.review_level==='expert_reviewed'?'Expert-reviewed project. Your reported details still need to fit this project.':'Check whether your item meets the project requirements.'}</Text>
        <TutorialPhoto photo={idea.photos?.finished} label={`${idea.title}: finished-product reference`}/>
        <PhotoCredits photos={idea.photos}/>
        {changing && idea.existing_project_id && !selected?<Text style={s.note}>Already saved for this item. Its progress will be kept.</Text>:null}
        {checking===idea.id?<View>
          <Text style={s.title}>Check project fit</Text>
          <Text style={s.note}>A photo cannot measure actual size or how much usable material you have. Check before starting.</Text>
          {projectFit(idea).map(line=><Text key={line} style={s.body}>{'\u2022 '}{line}</Text>)}
          <Pressable accessibilityRole="button" accessibilityLabel="Confirm project fit" disabled={Boolean(busyId)} onPress={()=>onChoose?.(idea.id)} style={s.action}><Text style={s.actionText}>It fits my material - start project</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose a different idea" disabled={Boolean(busyId)} onPress={()=>setChecking('')}><Text style={s.note}>Not a fit - choose another idea</Text></Pressable>
        </View>:null}
        {onChoose && checking!==idea.id?<Pressable accessibilityRole="button" accessibilityLabel={selected?`Current idea: ${idea.title}`:`Choose task: ${idea.title}`} accessibilityState={{selected}} disabled={selected || Boolean(busyId)} onPress={()=>{if(changing && idea.existing_project_id)onChoose(idea.id);else setChecking(idea.id);}} style={[s.action,(selected || Boolean(busyId)) && s.disabled]}><Text style={s.actionText}>{label}</Text></Pressable>:null}
      </View>;
    })}
  </View>;
}
const s=StyleSheet.create({section:{marginTop:18},heading:{fontSize:21,lineHeight:29,fontWeight:'700',color:'#143f30',marginBottom:8},card:{padding:16,borderWidth:1,borderColor:'#cce2cf',backgroundColor:'#f1f8ef',borderRadius:16,marginTop:12},title:{fontSize:19,lineHeight:27,fontWeight:'700',color:'#143f30',marginVertical:8},body:{fontSize:16,lineHeight:25,color:'#35483e',marginBottom:8},note:{fontSize:14,lineHeight:22,color:'#57645d',marginBottom:8},error:{color:'#a12020',fontSize:15,lineHeight:23,marginVertical:10},action:{minHeight:48,justifyContent:'center',backgroundColor:'#176b45',borderRadius:12,padding:12,marginTop:10},actionText:{fontSize:16,lineHeight:23,color:'#fff',fontWeight:'700',textAlign:'center'},disabled:{opacity:.5}});
