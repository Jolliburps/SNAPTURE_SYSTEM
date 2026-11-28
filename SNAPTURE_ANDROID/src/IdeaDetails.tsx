import React, {useState} from 'react';
import { StyleSheet, View } from 'react-native';
import Text from './PublicText';
import type { Idea } from './projectData';
import TutorialPhoto, {PhotoCredits} from './TutorialPhoto';
import {Action, u} from './UpcyclingUI';

export function ideaStatus(idea:Idea) {
  if(idea.status==='educational')return 'Educational idea · not expert-approved';
  return idea.status==='awaiting_review'?'Awaiting review':idea.status==='source_checked'?'General reference · not expert-approved':'Expert-reviewed project';
}

export function CompactIdeaDetails({idea,showSummary=true}:{
  idea:Pick<Idea,'title'|'summary'|'conditions'|'materials'|'steps'|'photos'|'safety_note'> & {status?:string;requirements?:{tools?:string[];additional_materials?:string[]}};showSummary?:boolean;
}) {
  const [panel,setPanel]=useState<'materials'|'steps'|null>(null);
  const [step,setStep]=useState(0);
  const stepCount=idea.steps.length;
  const materials=[...new Set([...idea.materials,...(idea.requirements?.additional_materials || [])])];
  const tools=idea.requirements?.tools || [];
  const hasMaterials=materials.length>0 || tools.length>0 || !!idea.conditions?.length;

  return <View>
    {showSummary && idea.summary?<Text style={s.body}>{idea.summary}</Text>:null}
    {idea.safety_note?<Text style={s.notice}>{idea.safety_note}</Text>:null}
    {idea.status==='awaiting_review'?<Text style={s.notice}>Do not begin this concept.</Text>:<>
      {hasMaterials?<Action title="Materials and checks" expanded={panel==='materials'}
        onPress={()=>setPanel(current=>current==='materials'?null:'materials')}/>:null}
      {panel==='materials'?<View>
        {materials.map((line,index)=><Text key={`material-${index}`} style={s.body}>• {line}</Text>)}
        {tools.length>0 && <Text style={s.heading}>Required tools</Text>}
        {tools.map((line,index)=><Text key={`tool-${index}`} style={s.body}>• {line}</Text>)}
        {idea.conditions?.map((line,index)=><Text key={`check-${index}`} style={s.body}>• {line}</Text>)}
      </View>:null}
      {stepCount?<Action title="View steps" expanded={panel==='steps'}
        onPress={()=>setPanel(current=>current==='steps'?null:'steps')}/>:null}
      {panel==='steps'?<View>
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={s.heading}>Step {step+1} of {stepCount}</Text>
        <Text style={s.body}>{idea.steps[step]}</Text>
        {idea.photos?.steps.filter(photo=>photo.step_index===step).map((photo,index)=>
          <TutorialPhoto key={index} photo={photo} label={`${idea.title}: step ${step+1} reference`}/>)}
        {stepCount>1?<View style={u.buttonRow}>
          <View style={u.buttonSlot}><Action title="Previous step" label="Previous" disabled={step===0} onPress={()=>setStep(step-1)}/></View>
          <View style={u.buttonSlot}><Action title="Next step" label="Next" disabled={step===stepCount-1} onPress={()=>setStep(step+1)}/></View>
        </View>:null}
      </View>:null}
      <PhotoCredits photos={idea.photos}/>
    </>}
  </View>;
}

export default function IdeaDetails({idea,showHeading=true}:{idea:Idea;showHeading?:boolean}) {
  const pending=idea.status==='awaiting_review';
  return <View>
    {showHeading?<>
      <Text style={s.title}>{idea.title}</Text>
      {idea.material?<Text style={s.body}>{`Material: ${idea.material}`}</Text>:null}
    </>:null}
    <Text style={s.badge}>{ideaStatus(idea)}</Text>
    <Text style={s.body}>{idea.summary}</Text>
    {!pending?<TutorialPhoto photo={idea.photos?.finished} label={`${idea.title}: finished-product reference`}/>:null}
    {idea.status?<Text style={s.notice}>This is not a recommendation assessed for your scanned item or CESD approval. {pending?'Do not begin this concept; instructions are not yet published.':'Check the material, its condition and previous contents before considering reuse.'}</Text>:null}
    {idea.safety_note?<Text style={s.notice}>{idea.safety_note}</Text>:null}
    {idea.conditions?.length?<><Text style={s.heading}>Conditions to check</Text>{idea.conditions.map((line,index)=><Text key={index} style={s.body}>• {line}</Text>)}</>:null}
    {!pending && idea.materials.length?<><Text style={s.heading}>Materials</Text>{idea.materials.map((line,index)=><Text key={index} style={s.body}>• {line}</Text>)}</>:null}
    {!pending && idea.steps.length?<><Text style={s.heading}>{idea.status?'Reference steps':'Steps'}</Text>{idea.steps.map((line,index)=><View key={index}><Text style={s.body}>{index+1}. {line}</Text>{idea.photos?.steps.filter(photo=>photo.step_index===index).map((photo,i)=><TutorialPhoto key={i} photo={photo} label={`${idea.title}: step ${index+1} reference`}/>)}</View>)}</>:null}
    {!pending?<PhotoCredits photos={idea.photos}/>:null}
    <Text style={s.source}>{idea.status?'Read-only idea. Saving or starting a tracked project requires a separately published expert-reviewed recommendation matching the item.':'Select a recommendation after scanning to save it. Open Projects to continue it when you are ready.'}</Text>
  </View>;
}
const s=StyleSheet.create({title:{fontSize:23,lineHeight:31,color:'#143f30',fontWeight:'800',marginBottom:12},badge:{fontSize:14,lineHeight:22,fontWeight:'700',color:'#176b45',marginBottom:12},body:{fontSize:16,lineHeight:25,color:'#35483e',marginBottom:10},notice:{fontSize:15,lineHeight:23,color:'#71511b',backgroundColor:'#fff3dc',padding:12,borderRadius:12,marginBottom:12},heading:{fontSize:18,fontWeight:'700',color:'#143f30',marginTop:14,marginBottom:10},source:{fontSize:14,lineHeight:22,color:'#57645d',marginVertical:10}});
