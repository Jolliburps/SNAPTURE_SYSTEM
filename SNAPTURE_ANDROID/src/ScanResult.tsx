import React,{useEffect,useRef,useState} from 'react';
import {BackHandler,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import Text from './PublicText';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import Trash from 'lucide-react-native/icons/trash';
import Bookmark from 'lucide-react-native/icons/bookmark';
import Camera from 'lucide-react-native/icons/camera';
import {imageUrl,type Prediction,type PreviewMaterialScore} from './api';
import {saveRecommendations,upcyclingRequest,type Suggestions,type VisualAssessment} from './upcyclingApi';
import {Action,PrivatePhoto,Processing,ReviewablePhoto,Badge,ScreenHeader,u} from './UpcyclingUI';
import SuitabilityProjects from './SuitabilityProjects';
import {MATERIAL_NAMES,SCAN_MATERIAL_NAMES,materialReview} from './detectionPresentation';
import {BATCH_INSPECTION} from './BatchInspection';

type BatchWarning={usable:number;excluded:number};
export type ResultSnapshot={prediction:Prediction;classification:{kind:string;title?:string;reason:string;next_action?:string;batch_warning?:BatchWarning;paper_batch_warning?:BatchWarning};object:string;photos:Array<{view:string;image_url:string|null}>;visual:VisualAssessment;suggestions:Suggestions;material_match_scores?:PreviewMaterialScore[]};
export default function ScanResult({prediction,historical=false,onBack,onRetry,onChange,onSaved}:{prediction:Prediction;historical?:boolean;onBack:()=>void;onRetry:()=>void;onChange?:(p:Prediction)=>void;onSaved?:()=>void}){
  const [snapshot,setSnapshot]=useState<ResultSnapshot|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[index,setIndex]=useState(0),[attempt,setAttempt]=useState(0);
  const [currentMatches,setCurrentMatches]=useState(false);
  const [showDetails,setShowDetails]=useState(false),[saving,setSaving]=useState(false),[saveError,setSaveError]=useState('');
  const saveLock=useRef(false);
  useEffect(()=>{let active=true;setLoading(true);setError('');upcyclingRequest<{snapshot:ResultSnapshot|null;current_batch?:ResultSnapshot;current_paper_batch?:ResultSnapshot}>(`predictions/${prediction.id}/result/`).then(r=>{if(active)setSnapshot(r.current_batch ?? r.current_paper_batch ?? r.snapshot);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[prediction.id,attempt]);
  const p=historical?(snapshot?.prediction || prediction):prediction;
  const currentHazard=prediction.waste_identifier?.category==='C' || prediction.previous_contents==='Chemical or cleaning product';
  const kind=(!historical && currentHazard?'hazardous':null) || snapshot?.classification.kind ||
    (p.waste_identifier?.category==='C'?'hazardous':p.recognition?.status!=='supported'?'unsupported':'supported');
  const displayKind=kind==='supported' && !(p.decision in MATERIAL_NAMES)?'unsupported':kind;
  const canCheckCurrent=historical && displayKind==='supported' && !!snapshot?.visual?.scan_details?.condition_policy;
  const batchWarning=snapshot?.classification.batch_warning ?? snapshot?.classification.paper_batch_warning;
  const showSavedMatches=historical && !currentMatches && !batchWarning;
  const review=materialReview(p);
  const guidedPhotos=!!snapshot?.visual?.scan_details?.capture_mode;
  const matches=snapshot?.suggestions;
  const singleInspection=snapshot?.visual?.scan_details?.condition_policy==='visible-inspection-v2';
  const conditionBlocks=singleInspection && !!matches?.verdict && !['suitable','no_suitable_project'].includes(matches.verdict.code);
  const outcomeTitle=conditionBlocks?'Item check result':matches?.items.length?'Upcycling recommendations':
    matches?.verdict?.code==='no_suitable_project'?'No matching upcycling project':'Item needs a closer check';
  const retryLabel=!historical && displayKind==='unsupported' && review.retake?'Retake scan':'Scan another item';
  const photos=snapshot?.photos || [{view:'front',image_url:p.original_image_url || p.image_url}];
  const photo=photos[index] || photos[0];
  const materialScore=snapshot?.material_match_scores?.find(match=>match.label===p.decision)?.score;
  const canSave=!!onSaved && !historical && displayKind==='supported' && !conditionBlocks && !!matches?.items.length;
  const leave=async(next:()=>void)=>{
    if(saveLock.current)return;
    if(!canSave){next();return;}
    saveLock.current=true;setSaving(true);setSaveError('');
    try{await saveRecommendations(p.id);next();}
    catch(e){setSaveError(e instanceof Error?e.message:'Could not save your recommendations. Try again.');}
    finally{saveLock.current=false;setSaving(false);}
  };
  useEffect(()=>{
    if(!onSaved)return;
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{void leave(onBack);return true;});
    return()=>sub.remove();
  });
  return <ScrollView contentContainerStyle={[u.page,s.page]} showsVerticalScrollIndicator={false}>
    <ScreenHeader backLabel="Back" backAccessibilityLabel={historical?'Back to scan history':'Back from scan result'} disabled={saving} onBack={()=>{void leave(onBack);}}/>
    <Text accessibilityRole="header" style={s.title}>{displayKind==='hazardous'?'HAZARDOUS WASTE':displayKind==='disposal'?(snapshot?.classification.title || 'For disposal or recycling'):displayKind==='unsupported'?review.title:guidedPhotos?outcomeTitle:historical?'Your saved item':'Your scanned item'}</Text>
    {historical?<Text style={u.small}>Saved on {new Date(p.created_at).toLocaleString()} - no new detection</Text>:null}
    {loading?<Processing message="Loading your assessment. Please wait."/>:null}
    {error?<><Text style={u.error}>{error}</Text><Action title="Retry scan result" onPress={()=>setAttempt(v=>v+1)}/></>:null}
    {displayKind==='hazardous'?<View style={[u.card,{backgroundColor:'#fff1e8',borderColor:'#edc5a8'}]}><ShieldAlert size={32} color="#a33e21"/><Text style={[u.heading,{color:'#a33e21'}]}>Keep this item separate</Text><Text style={u.body}>{snapshot?.classification.reason || 'This item requires special handling.'}</Text><Text style={u.body}>{snapshot?.classification.next_action || 'Ask your barangay or CESD how to handle this item.'}</Text><Text style={u.body}>This item is not eligible for upcycling.</Text></View>:null}
    {displayKind==='disposal'?<View accessibilityRole="alert" style={[u.card,{backgroundColor:'#fff1e8',borderColor:'#edc5a8'}]}><Trash size={30} color="#a33e21"/><Text style={u.body}>{snapshot?.classification.reason}</Text><Text style={u.body}>{snapshot?.classification.next_action}</Text></View>:null}
    {displayKind==='supported'?<View style={s.assessment}>
      <Text style={s.material}>{SCAN_MATERIAL_NAMES[p.decision] || p.title}</Text>
      {batchWarning?<View accessibilityRole="alert" style={[u.card,{backgroundColor:'#fff7e9',borderColor:'#e5c69e'}]}>
        <Text style={u.heading}>Set aside {BATCH_INSPECTION[p.decision]?.exclude || 'pieces with problems'}</Text>
        <Text style={u.body}>{batchWarning.excluded} set aside. If you need to throw them away, ask your barangay how.</Text>
        <Text style={u.body}>We use the {batchWarning.usable} pieces you kept and the size you entered to find projects.</Text>
      </View>:null}
      {materialScore!==undefined?<Text style={u.body}>{`${(materialScore*100).toFixed(1)}% model confidence`}</Text>:null}
      {matches?.verdict && (!singleInspection || historical)?<Text style={u.body}>{matches.verdict.title}. {matches.verdict.reason}</Text>:historical?<Badge text="Saved assessment"/>:null}
      {snapshot?.visual?.views?.filter(view=>view.warnings?.length).map(view=><View key={view.id}>
        {view.warnings?.map(warning=><Text key={warning} accessibilityRole="alert" style={u.error}>{warning}</Text>)}
        {view.image_url?<PrivatePhoto path={view.image_url} label={`${view.view} photo to review`} compact/>:null}
      </View>)}
      {guidedPhotos && !conditionBlocks && matches?.items.length?<Text style={u.body}>Open a project to see what you’ll need and how to make it.</Text>:null}
    </View>:null}
    {canCheckCurrent && !batchWarning?<Action title={currentMatches?'Show saved project matches':'Check current project matches'} onPress={()=>setCurrentMatches(value=>!value)}/>:null}
    {!loading && !error && (displayKind==='supported' || (!historical && !guidedPhotos && displayKind==='unsupported'))?<SuitabilityProjects key={`${p.id}:${showSavedMatches}`} primaryView={snapshot?.photos[0]?.view} prediction={showSavedMatches?p:prediction} onChange={onChange} historical={showSavedMatches} saved={showSavedMatches?snapshot || undefined:undefined}/>:null}
    {displayKind==='supported'?<Action title="View item details" label="View item photos and details" icon={Camera} expanded={showDetails} onPress={()=>setShowDetails(value=>!value)}/>:null}
    {displayKind!=='supported' || showDetails?<><View style={s.photoCard}>
      {photo?.image_url?(photo.image_url.startsWith('/api/upcycling/')?<PrivatePhoto key={photo.image_url} path={photo.image_url} label="Original scanned photo"/>:<ReviewablePhoto key={photo.image_url} label="Original scanned photo" source={{uri:imageUrl(photo.image_url)}} style={s.photo} box={index===0?p.focus_box:undefined}/>):<View style={{height:160,justifyContent:'center',alignItems:'center'}}><Text style={u.small}>Photo unavailable. Your saved result is still here.</Text></View>}
      <View style={s.photoCaption}><Text style={s.caption}>{(photo?.view || 'front').replace(/^./,letter=>letter.toUpperCase())} view</Text><Text style={s.photoCount}>{photos.length>1?`${index+1} of ${photos.length} photos`:'Item photo'}</Text></View>
    </View>
    {photos.length>1?<View style={s.views}>{photos.map((v,i)=><Pressable key={`${v.view}-${i}`} accessibilityRole="button" accessibilityLabel={`Show ${v.view} view`} accessibilityState={{selected:index===i}} onPress={()=>setIndex(i)} style={({pressed})=>[s.viewButton,index===i && s.viewSelected,pressed && {opacity:.8}]}><Text style={[s.viewLabel,index===i && s.viewLabelSelected]}>{v.view.replace(/^./,letter=>letter.toUpperCase())}</Text></Pressable>)}</View>:null}
    {guidedPhotos?<Text style={u.small}>{snapshot?.visual?.limits}</Text>:null}</>:null}
    {displayKind==='unsupported' && !historical?<Text style={u.body}>{snapshot?.classification.reason || review.message}</Text>:null}
    {saveError?<Text accessibilityRole="alert" style={u.error}>{saveError}</Text>:null}
    {saving?<Processing message="Saving your recommendations. Please wait."/>:null}
    {canSave && onSaved?<Action title="Save for later" icon={Bookmark} variant="primary" disabled={saving} onPress={()=>{void leave(onSaved);}}/>:null}
    <Action title={retryLabel} icon={Camera} variant="ghost" disabled={saving} onPress={()=>{void leave(onRetry);}}/>
  </ScrollView>;
}

const s=StyleSheet.create({
  page:{paddingTop:8},title:{fontSize:24,lineHeight:31,fontWeight:'800',color:'#143f30',marginBottom:14},
  photoCard:{padding:12,backgroundColor:'#fff',borderRadius:20,marginTop:4,marginBottom:12,borderWidth:1,borderColor:'#dce9df'},
  photo:{width:'100%',height:220,borderRadius:12,backgroundColor:'#f0f4ed'},
  photoCaption:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,paddingHorizontal:2,paddingTop:12,paddingBottom:2},
  caption:{fontSize:13,lineHeight:20,color:'#42584b',fontWeight:'600'},photoCount:{fontSize:12,lineHeight:19,color:'#708178',flexShrink:1},
  views:{flexDirection:'row',flexWrap:'wrap',gap:8,marginBottom:22},
  viewButton:{minHeight:44,paddingHorizontal:14,paddingVertical:10,borderRadius:12,borderWidth:1,borderColor:'#dce9df',backgroundColor:'#fff',justifyContent:'center',alignItems:'center'},
  viewSelected:{backgroundColor:'#176b45',borderColor:'#176b45'},viewLabel:{fontSize:12,lineHeight:19,fontWeight:'600',color:'#4d6454'},viewLabelSelected:{color:'#fff'},
  assessment:{padding:18,backgroundColor:'#fff',borderRadius:18,borderWidth:1,borderColor:'#dce9df',marginTop:4,marginBottom:22},
  material:{fontSize:21,lineHeight:28,fontWeight:'700',color:'#143f30',marginTop:4,marginBottom:8},object:{fontSize:13,lineHeight:21,color:'#63756a'},
});
