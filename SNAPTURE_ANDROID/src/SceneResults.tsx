import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import Text from './PublicText';
import { addSceneRegion, confirmDisposalSelection, getScene, imageUrl, type ImageQuality, type Prediction, type ScanScene, type SceneItem } from './api';
import MarkObjectModal from './MarkObjectModal';
import DetectionItemCard from './DetectionItemCard';
import DisposalObjectRow from './DisposalObjectRow';
import ScreeningOutcome from './ScreeningOutcome';
import ScanResult from './ScanResult';
import {Processing} from './UpcyclingUI';
import { MATERIAL_NAMES, sceneItemTitle, isUpcyclingMaterial, hasUnidentifiedMaterial, materialReview } from './detectionPresentation';

export const GROUP_COLORS: Record<string, string> = { biodegradable: '#247544', recyclable: '#19739c', non_biodegradable: '#715a98', special: '#a24432', review: '#896322' };
const GROUP_NAMES: Record<string, string> = { biodegradable: 'Biodegradable', recyclable: 'Recyclable / reusable', non_biodegradable: 'Residual', special: 'Special / hazardous', review: 'Unidentified / needs review' };
const GROUP_REASONS: Record<string, string> = {
  biodegradable: 'Plant or food material may break down, but a photo cannot confirm its contents, contamination or composting suitability.',
  recyclable: 'This resembles a recoverable material. Recycling still depends on the exact material, cleanliness and local acceptance.',
  non_biodegradable: 'Residual is a reported or suggested route, not a conclusion based only on being non-biodegradable. Confirm the item and local rules before disposal.',
  special: 'A battery-like item may need separate handling. Keep it apart and ask your barangay or CESD for item-specific instructions.',
  review: 'The visual suggestion is not enough to establish a disposal route.',
};
const RECOVERY_OPTIONS: Record<string, string[]> = {
  biodegradable: ['Ask CESD about composting suitable plant or kitchen scraps. Check the ingredients and available space first.'],
  recyclable: ['Ask an accepting collector or MRF about recovery after confirming the material.', 'Check an item for published reuse ideas before preparing it.'],
  non_biodegradable: ['Ask your barangay whether a recovery or diversion program accepts the exact material. Do not burn or melt it yourself.'],
  special: ['Use an authorized collection route confirmed by your barangay or CESD. DIY reuse is not recommended for suspected hazardous items.'],
  review: ['Confirm the object and its contents before cleaning, combining or reusing it.'],
};

export function QualityFeedback({ quality }: { quality?: ImageQuality }) {
  if (!quality?.flags?.length) return null;
  return <View style={s.warning}><Text style={s.heading}>Photo check</Text><Text style={s.body}>{quality.flags[0].message}</Text></View>;
}

function Action({ title, onPress, secondary = false, disabled=false }: { title: string; onPress: () => void; secondary?: boolean;disabled?:boolean }) {
  if(title==='Back')return <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress} style={[s.back,disabled && s.disabled]}><ChevronLeft size={22} color="#176b45"/><Text style={s.backText}>Back</Text></Pressable>;
  return <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress} style={[secondary ? s.secondary : s.action,disabled && s.disabled]}><Text style={secondary ? s.link : s.actionText}>{title}</Text></Pressable>;
}

const OBJECT_COLORS=['#176b45','#19739c','#715a98','#a24432','#896322','#326b7c'];

function itemGroup(item: SceneItem) {
  if (item.display_group) return item.display_group;
  return item.score < .28 && item.prediction.assessment?.material.status !== 'user_selected' ? 'review' : item.suggested_group || 'review';
}
function canDraw(item: SceneItem) {
  return item.box.length === 4 && item.box.every(value => Number.isFinite(value) && value >= 0 && value <= 1) && item.box[2] > item.box[0] && item.box[3] > item.box[1];
}
function needsReview(item:SceneItem) {
  if(item.detection_status)return item.detection_status==='review';
  return item.score<.28 && item.prediction.input_method!=='manual' && !item.identification?.user_object_name && item.identification?.object_prediction.source!=='whole_image_classifier';
}
function suppressed(item:SceneItem) {return item.detection_status==='excluded' || item.detection_status==='duplicate';}
function detectionLabel(item:SceneItem){
  const supported=isUpcyclingMaterial(item.prediction);
  const hazardous=itemGroup(item)==='special';
  return hazardous || supported?`${item.name} · ${hazardous?'Hazardous':'Supported'}`:'Out of scope';
}
export function containRect(width: number, height: number, boxWidth: number, boxHeight: number) {
  const scale = Math.min(boxWidth / width, boxHeight / height);
  return { x: (boxWidth - width * scale) / 2, y: (boxHeight - height * scale) / 2, width: width * scale, height: height * scale };
}

export default function SceneResults({ initial, onBack, onReview, onRetry, onOpenGuide, historical=false, selectedPredictionId, onSceneChange, onProceed,onSaveRecommendations }: { onSaveRecommendations?:()=>void; initial: ScanScene; onBack: () => void; onReview?: (prediction: Prediction) => void; onRetry: () => void; onOpenGuide?: (prediction: Prediction, ideaId: string) => Promise<void>; historical?:boolean; selectedPredictionId?:number; onProceed?:(prediction:Prediction)=>void; onSceneChange?:(scene:ScanScene)=>void }) {
  const [scene, setScene] = useState(initial);
  const [error, setError] = useState('');
  const [phase,setPhase]=useState<'selection'|'handling'>(initial.disposal_selection?.confirmed?'handling':'selection');
  const [discardIds,setDiscardIds]=useState<number[]>(initial.disposal_selection?.item_ids || []);
  const [itemConditions,setItemConditions]=useState<Record<number,string>>(()=>Object.fromEntries(initial.items.map(item=>[item.id,initial.disposal_selection?.item_conditions?.[item.id] || item.prediction.condition || 'Not sure'])));
  const [confirming,setConfirming]=useState(false);
  const [refreshing,setRefreshing]=useState(!historical);
  const edited=useRef(false), busy=useRef(false), mounted=useRef(true);
  const changed=useRef(onSceneChange);changed.current=onSceneChange;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const selectedItem=initial.items.find(item=>item.prediction.id===selectedPredictionId);
  const [selected, setSelected] = useState<number | null>(selectedItem?.id ?? (initial.items.length === 1 ? initial.items[0].id : null));
  const [expanded, setExpanded] = useState<Record<number, boolean>>(selectedItem?{[selectedItem.id]:true}:{});
  const [marking, setMarking] = useState(false);
  const [starting, setStarting] = useState('');
  const [photoWidth, setPhotoWidth] = useState(300);
  const [photoError,setPhotoError]=useState(false);
  const [showUncertain,setShowUncertain]=useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const photoY = useRef(0);
  const cardY = useRef<Record<number, number>>({});
  useEffect(()=>{
    if(!historical)return;
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{onBack();return true;});
    return ()=>subscription.remove();
  },[historical,onBack]);
  useEffect(() => {
    if(historical)return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      getScene(initial.id).then(result => {
        if (!active) return;
        setScene(result.scene);
        changed.current?.(result.scene);
        if(!edited.current){
          setDiscardIds(result.scene.disposal_selection?.item_ids || []);
          setItemConditions(Object.fromEntries(result.scene.items.map(item=>[item.id,result.scene.disposal_selection?.item_conditions?.[item.id] || item.prediction.condition || 'Not sure'])));
          if(result.scene.disposal_selection?.confirmed)setPhase('handling');
        }
        setRefreshing(false);
        if (result.scene.status === 'processing') timer = setTimeout(load, 2000);
      }).catch(() => { if (active) {setRefreshing(false);setError('Showing the last result. Reopen this scan to refresh item details.');} });
    };
    load();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [initial.id,historical]);
  const activeItems = scene.items.filter(item=>!suppressed(item));
  const single = activeItems.length === 1;
  const singleFrame=Boolean(scene.single_item?.enabled);
  const focusItem=singleFrame && single && activeItems[0].prediction.focus_box?.length===4 ? activeItems[0] : undefined;
  const proposedFocusBox=focusItem?.prediction.focus_box;
  const focusBox=proposedFocusBox && proposedFocusBox.every(Number.isFinite) &&
    proposedFocusBox.every(value=>value>=0 && value<=1) &&
    proposedFocusBox[2]>proposedFocusBox[0] && proposedFocusBox[3]>proposedFocusBox[1] ? proposedFocusBox : undefined;
  const reviewItem = single && activeItems[0].prediction.waste_identifier?.category!=='C' && activeItems[0].prediction.recognition?.status==='needs_review' ? activeItems[0] : undefined;
  const suggestedCategory = reviewItem?.prediction.recognition?.suggested_label;
  const unsupportedOnly = scene.status==='complete' && !reviewItem && activeItems.every(item=>hasUnidentifiedMaterial(item.prediction));
  const materialIssue = materialReview((reviewItem || (unsupportedOnly && single ? activeItems[0] : undefined))?.prediction);
  const recommendationItem=!historical && onReview && singleFrame && single &&
    (reviewItem || isUpcyclingMaterial(activeItems[0].prediction)) ? activeItems[0] : undefined;
  const highConfidence = recommendationItem?.prediction.assessment?.material.status==='model_high_confidence';
  const numbers = new Map([...scene.items].sort((a,b) => a.id-b.id).map((item,index) => [item.id,index+1]));
  const uncertainCount=scene.items.filter(needsReview).length;
  const visibleItems=scene.items.filter(item=>!suppressed(item) && (single || !needsReview(item) || showUncertain || discardIds.includes(item.id)));
  // Opening the review list must never turn a weak guess back into a photo box.
  const eligible = scene.items.filter(item=>(item.detection_status==='accepted' || !hasUnidentifiedMaterial(item.prediction)) && canDraw(item) && item.display_box!==false && !needsReview(item) && !suppressed(item) && item.identification?.object_prediction.source!=='whole_image_classifier');
  const drawn = focusBox ? [] : eligible;
  const stageHeight = single ? 280 : 360;
  const rect = containRect(scene.width,scene.height,photoWidth,stageHeight);
  const chooseBox = (item: SceneItem) => {
    if(phase==='selection'){
      edited.current=true;
      setDiscardIds(old=>old.includes(item.id)?old.filter(id=>id!==item.id):singleFrame?[item.id]:[...old,item.id]);
    }
    setSelected(item.id); setExpanded(old => ({ ...old,[item.id]:true }));
    requestAnimationFrame(() => scroll.current?.scrollTo({ y: Math.max(0,(cardY.current[item.id] || 0)-12), animated:true }));
  };
  const chooseCard = (item: SceneItem) => {
    setSelected(item.id);
    setExpanded(old=>({...old,[item.id]:old[item.id]===undefined && discardIds.length===1?false:!old[item.id]}));
  };
  const showPhoto = (item: SceneItem) => {
    setSelected(item.id);
    if (canDraw(item)) scroll.current?.scrollTo({ y:photoY.current,animated:true });
  };
  const openGuide = async (item: SceneItem, ideaId: string) => {
    if (!onOpenGuide || starting) return;
    setStarting(ideaId); setError('');
    try { await onOpenGuide(item.prediction,ideaId); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to open this guide.'); }
    finally { setStarting(''); }
  };
  const confirm = async(review?:SceneItem)=>{
    const ids=review?[review.id]:discardIds;
    if(busy.current || !ids.length || scene.status!=='complete')return;
    edited.current=true;
    busy.current=true;setConfirming(true);setError('');
    try{
      const result=await confirmDisposalSelection(scene.id,ids,{},
        undefined,
        Object.fromEntries(ids.map(id=>[id,itemConditions[id] || 'Not sure'])),true);
      if(!mounted.current)return;
      setScene(result.scene);changed.current?.(result.scene);setDiscardIds(ids);setPhase('handling');setExpanded({});
      scroll.current?.scrollTo({y:0,animated:true});
      if(review){
        const updated=result.scene.items.find(item=>item.id===review.id);
        if(updated)onReview?.(updated.prediction);
      }
    }catch(reason){if(mounted.current)setError(reason instanceof Error?reason.message:'Unable to confirm items. Your selection has been kept.');}
    finally{busy.current=false;if(mounted.current)setConfirming(false);}
  };
  if(singleFrame && single && scene.status==='complete' && (!historical || activeItems[0].prediction.scan_snapshot_available))return <ScanResult prediction={activeItems[0].prediction} historical={historical} onBack={onBack} onRetry={onRetry} onSaved={onSaveRecommendations} onChange={value=>{const updated={...scene,items:scene.items.map(item=>item.prediction.id===value.id?{...item,prediction:value}:item)};setScene(updated);changed.current?.(updated);}}/>;
  return <View style={s.screen}><ScrollView ref={scroll} contentContainerStyle={s.page}>
    <Action title="Back" onPress={onBack} secondary />
    <Text style={s.title}>{phase==='selection'?(singleFrame?'Check framed item':'Check detected items'):'Your next steps'}</Text>
    {scene.created_at?<Text style={[s.body,s.resultBody]}>{new Date(scene.created_at).toLocaleString()}</Text>:null}
    {historical?<Text style={[s.small,s.resultBody]}>Saved photo · no new detection.</Text>:null}
    {!unsupportedOnly?<Text style={s.small}>{phase==='selection'?(highConfidence?'Continue to check the item condition.':'Check the suggested category before using guidance.'):'Follow the suggested next step.'}</Text>:null}
    <View onLayout={event => { photoY.current = event.nativeEvent.layout.y; setPhotoWidth(event.nativeEvent.layout.width); }} style={[s.photo,{height:stageHeight}]}>
      {scene.image_url && !photoError?<Image source={{ uri:imageUrl(scene.image_url) }} onError={()=>setPhotoError(true)} accessibilityLabel={singleFrame?'Scanned area inside border':'Original scanned photo'} resizeMode="contain" style={StyleSheet.absoluteFill} />:<Text style={s.missingPhoto}>The photo is unavailable. Saved item results are still shown below.</Text>}
      {focusBox && scene.image_url && !photoError?<View pointerEvents="none" accessibilityLabel="Object focus boundary" style={{position:'absolute',borderWidth:3,borderColor:'#176b45',left:rect.x+focusBox[0]*rect.width,top:rect.y+focusBox[1]*rect.height,width:(focusBox[2]-focusBox[0])*rect.width,height:(focusBox[3]-focusBox[1])*rect.height}}/>:null}
      {scene.image_url && !photoError?drawn.map(item => {
        const color = OBJECT_COLORS[(numbers.get(item.id)!-1)%OBJECT_COLORS.length];
        const left=rect.x+item.box[0]*rect.width, top=rect.y+item.box[1]*rect.height;
        return <React.Fragment key={item.id}>
          <Pressable disabled={confirming} accessibilityRole={phase==='selection' && !recommendationItem?'checkbox':'button'} accessibilityLabel={`Select box ${numbers.get(item.id)}`} accessibilityState={{selected:selected===item.id,checked:discardIds.includes(item.id)}} onPress={() => recommendationItem ? showPhoto(item) : chooseBox(item)} style={[s.box,(phase==='selection'?discardIds.includes(item.id):selected===item.id) && s.selectedBox,{left,top,width:(item.box[2]-item.box[0])*rect.width,height:(item.box[3]-item.box[1])*rect.height,borderColor:color}]} />
          <Pressable disabled={confirming} accessibilityRole="button" accessibilityLabel={`Select item badge ${numbers.get(item.id)}`} hitSlop={8} onPress={() => recommendationItem ? showPhoto(item) : chooseBox(item)} style={[s.numberBadge,{left:Math.min(photoWidth-32,Math.max(0,left)),top:Math.min(stageHeight-32,Math.max(0,top)),backgroundColor:color}]}><Text style={s.numberText}>{numbers.get(item.id)}{phase==='selection' && discardIds.includes(item.id)?'✓':''}</Text></Pressable>
        </React.Fragment>;
      }):null}
    </View>
    {drawn.length>0?<View style={{marginBottom:8}}>
      {drawn.map(item=><Pressable key={item.id} accessibilityRole="button" onPress={()=>recommendationItem?showPhoto(item):chooseBox(item)} style={{minHeight:44,justifyContent:'center'}}>
        <Text style={s.body}>{numbers.get(item.id)}. {detectionLabel(item)}</Text>
      </Pressable>)}
    </View>:null}
    <QualityFeedback quality={scene.quality} />
    {scene.truncated ? <Text style={s.low}>The detector reached its proposal limit. Some regions are not shown. Use a separate photo or mark a missed item.</Text> : null}
    {phase==='selection' && !historical && !singleFrame && scene.status === 'complete' ? <Action title="Mark a missed item" secondary disabled={confirming} onPress={() => setMarking(true)} /> : null}
    {!unsupportedOnly && phase==='handling'?<Action title="Change selected items" secondary onPress={()=>{edited.current=true;setPhase('selection');}}/>:null}
    {error || scene.error ? <Text accessibilityRole="alert" style={s.error}>{error || scene.error}</Text> : null}
    {scene.status==='processing' ? <View style={s.card}><Processing message="Checking your item. Please wait."/></View> : null}
    {unsupportedOnly?<View style={s.card}><Text style={s.heading}>{materialIssue.title}</Text><Text style={s.body}>{materialIssue.message}</Text></View>:null}
    {reviewItem?<View style={s.card}><Text style={s.heading}>{materialIssue.title}</Text>{suggestedCategory && MATERIAL_NAMES[suggestedCategory]?<Text style={s.body}>{`Possible ${MATERIAL_NAMES[suggestedCategory]}. This is not a confirmed result.`}</Text>:null}<Text style={s.body}>{materialIssue.message}</Text></View>:null}
    {!unsupportedOnly && !reviewItem && scene.items.length ? <Text accessibilityRole="header" style={s.itemsTitle}>Category result</Text> : null}
    {!unsupportedOnly && !single && phase==='selection' && uncertainCount?<><Action title={`${showUncertain?'Hide':'Show'} uncertain suggestions (${uncertainCount})`} secondary disabled={confirming} onPress={()=>setShowUncertain(value=>!value)}/><Text style={s.small}>Review-only guesses are not counted as matched objects and are not drawn on the photo.</Text></>:null}
    {!unsupportedOnly && !reviewItem && phase==='selection'?<View pointerEvents={confirming?'none':'auto'}>{[...visibleItems].sort((a,b)=>a.id-b.id).map(item=><View key={item.id} onLayout={event=>{cardY.current[item.id]=event.nativeEvent.layout.y;}}>
      {recommendationItem?.id===item.id?<View style={s.card}>
        <Text style={s.heading}>{sceneItemTitle(item)}</Text>
        <Text style={s.body}>{highConfidence?'Continue to check its condition.':'Continue to check the suggested material.'}</Text>
      </View>:<DisposalObjectRow item={item} number={numbers.get(item.id)!} color={OBJECT_COLORS[(numbers.get(item.id)!-1)%OBJECT_COLORS.length]} checked={discardIds.includes(item.id)}
        condition={itemConditions[item.id] || 'Not sure'}
        onCondition={singleFrame?undefined:condition=>{edited.current=true;setItemConditions(old=>({...old,[item.id]:condition}));}}
        onToggle={()=>chooseBox(item)} onDetails={()=>showPhoto(item)}/>}
    </View>)}</View>:null}
    {!unsupportedOnly && !reviewItem && phase==='handling'?[...scene.items].filter(item=>discardIds.includes(item.id)).sort((a,b)=>a.id-b.id).map(item=>{
      const group=itemGroup(item);
      return <DetectionItemCard key={item.id} item={item} number={numbers.get(item.id)!}
        category={GROUP_NAMES[group] || GROUP_NAMES.review} color={GROUP_COLORS[group] || GROUP_COLORS.review}
        explanation={GROUP_REASONS[group] || GROUP_REASONS.review} recoveryOptions={RECOVERY_OPTIONS[group] || RECOVERY_OPTIONS.review}
        fallbackPreparation={group==='special'?'Keep suspected hazardous items separate. Ask CESD for handling instructions; do not mix, burn or empty unknown contents.':'Confirm the item and its contents first. Preparation such as rinsing or flattening is shown only when published guidance applies.'}
        expanded={item.action_advice?.chosen_action?Boolean(expanded[item.id]):scene.items.filter(value=>discardIds.includes(value.id)).length===1?expanded[item.id]!==false:Boolean(expanded[item.id])} selected={selected===item.id}
        onToggle={()=>chooseCard(item)} onShowPhoto={scene.image_url && !photoError?()=>showPhoto(item):undefined} onReview={onReview?()=>onReview(item.prediction):undefined}
        onOpenGuide={onOpenGuide ? ideaId=>{openGuide(item,ideaId);} : undefined} openingGuide={starting} guidesBusy={Boolean(starting)}
        onLayout={y=>{cardY.current[item.id]=y;}} />;
    }):null}
    {activeItems.map(item=><View key={`saved-ideas-${item.id}`}>
      {onReview?<Action title={`Check item ${numbers.get(item.id)} details and recommendations`} secondary onPress={()=>onReview(item.prediction)}/>:null}
      <ScreeningOutcome prediction={item.prediction} onProceed={historical?undefined:onProceed}/>
    </View>)}
    <Action title={!historical && (unsupportedOnly || reviewItem) && materialIssue.retake?'Retake scan':'Scan another photo'} onPress={onRetry} />
    {marking ? <MarkObjectModal image={scene.image_url} width={scene.width} height={scene.height} onClose={() => setMarking(false)} onSave={async (box, requestId) => { const result = await addSceneRegion(scene.id, box, requestId); setScene(result.scene);changed.current?.(result.scene); }} /> : null}
  </ScrollView>{!unsupportedOnly && phase==='selection'?<View style={s.footer}><Action title={confirming?'Confirming...':recommendationItem?(reviewItem?'Check category':highConfidence?'Check condition':'Check material'):`Continue with ${discardIds.length} selected item${discardIds.length===1?'':'s'}`} disabled={(!recommendationItem && !discardIds.length) || confirming || refreshing || scene.status!=='complete'} onPress={()=>confirm(recommendationItem)}/></View>:null}</View>;
}


const s = StyleSheet.create({
  back:{alignSelf:'flex-start',minHeight:48,flexDirection:'row',alignItems:'center',gap:4,paddingRight:16,marginBottom:8},backText:{fontSize:16,fontWeight:'600',color:'#176b45'},
  screen:{flex:1,backgroundColor:'#f7f9f5'},footer:{paddingHorizontal:20,paddingBottom:16,paddingTop:4,borderTopWidth:1,borderTopColor:'#dce9df',backgroundColor:'#f7f9f5'},
  disabled:{opacity:.5},
  missingPhoto:{padding:20,fontSize:16,lineHeight:25,color:'#35483e'},
  itemsTitle:{fontSize:21,lineHeight:29,color:'#143f30',fontWeight:'700',marginTop:22},resultBody:{fontSize:16,lineHeight:24},
  page: { flexGrow: 1, backgroundColor: '#f7f9f5', padding: 20, paddingBottom: 45 }, title: { color: '#143f30', fontSize: 27, fontWeight: '800', marginBottom: 8 },
  heading: { color: '#143f30', fontSize: 17, fontWeight: '700', marginBottom: 7 }, body: { color: '#35483e', fontSize: 14, lineHeight: 21, marginBottom: 8 }, small: { fontSize: 12, color: '#57645d', lineHeight: 18, marginBottom: 8 },
  photo: { width: '100%', backgroundColor: '#eef3ec', marginTop: 18,marginBottom:24,borderRadius:18, overflow: 'hidden' }, box: { position: 'absolute', borderWidth: 2 }, selectedBox: { borderWidth: 4 },
  numberBadge: { position: 'absolute', width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }, numberText: { color: '#fff', fontWeight: '800', fontSize: 14 }, low: { color: '#896322', lineHeight: 20, marginBottom: 8 },
  card: { borderWidth: 1, borderColor: '#dce9df', borderRadius: 18, padding: 16, backgroundColor: '#fff', marginTop: 14 },
  action: { padding: 14, backgroundColor: '#176b45', borderRadius: 12, marginTop: 10 }, actionText: { color: '#fff', fontWeight: '700', textAlign: 'center' }, secondary: { minHeight:48,justifyContent:'center',borderWidth:2,borderColor:'#176b45',borderRadius:12,paddingHorizontal:16,paddingVertical:12,marginTop:10,backgroundColor:'#fff' }, link: { color: '#176b45', fontWeight: '700',textAlign:'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, legendText: { fontSize: 14, lineHeight: 22, fontWeight: '700' }, warning: { backgroundColor: '#fff3dc', padding: 14, borderRadius: 14, marginVertical: 10 }, error: { color: '#a12020' }, learn: { backgroundColor: '#e7f2e9', borderRadius: 16, padding: 16, marginTop: 18 }, historyPhoto: { width: '100%', height: 150, borderRadius: 12, marginBottom: 12 },
});
