import React,{useRef,useState} from 'react';
import LoadingState from './LoadingState';
import {BackHandler,Image,Keyboard,Modal,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import Recycle from 'lucide-react-native/icons/recycle';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import Camera from 'lucide-react-native/icons/camera';
import Check from 'lucide-react-native/icons/check';
import ClipboardList from 'lucide-react-native/icons/clipboard-list';
import Layers from 'lucide-react-native/icons/layers';
import Sun from 'lucide-react-native/icons/sun';
import {checkScanView,createScene,previewScanMaterial,type CaptureFrame,type MaterialPreview,type OutsideItemView,type ReportedConcern,type ScanDetails,type ScanScene} from './api';
import {SCAN_MATERIAL_ICONS,SCAN_MATERIAL_NAMES} from './detectionPresentation';
import {GALLERY_FRAME} from './CaptureGuide';
import {Action,Chip,Field,ScreenHeader,u} from './UpcyclingUI';
import {MATERIAL_EXAMPLE_PHOTOS} from './MaterialConditionGuide';
import MaterialHelp from './MaterialHelp';
import Focus from 'lucide-react-native/icons/focus';
import {ScreenTransition} from './motion';
import SwipeCards from './SwipeCards';
import {useResidentDraft} from './residentDraft';
import type {SetStateAction} from 'react';
import {BATCH_INSPECTION} from './BatchInspection';

function MaterialScores({preview}:{preview:MaterialPreview|null}){
  const scores=preview?.crop_scores;
  if(!scores?.length)return null;
  return <View style={{marginTop:12}}>
    <Text style={u.heading}>What the photo looks like</Text>
    {scores.map(({label,score})=><View key={label} style={{flexDirection:'row',justifyContent:'space-between',gap:12}}>
      <Text style={[u.body,{flex:1}]}>{SCAN_MATERIAL_NAMES[label] || label}</Text><Text style={u.body}>{`${(score*100).toFixed(1)}%`}</Text>
    </View>)}
    <Text style={u.small}>Higher scores mean a closer match to the boxed item. Use the action below to continue.</Text>
  </View>;
}

function PlasticCodeExample({code,label}:{code:'1'|'2';label:string}){
  return <View accessible accessibilityRole="image" accessibilityLabel={`Example plastic code ${code} for ${label}`}
    style={[u.buttonSlot,{alignItems:'center',backgroundColor:'#edf3e9',borderRadius:12,padding:8}]}>
    <View style={{width:64,height:64,alignItems:'center'}}>
      <Recycle size={64} color="#143f30" strokeWidth={1.6}/>
      <Text allowFontScaling={false} style={{position:'absolute',top:23,fontSize:18,lineHeight:20,fontWeight:'800',color:'#143f30'}}>{code}</Text>
    </View>
    <Text style={[u.small,{marginBottom:0,textAlign:'center'}]}>{label}</Text>
  </View>;
}

type Photo={uri:string;frame:CaptureFrame};
type ScanDraft={
  mainPhoto?:Photo;
  sidePhotos:Partial<Record<ItemView,Photo>>;
  preview:MaterialPreview|null;
  stage:'preview'|'views'|'details';
  quantity:string;
  measurements:Record<string,string>;
  unit:string;
  paperSize:string;
  inspectionReport?:ScanDetails['inspection_report'];
  concernPhotos:Photo[];
  concern?:ReportedConcern;
  exposure:string;
  moisture:string;
  usableQuantity:string;
  requestId:string;
};
const EMPTY_DRAFT:ScanDraft={
  sidePhotos:{},preview:null,stage:'preview',quantity:'',measurements:{},unit:'',paperSize:'',
  concernPhotos:[],exposure:'',moisture:'',usableQuantity:'',requestId:'',
};
type PhotoOutline=Pick<MaterialPreview,'box'|'image_width'|'image_height'|'regions'>;
type PendingPhoto={photo:Photo;view:ItemView|'concern';replaceIndex?:number;outline?:PhotoOutline};
const photoSource=({uri}:Photo)=>({uri:/^(file|content):/.test(uri)?uri:`file://${uri}`});
const VIEW_GUIDES:Record<OutsideItemView,{name:string;hint:string}>={
  back:{name:'Back',hint:'Show the opposite face of the same item.'},
  left:{name:'Left side',hint:'Show the left edge or side from the front position.'},
  right:{name:'Right side',hint:'Show the opposite edge or side.'},
  side:{name:'Edge',hint:'Show an edge so cracks, tears or bends are visible.'},
  top:{name:'Top',hint:'Show the top and the area around the opening.'},
  bottom:{name:'Bottom',hint:'Show the base. For plastic, include the recycling number if visible.'},
};
const MATERIAL_VIEW_GUIDES:Record<string,Partial<typeof VIEW_GUIDES>>={
  pete_bottles:{
    back:{name:'Back',hint:'Show the opposite wall of the bottle, including any dents, cracks, or stains.'},
    top:{name:'Top',hint:'Show the neck and opening or cap area so damage or visible residue can be checked.'},
    bottom:{name:'Bottom',hint:'Show the entire base so cracks or dents are visible. Include the recycling code if you can see it.'},
  },
  hdpe_containers:{
    back:{name:'Back',hint:'Show the opposite panel, including any splits, dents, or residue.'},
    side:{name:'Side profile',hint:'Show its depth and shape. If it has a handle, use the side that shows the handle and where it joins the container.'},
    top:{name:'Top',hint:'Show the opening and lid area. Leave the container closed if it is sealed or unsafe to open.'},
    bottom:{name:'Bottom',hint:'Show the whole base so cracks or warping are visible. Include the recycling code if you can see it.'},
  },
  paper:{back:{name:'Back',hint:'Lay the reverse face flat and show all edges, including any stains or tears.'}},
  fabric_scraps:{back:{name:'Back',hint:'Lay the reverse face flat and show any holes, stains, or frayed edges.'}},
  cardboard:{
    back:{name:'Back',hint:'Show the opposite face so damp spots, stains, or crushed areas are visible.'},
    side:{name:'Edge',hint:'Show an exposed edge so the cardboard layers, thickness, and any crushing are visible.'},
  },
  dry_untreated_wood_scraps:{
    back:{name:'Back',hint:'Show the opposite broad face, including any visible paint, hardware, or cracks.'},
    side:{name:'Edge',hint:'Show the long edge so splits, bends, or protruding hardware are visible.'},
    bottom:{name:'Cut end',hint:'Show the end of the piece so splits and the thickness are visible.'},
  },
  coconut_shells:{
    side:{name:'Rim and side',hint:'Show the rim and outer wall so chips and cracks are visible.'},
    bottom:{name:'Bottom',hint:'Show the outside base so cracks or uneven areas are visible.'},
  },
};
const INSIDE_HINT='If the container is already open, aim at the inside walls and base. Skip this photo if you can’t see inside safely. Do not open a sealed or unknown container just for a photo.';
type ItemView=OutsideItemView|'inside';
const EXPOSURES=[
  {value:'No chemical contact known',label:'No chemical contact known'},
  {value:'Water or beverage',label:'Water or beverage'},
  {value:'Food or oil',label:'Food or cooking oil'},
  {value:'Chemical or cleaning product',label:'Chemical or cleaning product'},
  {value:'Other / unknown',label:'Unknown exposure'},
];
const MOISTURE_CAUSES=['Water','Oil','Chemical','Unknown'];
const CONCERNS:ReadonlyArray<{value:ReportedConcern;label:string}>=[
  {value:'stain',label:'Stain'},
  {value:'contamination',label:'Possible mold or chemical contamination'},
  {value:'wet',label:'Wet or damp'},
  {value:'dirt',label:'Dirt that can be cleaned off'},
  {value:'minor_damage',label:'Small tear, bend, or chip'},
  {value:'unknown',label:'Other or not sure'},
];
const LENGTH_UNITS={mm:1,cm:10,in:25.4};
const CONTAINER_UNITS={mL:1,L:1000,'US fl oz':29.5735295625,g:1,kg:1000};
const PAPER_SIZES=['A3','A4','A5','Letter','Legal'];
const MANUAL_SIZE='Measure with a ruler instead';

function OutlinedPhoto({photo,outline,label,color}:{photo:Photo;outline?:PhotoOutline|null;label:string;color:string}){
  const [layout,setLayout]=useState({width:0,height:0});
  const width=outline?.image_width || 0, height=outline?.image_height || 0;
  const scale=width && height?Math.min(layout.width/width,layout.height/height):0;
  const regions=outline?.box?[{box:outline.box}]:outline?.regions || [];
  return <View style={[u.photo,{overflow:'hidden'}]} onLayout={event=>setLayout(event.nativeEvent.layout)}>
    <Image accessibilityLabel={label} source={photoSource(photo)} style={{width:'100%',height:'100%'}} resizeMode="contain"/>
    {scale>0?regions.map(({box:[x1,y1,x2,y2]},index)=><View key={index} pointerEvents="none" accessible accessibilityLabel="Detected object outline" style={{
      position:'absolute',left:(layout.width-width*scale)/2+x1*width*scale,top:(layout.height-height*scale)/2+y1*height*scale,
      width:(x2-x1)*width*scale,height:(y2-y1)*height*scale,borderWidth:2,borderRadius:5,
      borderColor:color,
    }}/>):null}
  </View>;
}
export default function ScanSession({renderCamera,onBack,onCancel=onBack,onManual,onComplete,onHistory}:{renderCamera:(capture:(uri:string,frame?:CaptureFrame)=>void,back:()=>void,hint:string)=>React.ReactNode;onBack:()=>void;onCancel?:()=>void;onManual:()=>void;onComplete:(scene:ScanScene)=>void;onHistory?:()=>void}){
  const scanDraft=useResidentDraft('guided-scan',EMPTY_DRAFT);
  const {mainPhoto,sidePhotos,preview,stage,quantity,measurements,unit,paperSize,inspectionReport,
    concernPhotos,concern,exposure,moisture,usableQuantity,requestId}=scanDraft.value;
  function field<K extends keyof ScanDraft>(name:K){
    return (next:SetStateAction<ScanDraft[K]>)=>scanDraft.setDraft(current=>({
      ...current,[name]:typeof next==='function' ? (next as (value:ScanDraft[K])=>ScanDraft[K])(current[name]) : next,
    }));
  }
  const setSidePhotos=field('sidePhotos'),setPreview=field('preview'),setStage=field('stage');
  const setQuantity=field('quantity'),setMeasurements=field('measurements'),setUnit=field('unit'),setPaperSize=field('paperSize');
  const setInspectionReport=field('inspectionReport'),setConcernPhotos=field('concernPhotos'),setConcern=field('concern');
  const setExposure=field('exposure'),setMoisture=field('moisture'),setUsableQuantity=field('usableQuantity'),setRequestId=field('requestId');
  const [taking,setTaking]=useState<'front'|'concern'|ItemView|null>(null);
  const [unitPicker,setUnitPicker]=useState(false);
  const [enlarged,setEnlarged]=useState<{photo:Photo;label:string}>();
  const [pendingPhoto,setPendingPhoto]=useState<PendingPhoto>();
  const [viewError,setViewError]=useState('');
  const [needsRetake,setNeedsRetake]=useState(false);
  const [replaceIndex,setReplaceIndex]=useState<number>();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  const discard=()=>{scanDraft.clear();onCancel();};
  const back=()=>{
    if(lock.current)return;
    if(pendingPhoto)setPendingPhoto(undefined);
    else if(taking)setTaking(null);
    else if(stage==='details')setStage('views');
    else if(stage==='views')setStage('preview');
    else onBack();
  };
  React.useEffect(()=>{const sub=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true;});return()=>sub.remove();});
  const changed=()=>{setRequestId('');setError('');};
  const checkMainPhoto=async(photo:Photo)=>{
    if(lock.current)return;
    lock.current=true;
    setBusy(true);
    setPreview(null);
    setError('');
    try{
      const result=await previewScanMaterial(photo.uri,photo.frame);
      if(result.status==='supported' && (!result.capture_plan?.views.length || !result.token)){
        throw new Error('The material check did not return the required photo guide. Try again.');
      }
      setPreview(result);
    }
    catch(e){setError(e instanceof Error?e.message:'Could not check the material. Try again.');}
    finally{lock.current=false;setBusy(false);}
  };
  const mode=Number(quantity)>1?'batch':'single';
  const category=preview?.status==='supported'?preview.label:'';
  const batchInspection=BATCH_INSPECTION[category];
  const capturePlan=preview?.capture_plan;
  const insideHint=category==='cardboard'
    ?'For an open box, show the bottom and inside corners. Skip this photo for a flat sheet or a closed box.'
    :category==='coconut_shells'
      ?'If the shell is already open, show the inner surface and rim. Skip this photo if the inside is covered or unsafe to reach.'
      :INSIDE_HINT;
  const showPhoto=(photo:Photo,label:string)=>setEnlarged({photo,label});
  const photoViewer=enlarged?<Modal visible animationType="fade" onRequestClose={()=>setEnlarged(undefined)}>
    <View style={[u.page,{flex:1}]}>
      <ScreenHeader backLabel="Close photo" backAccessibilityLabel="Close photo" onBack={()=>setEnlarged(undefined)}/>
      <Image accessibilityLabel={enlarged.label} source={photoSource(enlarged.photo)} style={{flex:1,width:'100%'}} resizeMode="contain"/>
    </View>
  </Modal>:null;
  const requiredViews=(capturePlan?.views || []).map(view=>({
    view,...(MATERIAL_VIEW_GUIDES[category]?.[view] ?? VIEW_GUIDES[view]),
  }));
  const viewKeys:ItemView[]=[...requiredViews.map(({view})=>view),...(capturePlan?.inside?['inside' as const]:[])];
  const capturedCount=requiredViews.filter(({view})=>sidePhotos[view]).length+1;
  const nextView=requiredViews.find(({view})=>!sidePhotos[view]);
  const container=category==='pete_bottles' || category==='hdpe_containers';
  const units:Record<string,number>=container?CONTAINER_UNITS:LENGTH_UNITS;
  const measureLabels=container?[category==='pete_bottles'?'Bottle capacity':'Container capacity']:
    category==='coconut_shells'?['Diameter']:category==='dry_untreated_wood_scraps'?['Length','Width','Thickness']:['Length','Width'];
  const values=measureLabels.map(label=>(measurements[label] || '').trim());
  const hasPaperPreset=category==='paper' && PAPER_SIZES.includes(paperSize);
  const manualSizeReady=(category!=='paper' || paperSize===MANUAL_SIZE) && !!units[unit] &&
    values.every(value=>/^\d+(\.\d+)?$/.test(value) && +value>0 && +value*units[unit]<100000);
  const size=hasPaperPreset?paperSize:`${values.join(' x ')} ${unit}`;
  const valid=/^\d+$/.test(quantity.trim()) && Number(quantity)>=1 && Number(quantity)<=100000 &&
    (hasPaperPreset || (manualSizeReady && size.length<=160));
  const needsUsableQuantity=mode==='batch' && inspectionReport==='concern_photo';
  const hazardReported=concern==='contamination' || moisture==='Oil' || moisture==='Chemical';
  const usableLimit=Number(quantity)-(concern==='stain'?1:0);
  const usableQuantityReady=!needsUsableQuantity || hazardReported || (/^\d+$/.test(usableQuantity.trim()) && Number(usableQuantity)<=usableLimit);
  const detailsReady=valid && !!exposure && usableQuantityReady &&
    (inspectionReport==='none_seen' || (inspectionReport==='concern_photo' && (concernPhotos.length>0 || hazardReported) && !!concern &&
      (concern!=='wet' || !!moisture)));
  const analyze=async()=>{
    if(lock.current || !mainPhoto || preview?.status!=='supported' || nextView || !detailsReady)return;
    Keyboard.dismiss();
    lock.current=true;setBusy(true);setError('');
    const request=requestId || `session_${Date.now()}_${Math.random().toString(36).slice(2,10)}`;
    if(!requestId)setRequestId(request);
    const details:ScanDetails={
      mode,quantity:Number(quantity),approximate_size:size,inspection_report:inspectionReport,previous_contents:exposure,
      condition_policy:'visible-inspection-v2',capture_mode:'material-guided-v1',
      ...(inspectionReport==='concern_photo'?{reported_concern:concern}:{}),
      ...(concern==='wet' && moisture?{moisture_cause:moisture}:{}),
      ...(needsUsableQuantity?{usable_quantity:hazardReported?0:Number(usableQuantity)}:{}),
    };
    const previewToken=preview.token;
    try{
      const {scene}=await createScene(mainPhoto.uri,request,mainPhoto.frame,true,{
        primaryView:'front',views:viewKeys.flatMap(view=>{
          const photo=sidePhotos[view];
          return photo?[{view,...photo}]:[];
        }),details,
        ...(previewToken?{previewToken}:{}),
        ...(preview.resinCode?{resinCode:preview.resinCode}:{}),
        ...(concernPhotos.length?{concernPhotos}:{}),
      });
      if(scene.status==='failed'){
        setRequestId('');
        throw new Error(scene.error || 'Analysis failed. Your photos are kept; try again.');
      }
      if(scene.status==='processing')throw new Error('Still processing. Wait and retry.');
      scanDraft.clear();onComplete(scene);
    }
    catch(e){setError(e instanceof Error?e.message:'Unable to analyze. Your photos are kept.');}
    finally{lock.current=false;setBusy(false);}
  };
  const validateView=async({photo,view}:PendingPhoto)=>{
    if(lock.current || view==='concern' || !category)return;
    lock.current=true;
    setBusy(true);
    setViewError('');
    setNeedsRetake(false);
    try{
      const result=await checkScanView(photo.uri,photo.frame,category,view);
      if(result.status!=='view_ready'){
        setNeedsRetake(result.status==='photo_review');
        setViewError(result.reason || 'Could not check this photo. Try again.');
      }else{
        setPendingPhoto(current=>current && {...current,outline:result});
      }
    }catch(error){
      setViewError(error instanceof Error?error.message:'Could not check this photo. Try again.');
    }finally{
      lock.current=false;
      setBusy(false);
    }
  };
  if(!scanDraft.ready)return <View style={u.page}><Text accessibilityLiveRegion="polite" style={u.body}>Restoring scan draft…</Text></View>;
  if(pendingPhoto){
    const viewName=pendingPhoto.view==='concern'?'close-up':pendingPhoto.view==='inside'?'inside':
      requiredViews.find(({view})=>view===pendingPhoto.view)?.name.toLowerCase();
    const usePhoto=()=>{
      if(lock.current || viewError)return;
      const {photo,view,replaceIndex}=pendingPhoto;
      if(view==='concern'){
        setConcernPhotos(previous=>replaceIndex===undefined?[...previous,photo]:previous.map((entry,index)=>index===replaceIndex?photo:entry));
        setInspectionReport('concern_photo');
      }else{
        setSidePhotos(previous=>({...previous,[view]:photo}));
      }
      changed();
      setPendingPhoto(undefined);
    };
    return <ScreenTransition screen="review-photo" style={u.screen}><ScrollView contentContainerStyle={u.page}>
      <ScreenHeader backLabel="Close photo" backAccessibilityLabel="Close photo" onBack={back} disabled={busy}/>
      <Text accessibilityRole="header" style={u.title}>{`Review ${viewName} photo`}</Text>
      <View style={u.card}>
        <OutlinedPhoto label={`Captured ${viewName} photo`} photo={pendingPhoto.photo} outline={pendingPhoto.outline} color="#1b7954"/>
        {busy?<LoadingState label="Checking this photo…"/>:null}
        {viewError?<Text accessibilityRole="alert" style={u.error}>{viewError}</Text>:null}
      </View>
      {viewError && !needsRetake?<Action title="Try again" disabled={busy} onPress={()=>{void validateView(pendingPhoto);}}/>:null}
      <Action title="Use this photo" variant="primary" disabled={busy || !!viewError} onPress={usePhoto}/>
      <Action title="Retake photo" disabled={busy} onPress={()=>{setTaking(pendingPhoto.view);setPendingPhoto(undefined);}}/>
    </ScrollView></ScreenTransition>;
  }
  if(taking)return renderCamera((uri,frame)=>{
    const photo={uri,frame:frame || GALLERY_FRAME};
    changed();setTaking(null);
    if(taking!=='front'){
      const next={photo,view:taking,replaceIndex};
      setViewError('');
      setNeedsRetake(false);
      setPendingPhoto(next);
      void validateView(next);
      return;
    }
    scanDraft.setDraft(current=>({...EMPTY_DRAFT,quantity:current.quantity,mainPhoto:photo}));
    setUnitPicker(false);
    void checkMainPhoto(photo);
  },back,taking==='concern'?'Show the concern clearly and keep part of the same item in view.':
    taking==='front'?'Show the whole item. For a batch, frame one piece.':
      taking==='inside'?insideHint:requiredViews.find(({view})=>view===taking)?.hint || '');
  if(mainPhoto && stage==='preview'){
    const title=preview?.status==='supported'?(SCAN_MATERIAL_NAMES[preview.label] || 'Supported material'):
      preview?.status==='special_handling'?(preview.handling_kind==='separate'?'Keep this item separate':preview.uncertain?'Possible Hazard':'Hazardous'):
        preview?.status==='out_of_scope'?(preview.compost_candidate?'For Composting':'For Disposal'):
        preview?.status==='photo_review'?"Couldn't identify the material":preview?.status==='unavailable'?'Material Check Unavailable':'Checking your item';
    const excluded=preview?.status==='special_handling' || preview?.status==='out_of_scope';
    const canReportResin=preview?.status==='photo_review' && !!preview.resin_review_token &&
      !!preview.resin_capture_plans?.['1'] && !!preview.resin_capture_plans?.['2'];
    const reportCode=(code:'1'|'2')=>{
      if(preview?.status!=='photo_review' || !preview.resin_review_token)return;
      const plan=preview.resin_capture_plans?.[code];
      if(!plan?.views.length)return;
      setPreview({...preview,status:'supported',label:code==='1'?'pete_bottles':'hdpe_containers',
        reason:`Recycling code #${code} recorded. Photograph the remaining sides to continue.`,
        capture_plan:plan,
        token:preview.resin_review_token,resinCode:code});
    };
    return <ScreenTransition screen="material-preview" style={u.screen}><ScrollView key="material-preview" contentContainerStyle={u.page}>
      <ScreenHeader backLabel="Back" backAccessibilityLabel="Back" onBack={back} disabled={busy}/>
      <Text style={u.title}>1. Photograph the item</Text>
      <View style={u.card}>
        <Pressable accessibilityRole="button" accessibilityLabel="Enlarge main photo" disabled={busy} onPress={()=>showPhoto(mainPhoto,'Main photo')}>
          <OutlinedPhoto label="Main photo preview" photo={mainPhoto} outline={preview} color={preview?.status==='supported'?'#1b7954':preview?.status==='special_handling'?'#ad3824':'#986b20'}/>
        </Pressable>
        {busy?<LoadingState label="Checking your item…"/>:!excluded?<>
          <Text accessibilityRole="header" style={u.heading}>{error?'Material Check Unavailable':title}</Text>
          {error?<Text accessibilityRole="alert" style={u.error}>{error}</Text>:preview?.reason?<Text style={u.body}>{preview.reason}</Text>:null}
        </>:null}
        {!busy && preview?.quality_warning?<Text style={u.small}>{preview.quality_warning}</Text>:null}
        <MaterialScores preview={preview}/>
        {category?<MaterialHelp key={category} material={category}/>:null}
      </View>
      {excluded?<View accessibilityRole="alert" style={[u.card,{backgroundColor:'#fff1e8',borderColor:'#edc5a8'}]}>
        <ShieldAlert size={24} color="#a33e21"/>
        <Text style={[u.heading,{color:'#a33e21'}]}>{title}</Text><Text style={u.body}>{preview?.reason}</Text>
      </View>:null}
      {canReportResin?<View style={u.card}>
        <Text style={u.heading}>Find the plastic code</Text>
        <Text style={u.body}>If it is safe to turn over the bottle or container, look for a small triangle molded into the base. If the mark is faint, tilt it under a light to read the number inside.</Text>
        <View style={u.buttonRow}>
          <PlasticCodeExample code="1" label="Water and soft drink bottles"/>
          <PlasticCodeExample code="2" label="Thick plastic jugs and bottles"/>
        </View>
        <Text style={u.body}>Choose the number you can read on the item. For a batch, check that every piece has the same code.</Text>
        <Action title="My item has code #1" onPress={()=>reportCode('1')}/>
        <Action title="My item has code #2" onPress={()=>reportCode('2')}/>
        <Text style={u.small}>No readable code or a different number? Tap Retake photo below.</Text>
      </View>:null}
      {preview?.status==='supported'?<Action title="Photograph the other sides" variant="primary" onPress={()=>setStage('views')}/>:null}
      {!busy && (!preview || preview.status==='unavailable')?<>
        <Text style={u.small}>Your photo is kept. You can retry the check or choose the material manually.</Text>
        <Action title="Try again" variant="primary" onPress={()=>{void checkMainPhoto(mainPhoto);}}/>
      </>:null}
      {!busy?<Action title="Retake photo" variant={preview?.status==='photo_review' && !canReportResin?'primary':'secondary'} onPress={()=>setTaking('front')}/>:null}
      {!busy && preview?.status==='supported'?<Action title="Choose a different material" variant="ghost" onPress={onManual}/>:null}
      {!busy && (!preview || preview.status==='photo_review' || preview.status==='unavailable')?<Action title="Choose material without a photo" variant="ghost" onPress={onManual}/>:null}
      <Action title="Discard scan draft" variant="ghost" disabled={busy} onPress={discard}/>
    </ScrollView>{photoViewer}</ScreenTransition>;
  }
  if(!mainPhoto)return <Modal visible transparent animationType="fade" onRequestClose={onBack}>
    <View style={photoGuide.backdrop}>
      <View style={photoGuide.panel} accessibilityViewIsModal>
        <ScrollView style={photoGuide.content}>
          <Text accessibilityRole="header" style={photoGuide.title}>Take your main photo</Text>
          <View style={photoGuide.instructions}>
            <View style={photoGuide.tip}>
              <Focus size={18} color="#176b45" accessible={false}/>
              <Text style={photoGuide.tipText}>{'Frame the whole item.\nShow its front or widest side.'}</Text>
            </View>
            <View style={photoGuide.tip}>
              <Sun size={18} color="#176b45" accessible={false}/>
              <Text style={photoGuide.tipText}>Use good light and a plain background.</Text>
            </View>
            <View style={photoGuide.tip}>
              <Layers size={18} color="#176b45" accessible={false}/>
              <Text style={photoGuide.tipText}>For a batch of the same material and size, photograph one piece.</Text>
            </View>
            <View style={photoGuide.tip}>
              <ShieldAlert size={18} color="#875617" accessible={false}/>
              <Text style={photoGuide.tipText}>Leave leaking, sharp, or unsafe items in place.</Text>
            </View>
          </View>
          <View style={photoGuide.examples}>
            <Text accessibilityRole="header" style={photoGuide.exampleHeading}>Material examples</Text>
            <SwipeCards name="material example" autoAdvance progressAtTop cardStyle={photoGuide.exampleCard} cards={Object.entries(MATERIAL_EXAMPLE_PHOTOS).map(([label,photo])=>({key:label,render:(nearby)=><>
              <Text accessibilityRole="header" style={photoGuide.caption}>{SCAN_MATERIAL_NAMES[label]}</Text>
              <View style={photoGuide.photoFrame}>
                {nearby?<Image source={photo} resizeMode="cover" resizeMethod="resize" fadeDuration={0} style={photoGuide.photo}/>:null}
              </View>
            </>}))}/>
          </View>
        </ScrollView>
        <View style={photoGuide.controls}>
          <Action title="Open camera" icon={Camera} variant="primary" style={photoGuide.openCamera} onPress={()=>setTaking('front')}/>
          <View style={photoGuide.secondaryActions}>
            {onHistory && <Action title="Scan History" variant="ghost" style={photoGuide.secondaryAction} onPress={onHistory}/>}
            <Action title="Cancel scan" variant="ghost" style={photoGuide.secondaryAction} onPress={discard}/>
          </View>
        </View>
      </View>
    </View>
  </Modal>;
  if(stage==='views')return <ScreenTransition screen="item-views" style={u.screen}><ScrollView key="item-views" contentContainerStyle={u.page}>
    <ScreenHeader backLabel="Front photo" backAccessibilityLabel="Front photo" onBack={back}/>
    <Text accessibilityRole="header" style={u.title}>Required photos</Text>
    <Text accessibilityLiveRegion="polite" style={u.body}>{capturedCount} of {requiredViews.length+1} required photos taken</Text>
    <Text style={u.body}>Show the same item in each view.</Text>
    {nextView?<View style={u.card}><Text style={u.heading}>{nextView.name}</Text><Text style={u.body}>{nextView.hint}</Text>
      <Action title={`Take ${nextView.name.toLowerCase()} photo`} variant="primary" onPress={()=>setTaking(nextView.view)}/>
    </View>:null}
    {!nextView && capturePlan?.inside?<View style={u.card}>
      <Camera size={24} color="#176b45"/>
      <Text style={u.heading}>Inside the item (optional)</Text>
      <Text style={u.body}>{insideHint}</Text>
      {sidePhotos.inside?<Pressable accessibilityRole="button" accessibilityLabel="Enlarge inside photo" onPress={()=>showPhoto(sidePhotos.inside!,'Inside photo')}>
        <Image accessibilityLabel="Inside photo" source={photoSource(sidePhotos.inside)} style={{height:85,width:130}} resizeMode="contain"/>
      </Pressable>:null}
      <Action title={sidePhotos.inside?'Retake inside photo':'Take inside photo'} onPress={()=>setTaking('inside')}/>
      {sidePhotos.inside?<Action title="Remove inside photo" variant="ghost" onPress={()=>{
        setSidePhotos(previous=>({...previous,inside:undefined}));changed();
      }}/>:null}
    </View>:null}
    <Action title="Continue to item details" variant="primary" disabled={!!nextView} onPress={()=>setStage('details')}/>
    {([{view:'front' as const,name:'Front',photo:mainPhoto},...requiredViews.map(item=>({...item,photo:sidePhotos[item.view]}))]).map(({view,name,photo})=><View key={view} style={u.card}>
      {photo?<Check size={24} color="#176b45"/>:<Camera size={24} color="#176b45"/>}
      <Text style={u.heading}>{name}</Text>
      {photo?<><Pressable accessibilityRole="button" accessibilityLabel={`Enlarge ${name.toLowerCase()} photo`} onPress={()=>showPhoto(photo,`${name} photo`)}>
        <Image accessibilityLabel={`${name} photo`} source={photoSource(photo)} style={{height:85,width:130}} resizeMode="contain"/>
      </Pressable>
        <Action title={`Retake ${name.toLowerCase()} photo`} onPress={()=>setTaking(view)}/></>:null}
    </View>)}
  </ScrollView>{photoViewer}</ScreenTransition>;
  const setReport=(value:ReportedConcern|undefined)=>{
    setInspectionReport(value?'concern_photo':'none_seen');setConcern(value);
    if(!value)setConcernPhotos([]);
    setMoisture('');setUsableQuantity('');changed();
  };
  return <ScreenTransition screen="item-details" style={u.screen}><ScrollView key="item-details" contentContainerStyle={u.page} keyboardShouldPersistTaps="handled">
    <ScreenHeader backLabel="Item photos" backAccessibilityLabel="Item photos" onBack={back} disabled={busy}/>
    <ClipboardList size={28} color="#176b45"/>
    <Text accessibilityRole="header" style={u.title}>2. Tell us about the item</Text>
    {category?<View style={u.card}>
      <Image source={SCAN_MATERIAL_ICONS[category]} resizeMode="contain" style={{width:48,height:48}}/>
      <Text style={u.heading}>{SCAN_MATERIAL_NAMES[category]}</Text>
      <MaterialHelp key={category} material={category}/>
    </View>:null}
    <Field label="How many pieces?" placeholder="1–100,000" numeric value={quantity} editable={!busy} onChange={v=>{setQuantity(v);setUsableQuantity('');if(inspectionReport==='none_seen')setInspectionReport(undefined);changed();}}/>
    <Text style={u.fieldLabel}>Size of one item</Text>
    <Text style={u.small}>Scan different sizes separately.</Text>
    {category==='paper'?<View style={u.row}>
      {[...PAPER_SIZES,MANUAL_SIZE].map(value=><Chip key={value} title={value} selected={paperSize===value} disabled={busy} onPress={()=>{setPaperSize(value);changed();}}/>)}
    </View>:null}
    {category!=='paper' || paperSize===MANUAL_SIZE?<View>
      {measureLabels.map(label=><Field key={label} label={label} numeric value={measurements[label] || ''} editable={!busy}
        onChange={value=>{setMeasurements(previous=>({...previous,[label]:value}));changed();}}/>)}
      <Action title="Measurement unit" label={unit?`Measurement unit (${unit})`:'Measurement unit'} expanded={unitPicker} disabled={busy} onPress={()=>setUnitPicker(open=>!open)}/>
      {unitPicker?<View style={u.row}>{Object.keys(units).map(value=><Chip key={value} title={value} selected={unit===value} disabled={busy}
        onPress={()=>{setUnit(value);setUnitPicker(false);changed();}}/>)}</View>:null}
      {unit==='g' || unit==='kg'?<Text style={u.small}>Projects that require volume need a capacity measurement.</Text>:null}
    </View>:null}
    <Text style={u.fieldLabel}>Check for damage or dirt</Text>
    <Text style={u.body}>Inspect every piece, including edges and any inside you can see safely.</Text>
    <View style={u.row}>
      <Chip title="I found no problems" selected={inspectionReport==='none_seen'} disabled={busy} onPress={()=>setReport(undefined)}/>
      {CONCERNS.map(({value,label})=><Chip key={value} title={label} selected={concern===value} disabled={busy}
        onPress={()=>{if(concern!==value)setReport(value);}}/>)}
    </View>
    {concern==='wet'?<>
      <Text style={u.fieldLabel}>What caused the damp area?</Text>
      <View style={u.row}>{MOISTURE_CAUSES.map(value=><Chip key={value} title={value==='Unknown'?'Not sure':value} selected={moisture===value} disabled={busy}
        onPress={()=>{setMoisture(value);changed();}}/>)}</View>
    </>:null}
    <Text style={u.fieldLabel}>What was inside the item or spilled on it?</Text>
    <Text style={u.small}>Report past contact with chemicals or cleaning products even if the item looks clean.</Text>
    <View style={u.row}>{EXPOSURES.map(({value,label})=><Chip key={value} title={label} selected={exposure===value} disabled={busy}
      onPress={()=>{setExposure(value);changed();}}/>)}</View>
    {hazardReported || exposure==='Chemical or cleaning product'?<Text accessibilityRole="alert" style={u.body}>Keep the affected items separate. Only take a close-up if it is safe.</Text>:null}
    {inspectionReport==='concern_photo'?<Action title={concernPhotos.length?'Add another close-up':'Take a close-up of a problem'}
      disabled={busy} onPress={()=>{setReplaceIndex(undefined);setTaking('concern');}}/>:null}
    {concernPhotos.length>0?<View style={u.card}>
      <Text style={u.fieldLabel}>Inspection close-ups</Text>
      {concernPhotos.map((photo,index)=><View key={`${photo.uri}-${index}`}>
        <Image accessibilityLabel={`Inspection close-up ${index+1}`}
          source={{uri:/^(file|content):/.test(photo.uri)?photo.uri:`file://${photo.uri}`}}
          style={u.photo} resizeMode="contain"/>
        <Action title={`Retake close-up ${index+1}`} disabled={busy} onPress={()=>{setReplaceIndex(index);setTaking('concern');}}/>
        <Action title={`Remove close-up ${index+1}`} variant="ghost" disabled={busy} onPress={()=>{
          setConcernPhotos(previous=>previous.filter((_,position)=>position!==index));
          changed();
        }}/>
      </View>)}
    </View>:null}
    {needsUsableQuantity && !hazardReported?<Field label={batchInspection?.question || 'Usable pieces after inspection'} placeholder="e.g. 2" numeric value={usableQuantity} editable={!busy}
      onChange={v=>{setUsableQuantity(v);changed();}}/>:null}
    {needsUsableQuantity && !hazardReported?<Text style={u.small}>Set aside {batchInspection?.exclude || 'pieces with visible problems'}. Enter 0 if none remain.</Text>:null}
    {needsUsableQuantity && !hazardReported && usableQuantity && !usableQuantityReady?<Text accessibilityRole="alert" style={u.error}>{`Enter a whole number from 0 to ${Math.max(0,usableLimit)}.`}</Text>:null}
    {error?<Text accessibilityRole="alert" style={u.error}>{error}</Text>:null}
    {busy?<LoadingState label="Analyzing your photos and answers…"/>:null}
    <Action title={error?'Try again':'Check my item'} variant="primary" disabled={busy || !detailsReady} onPress={analyze}/>
    <Action title="Choose material without a photo" variant="ghost" disabled={busy} onPress={onManual}/>
  </ScrollView></ScreenTransition>;
}

const photoGuide=StyleSheet.create({
  backdrop:{flex:1,justifyContent:'center',alignItems:'center',paddingHorizontal:16,paddingVertical:12,backgroundColor:'#091912aa'},
  panel:{width:'100%',maxWidth:480,maxHeight:'89%',backgroundColor:'#f7f9f5',borderRadius:22,overflow:'hidden'},
  content:{flexGrow:0,flexShrink:1},
  title:{color:'#143f30',fontSize:20,lineHeight:27,fontWeight:'800',paddingHorizontal:18,paddingTop:14,paddingBottom:9},
  instructions:{marginHorizontal:16,paddingHorizontal:10,paddingVertical:8,gap:7,borderRadius:12,backgroundColor:'#e9f3eb'},
  tip:{flexDirection:'row',alignItems:'flex-start',gap:9},
  tipText:{flex:1,minWidth:0,color:'#254535',fontSize:13,lineHeight:18,fontWeight:'600',includeFontPadding:false},
  examples:{width:'100%',maxWidth:256,alignSelf:'center',paddingHorizontal:4,paddingTop:8,paddingBottom:4},
  exampleHeading:{color:'#143f30',fontSize:14,lineHeight:20,fontWeight:'700',paddingHorizontal:14},
  exampleCard:{padding:0},
  photoFrame:{width:'100%',aspectRatio:1,backgroundColor:'#edf4ee',borderBottomLeftRadius:22,borderBottomRightRadius:22,overflow:'hidden'},
  photo:{width:'100%',height:'100%'},
  caption:{color:'#143f30',fontSize:15,lineHeight:20,fontWeight:'700',paddingHorizontal:12,paddingVertical:8},
  controls:{paddingHorizontal:16,paddingTop:6,paddingBottom:4,borderTopWidth:1,borderTopColor:'#e0e8df'},
  openCamera:{alignSelf:'center',minWidth:176,maxWidth:'100%',marginVertical:0,minHeight:44,paddingVertical:8},
  secondaryActions:{flexDirection:'row',justifyContent:'center'},
  secondaryAction:{flex:1,marginVertical:0,minHeight:44,paddingHorizontal:6,paddingVertical:6},
});
