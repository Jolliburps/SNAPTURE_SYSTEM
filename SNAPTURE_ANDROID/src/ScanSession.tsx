import React,{useRef,useState} from 'react';
import {BackHandler,Image,Keyboard,Modal,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import Recycle from 'lucide-react-native/icons/recycle';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import Trash from 'lucide-react-native/icons/trash';
import Leaf from 'lucide-react-native/icons/leaf';
import Camera from 'lucide-react-native/icons/camera';
import Check from 'lucide-react-native/icons/check';
import ClipboardList from 'lucide-react-native/icons/clipboard-list';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import Ruler from 'lucide-react-native/icons/ruler';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import {checkScanView,createScene,previewScanMaterial,type CaptureFrame,type MaterialPreview,type OutsideItemView,type ReportedConcern,type ScanDetails,type ScanScene} from './api';
import {SCAN_MATERIAL_ICONS,SCAN_MATERIAL_NAMES} from './detectionPresentation';
import {GALLERY_FRAME} from './CaptureGuide';
import {Action,Chip,Field,PhotoViewer,Processing,ReviewablePhoto,ScreenHeader,u} from './UpcyclingUI';
import {MATERIAL_EXAMPLE_PHOTOS} from './MaterialConditionGuide';
import {BATCH_INSPECTION} from './BatchInspection';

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

type Photo={uri:string;frame:CaptureFrame;box?:number[]};
const CONCERNS:Record<ReportedConcern,string>={
  stain:'Stain',contamination:'Possible mold or chemical contamination',wet:'Wet or damp',
  dirt:'Dirt that can be cleaned off',minor_damage:'Small tear, bend, or chip',unknown:'Other or not sure',
};
const MOISTURE_OPTIONS=['Water','Oil','Chemical','Unknown'] as const;

function handlingMessage(preview:MaterialPreview){
  if(preview.status==='special_handling'){
    const name=preview.object_name;
    const subject=name==='mirror' || name==='tabletop vanity mirror'?'a mirror':
      name==='broken glass'?'broken glass':
      name==='glass bottle or glass jar' || name==='glass drinking cup'?'glass':
      name==='metal can'?'a metal can':name==='metal spoon or fork' || name==='metal tool'?'a metal item':null;
    const instruction=name==='broken glass'
      ?'Avoid touching it with bare hands. Use a sturdy container with a lid and label it “Broken glass.”'
      :preview.handling_kind==='separate'
        ?'Keep it separate from other waste. Watch out for broken or sharp edges.'
        :'Keep it separate from other waste. Do not open or take it apart.';
    return {title:preview.uncertain?'Possible Hazard':'Hazardous',label:'For Disposal',Icon:ShieldAlert,
      reason:subject?`This looks like ${subject}. ${instruction}`:instruction,
      next:'Ask your barangay where to take it.',
      retry:name==='glass bottle or glass jar'?'If the container is plastic, retake the photo with the recycling number on the bottom visible, if it has one.':undefined};
  }
  if(preview.status!=='out_of_scope')return null;
  if(preview.compost_candidate)return {title:'For Composting',Icon:Leaf,
    reason:'Remove any packaging first. Fruit peels and vegetable scraps can go into home compost.',
    next:'Keep meat, fish, dairy, and greasy leftovers separate. Ask your barangay how to put them out for collection.'};
  const wrapper=['plastic bag or plastic wrapper','plastic sachet'].includes(preview.object_name || '');
  const electronics=['electronic waste','mobile phone','computer keyboard','computer monitor','computer mouse','laptop computer','wristwatch','smartwatch'].includes(preview.object_name || '');
  if(preview.object_name==='drinking cup or tumbler')return {title:'For Disposal',Icon:Trash,
    reason:'This looks like a cup or tumbler. The photo could not confirm whether it is glass or plastic.',
    next:'If it is glass, keep it separate from other waste. Ask your barangay where to take it.',
    retry:'If it is plastic, retake the photo with the recycling number on the bottom visible, if it has one.'};
  return {title:'For Disposal',Icon:Trash,
    reason:wrapper?'Separate the packaging from leftover food.':electronics?'Keep broken electronics separate from regular waste.':'SNAPTURE has no upcycling projects for this item.',
    next:electronics?'Ask your barangay where to drop off broken electronics.':'Ask your barangay how this item should be collected.'};
}
const VIEW_GUIDES:Record<OutsideItemView,{name:string;hint:string}>={
  back:{name:'Back',hint:'Show the opposite face of the same item or group.'},
  left:{name:'Left side',hint:'Show the left edge or side from the front position.'},
  right:{name:'Right side',hint:'Show the opposite edge or side.'},
  side:{name:'Edge',hint:'Show an edge so cracks, tears or bends are visible.'},
  top:{name:'Top',hint:'Show the top and the area around the opening.'},
  bottom:{name:'Bottom',hint:'Show the base. For plastic, include the recycling number if visible.'},
};
const LEGACY_VIEWS:OutsideItemView[]=['back','left','right','top','bottom'];
const INSIDE_HINT='If the container is already open, aim at the inside walls and base. Skip this photo if you can’t see inside safely. Do not open a sealed or unknown container just for a photo.';
type ItemView=OutsideItemView|'inside';
const PAPER_GUIDANCE='Unfold the paper and lay it flat. Show the whole sheet, including the edges.';
const INSPECTION:Record<string,string>={
  paper:'Check the front, back, and edges. Photograph any tears, stains, damp areas, or damage.',
  pete_bottles:'Check the outside, opening, base, and inside where you can see safely.',
  hdpe_containers:'Check the outside, opening, base, and inside where you can see safely.',
  cardboard:'Check the faces, corners, folds, edges, and the inside if open.',
  coconut_shells:'Check the outside, inside, and rim for cracks or sharp edges.',
  fabric_scraps:'Spread the fabric. Check both sides and edges for holes, stains, or damp areas.',
  dry_untreated_wood_scraps:'Check the faces, edges, and cut end for splits, coatings, or hardware.',
};
const photoSource=(photo:Photo)=>({uri:/^(file|content):/.test(photo.uri)?photo.uri:`file://${photo.uri}`});
function cropPhoto(photo:Photo,width:number,height:number){
  if(photo.box)return photo.box;
  const frame=photo.frame;
  const visibleWidth=Math.min(width,height*frame.aspect);
  const visibleHeight=Math.min(height,width/frame.aspect);
  const left=(width-visibleWidth)/2,top=(height-visibleHeight)/2;
  return [(left+frame.x*visibleWidth)/width,(top+frame.y*visibleHeight)/height,
    (left+(frame.x+frame.width)*visibleWidth)/width,(top+(frame.y+frame.height)*visibleHeight)/height];
}
const BOTTLE_UNITS = {'mL':1, L:1000, 'US fl oz':29.5735295625, g:1, kg:1000} as const;
const LENGTH_UNITS = {cm:10, mm:1, in:25.4} as const;
const PAPER_SIZES = ['A3','A4','A5','Letter','Legal'];
const UNIT_NAMES:Record<string,string> = {
  mL:'Milliliters',L:'Liters','US fl oz':'US fluid ounces',g:'Grams',kg:'Kilograms',
  cm:'Centimeters',mm:'Millimeters',in:'Inches',
};
type SizeGuide = {
  fields:string[];
  units:Readonly<Record<string,number>>;
  presets?:string[];
  samples:string[];
  example:string;
};
const SIZE_GUIDANCE:Record<string,SizeGuide> = {
  pete_bottles:{fields:['Bottle size'],units:BOTTLE_UNITS,samples:['500'],example:'Look for the size on the bottle label. If it says 500 mL, type 500 and choose mL.'},
  hdpe_containers:{fields:['Container size'],units:BOTTLE_UNITS,samples:['1'],example:'Check the label or base. If it says 1 L, type 1 and choose L.'},
  paper:{fields:['Length','Width'],units:LENGTH_UNITS,presets:PAPER_SIZES,samples:['11','8.5'],example:'If you’re using a ruler, measure the long and short sides. For 11 × 8.5 inches, type 11 and 8.5, then choose in.'},
  cardboard:{fields:['Length','Width'],units:LENGTH_UNITS,samples:['20','10'],example:'Measure the long and short sides of one piece. For 20 × 10 cm, type 20 and 10, then choose cm.'},
  fabric_scraps:{fields:['Length','Width'],units:LENGTH_UNITS,samples:['25','15'],example:'Lay one piece flat first. For 25 × 15 cm, type 25 and 15, then choose cm.'},
  coconut_shells:{fields:['Widest diameter'],units:LENGTH_UNITS,samples:['10'],example:'Use a ruler to measure straight across the widest part. If it’s 10 cm, type 10 and choose cm.'},
  dry_untreated_wood_scraps:{fields:['Length','Width','Thickness'],units:LENGTH_UNITS,samples:['30','8','2'],example:'Measure the long side, the short side, and how thick the piece is. For 30 × 8 × 2 cm, type 30, 8, and 2, then choose cm.'},
};

function SizeFields({guide,amounts,unit,editable,onAmount,onUnit}:{
  guide:SizeGuide;amounts:string[];unit:string;editable:boolean;onAmount:(index:number,value:string)=>void;onUnit:(value:string)=>void;
}){
  const [expanded,setExpanded]=useState(false);
  const preset=guide.presets?.includes(unit);
  return <View style={u.field}>
    {guide.presets?<><Text style={u.body}>Tap the paper size if you know it.</Text>
      <View style={u.row}>{guide.presets.map(option=><Chip key={option} title={option} selected={unit===option}
        disabled={!editable} onPress={()=>{setExpanded(false);onUnit(option);}}/>)}</View>
      {preset?<Action title="Measure with a ruler instead" disabled={!editable} onPress={()=>onUnit('')}/>:null}
    </>:null}
    {!preset?<><Text style={u.body}>{guide.example}</Text>
    <Text style={[u.fieldLabel,{fontSize:16}]}>{guide.fields[0]}</Text>
    <View style={{flexDirection:'row',alignItems:'flex-start',gap:12}}>
      <TextInput accessibilityLabel={guide.fields[0]} value={amounts[0] || ''} onChangeText={value=>onAmount(0,value)} editable={editable}
        keyboardType="decimal-pad" placeholder={`e.g. ${guide.samples[0]}`} placeholderTextColor="#65776d"
        maxLength={24} style={[u.input,u.buttonSlot,{fontSize:17,minHeight:52}]}/>
        <Pressable accessibilityRole="button" accessibilityLabel="Measurement unit" accessibilityValue={{text:unit?UNIT_NAMES[unit]:'Choose unit'}}
          accessibilityState={{expanded,disabled:!editable}} disabled={!editable}
          onPress={()=>{Keyboard.dismiss();setExpanded(value=>!value);}}
          style={[u.input,{minHeight:52,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}]}>
          <Text style={u.link}>{unit || 'Choose unit'}</Text>
          <ChevronDown size={18} color="#176b45"/>
        </Pressable>
    </View>
    {expanded?Object.keys(guide.units).map(option=><Pressable key={option} accessibilityRole="button" accessibilityLabel={option}
      accessibilityHint={UNIT_NAMES[option]} accessibilityState={{selected:unit===option,disabled:!editable}} disabled={!editable}
      onPress={()=>{onUnit(option);setExpanded(false);}}
      style={[u.input,{marginTop:6,minHeight:52,justifyContent:'center',backgroundColor:unit===option?'#edf3e9':'#fafcf9'}]}>
      <Text style={u.link}>{`${UNIT_NAMES[option]} (${option})`}</Text>
    </Pressable>):null}
    {guide.fields.slice(1).map((label,index)=><Field key={label} label={label} value={amounts[index+1] || ''}
      onChange={value=>onAmount(index+1,value)} editable={editable} numeric placeholder={`e.g. ${guide.samples[index+1]}`}/>)}
    </>:null}
  </View>;
}

function MainPhotoPreview({photo,preview,onRetake}:{photo:Photo;preview:MaterialPreview|null;onRetake?:()=>void}){
  const [layout,setLayout]=useState({width:0,height:0});
  const [open,setOpen]=useState(false);
  const width=preview?.image_width || 0, height=preview?.image_height || 0;
  const scale=width && height?Math.min(layout.width/width,layout.height/height):0;
  const regions=preview?.box?[{box:preview.box,object_name:preview.object_name}]:preview?.regions || [];
  const color=preview?.status==='supported'?'#176b45':preview?.status==='special_handling'?'#a33e21':'#785311';
  return <><Pressable accessibilityRole="button" accessibilityLabel="Enlarge main photo" onPress={()=>setOpen(true)}
    style={[u.photo,{overflow:'hidden'}]} onLayout={event=>setLayout(event.nativeEvent.layout)}>
    <Image accessibilityLabel="Main photo preview" source={photoSource(photo)} style={{width:'100%',height:'100%'}} resizeMode="contain"/>
    {scale>0?regions.map(({box:[x1,y1,x2,y2],object_name},index)=>{
      const left=(layout.width-width*scale)/2+x1*width*scale;
      const top=(layout.height-height*scale)/2+y1*height*scale;
      const boxWidth=(x2-x1)*width*scale;
      const boxHeight=(y2-y1)*height*scale;
      const label=preview?.status==='supported'?object_name:undefined;
      return <View key={index} pointerEvents="none" accessible accessibilityLabel="Detected object outline" style={{
      position:'absolute',left,top,
      width:boxWidth,height:boxHeight,borderWidth:2,borderRadius:5,
      borderColor:color,overflow:'hidden',
    }}>{label && boxWidth>=28 && boxHeight>=24?<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.8}
      style={{alignSelf:'stretch',color:'#fff',backgroundColor:color,fontSize:12,fontWeight:'700',paddingHorizontal:3,paddingVertical:2}}>{label}</Text>:null}</View>;
    }):null}
  </Pressable>{open?<PhotoViewer source={photoSource(photo)} label="Main photo" crop={(w,h)=>cropPhoto({...photo,box:preview?.box},w,h)} onClose={()=>setOpen(false)} onRetake={onRetake?()=>{setOpen(false);onRetake();}:undefined}/>:null}</>;
}
export default function ScanSession({renderCamera,onBack,onManual,onComplete}:{renderCamera:(capture:(uri:string,frame?:CaptureFrame)=>void,back:()=>void,hint:string)=>React.ReactNode;onBack:()=>void;onManual:()=>void;onComplete:(scene:ScanScene)=>void}){
  const [mainPhoto,setMainPhoto]=useState<Photo>(),[taking,setTaking]=useState<'front'|'concern'|ItemView|null>(null);
  const [sidePhotos,setSidePhotos]=useState<Partial<Record<ItemView,Photo>>>({});
  const [preview,setPreview]=useState<MaterialPreview|null>(null),[stage,setStage]=useState<'preview'|'views'|'details'>('preview');
  const [quantity,setQuantity]=useState('');
  const [sizeAmounts,setSizeAmounts]=useState<string[]>([]);
  const [sizeUnit,setSizeUnit]=useState('');
  const [inspectionReport,setInspectionReport]=useState<ScanDetails['inspection_report']>();
  const [reportedConcern,setReportedConcern]=useState<ReportedConcern>();
  const [moisture,setMoisture]=useState<typeof MOISTURE_OPTIONS[number]>();
  const [concernPhotos,setConcernPhotos]=useState<Photo[]>([]);
  const [pending,setPending]=useState<{photo:Photo;view:ItemView|'concern';index?:number}>();
  const [viewError,setViewError]=useState('');
  const [viewRejected,setViewRejected]=useState(false);
  const [replaceConcern,setReplaceConcern]=useState<number>();
  const [usableQuantity,setUsableQuantity]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),request=useRef('');
  const back=()=>{
    if(lock.current)return;
    if(taking)setTaking(null);
    else if(stage==='details')setStage('views');
    else if(stage==='views')setStage('preview');
    else onBack();
  };
  React.useEffect(()=>{const sub=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true;});return()=>sub.remove();});
  const changed=()=>{request.current='';setError('');};
  const checkMainPhoto=async(photo:Photo)=>{
    if(lock.current)return;
    lock.current=true;
    setBusy(true);
    setPreview(null);
    setError('');
    try{setPreview(await previewScanMaterial(photo.uri,photo.frame));}
    catch(e){setError(e instanceof Error?e.message:'Could not check the material. Try again.');}
    finally{lock.current=false;setBusy(false);}
  };
  const mode=Number(quantity)>1?'batch':'single';
  const category=preview?.status==='supported'?preview.label:'';
  const batchInspection=BATCH_INSPECTION[category];
  const paperPhoto=category==='paper' || (preview?.status==='photo_review' && preview.label==='paper');
  const capturePlan=preview?.capture_plan;
  const insideHint=category==='cardboard'
    ?'For an open box, show the bottom and inside corners. Skip this photo for a flat sheet or a closed box.'
    :category==='coconut_shells'
      ?'If the shell is already open, show the inner surface and rim. Skip this photo if the inside is covered or unsafe to reach.'
      :INSIDE_HINT;
  const requiredViews=(capturePlan?.views ?? LEGACY_VIEWS).map(view=>({
    view,...(view==='bottom' && category==='dry_untreated_wood_scraps'
      ?{name:'Cut end',hint:'Show the end of the piece so splits and the thickness are visible.'}
      :view==='back' && category==='paper'?{name:'Back',hint:`Turn the same sheet over. ${PAPER_GUIDANCE}`}
      :view==='back' && category==='fabric_scraps'?{name:'Back',hint:'Spread the fabric and show the opposite side, its edges, and any damage.'}
      :view==='side' && category==='coconut_shells'?{name:'Rim and side',hint:'Show the rim and outer side. Keep any cracks or chipped edges visible.'}
      :view==='side' && category==='cardboard'?{name:'Edge',hint:'Show the corners, folds, edges and visible damage.'}
      :VIEW_GUIDES[view]),
  }));
  const viewKeys:ItemView[]=[...requiredViews.map(({view})=>view),...(capturePlan?.inside?['inside' as const]:[])];
  const capturedCount=requiredViews.filter(({view})=>sidePhotos[view]).length+1;
  const nextView=requiredViews.find(({view})=>!sidePhotos[view]);
  const sizeGuide=SIZE_GUIDANCE[category];
  const quantityReady=/^\d+$/.test(quantity.trim()) && Number(quantity)>=1 && Number(quantity)<=100000;
  const amounts=sizeGuide?.fields.map((_,index)=>(sizeAmounts[index] || '').trim().replace(',','.')) || [];
  const factor=sizeGuide?.units[sizeUnit];
  const validAmount=(amount:string)=>/^\d+(?:\.\d+)?$/.test(amount) && Number(amount)>0 &&
    Number(amount)*(factor || 1)<100000;
  const amountsReady=amounts.length>0 && amounts.every(validAmount);
  const sizePreset=sizeGuide?.presets?.includes(sizeUnit);
  const sizeReady=Boolean(sizePreset || (factor && amountsReady));
  const needsUsableQuantity=mode==='batch' && inspectionReport==='concern_photo';
  const hazardReported=reportedConcern==='contamination' || moisture==='Oil' || moisture==='Chemical';
  const photoRequired=!hazardReported;
  const usableLimit=Number(quantity)-(reportedConcern==='stain'?1:0);
  const usableQuantityReady=!needsUsableQuantity || hazardReported || (/^\d+$/.test(usableQuantity.trim()) && Number(usableQuantity)<=usableLimit);
  const concernReady=inspectionReport==='concern_photo' && (!photoRequired || concernPhotos.length>0) && (reportedConcern!=='wet' || !!moisture);
  const detailsReady=quantityReady && sizeReady && usableQuantityReady &&
    (inspectionReport==='none_seen' || concernReady);
  const analyze=async()=>{
    if(lock.current || !mainPhoto || preview?.status!=='supported' || nextView || !detailsReady)return;
    Keyboard.dismiss();
    lock.current=true;setBusy(true);setError('');
    if(!request.current)request.current=`session_${Date.now()}_${Math.random().toString(36).slice(2,10)}`;
    const details:ScanDetails={
      mode,quantity:Number(quantity),approximate_size:sizePreset?sizeUnit:`${amounts.join(' x ')} ${sizeUnit}`,inspection_report:inspectionReport,
      condition_policy:'visible-inspection-v2',capture_mode:capturePlan?'material-guided-v1':'all-sides-v1',
      ...(reportedConcern?{reported_concern:reportedConcern}:{}),
      ...(moisture?{moisture_cause:moisture}:{}),
      ...(needsUsableQuantity?{usable_quantity:hazardReported?0:Number(usableQuantity)}:{}),
    };
    const previewToken=preview.token;
    try{
      const {scene}=await createScene(mainPhoto.uri,request.current,mainPhoto.frame,true,{
        primaryView:'front',views:viewKeys.flatMap(view=>{
          const photo=sidePhotos[view];
          return photo?[{view,...photo}]:[];
        }),details,
        ...(previewToken?{previewToken}:{}),
        ...(preview.status==='supported' && preview.resinCode?{resinCode:preview.resinCode}:{}),
        ...(concernPhotos.length?{concernPhotos}:{}),
      });
      if(scene.status==='failed'){
        request.current='';
        throw new Error(scene.error || 'Analysis failed. Your photos are kept; try again.');
      }
      if(scene.status==='processing')throw new Error('Still processing. Wait and retry.');
      onComplete(scene);
    }
    catch(e){setError(e instanceof Error?e.message:'Unable to analyze. Your photos are kept.');}
    finally{lock.current=false;setBusy(false);}
  };
  const validatePhoto=async(photo:Photo,view:ItemView)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setViewError('');
    try{
      const result=await checkScanView(photo.uri,photo.frame,category,view);
      if(result.status!=='view_ready'){
        setViewRejected(result.status==='photo_review');
        setViewError(result.reason || 'The photo check is unavailable. Try again.');
        return;
      }
      if(result.box)setPending(value=>value && {...value,photo:{...value.photo,box:result.box}});
    }catch(e){setViewError(e instanceof Error?e.message:'Could not check this photo. Try again.');}
    finally{lock.current=false;setBusy(false);}
  };
  const usePhoto=()=>{
    if(!pending || lock.current || viewRejected || viewError)return;
    const {photo,view,index}=pending;
    if(view==='concern'){
      setConcernPhotos(previous=>index===undefined?[...previous,photo]:previous.map((value,i)=>i===index?photo:value));
      setInspectionReport('concern_photo');
    }else setSidePhotos(previous=>({...previous,[view]:photo}));
    setPending(undefined);changed();
  };
  if(pending)return <PhotoViewer source={photoSource(pending.photo)} crop={(w,h)=>cropPhoto(pending.photo,w,h)} label={pending.view==='concern'?'Review close-up':'Review '+(pending.view==='inside'?'inside':VIEW_GUIDES[pending.view].name.toLowerCase())+' photo'}
    onClose={()=>{if(!lock.current)setPending(undefined);}} onRetake={busy?undefined:()=>{setTaking(pending.view);setPending(undefined);}}
    onUse={!busy && !viewRejected && !viewError?usePhoto:undefined}>
    {busy?<Processing message="Uploading and checking your photo. Please wait."/>:null}
    {viewError?<Text accessibilityRole="alert" style={u.error}>{viewError}</Text>:null}
    {!busy && viewError && !viewRejected && pending.view!=='concern'?<Action title="Try again" onPress={()=>{if(pending.view!=='concern')void validatePhoto(pending.photo,pending.view);}}/>:null}
  </PhotoViewer>;
  if(taking)return renderCamera((uri,frame)=>{
    if(lock.current)return;
    const photo={uri,frame:frame || GALLERY_FRAME};
    changed();setTaking(null);
    if(taking!=='front'){
      setViewError('');setViewRejected(false);setPending({photo,view:taking,index:replaceConcern});
      if(taking!=='concern' && capturePlan)void validatePhoto(photo,taking);
      return;
    }
    setSidePhotos({});setConcernPhotos([]);setInspectionReport(undefined);setReportedConcern(undefined);setMoisture(undefined);setUsableQuantity('');
    setSizeAmounts([]);setSizeUnit('');
    setMainPhoto(photo);setStage('preview');
    void checkMainPhoto(photo);
  },back,taking==='concern'?'Show the concern clearly and keep part of the same item in view.':
    taking==='front'?(paperPhoto?PAPER_GUIDANCE:'Center the whole item inside the camera guide.'):
      taking==='inside'?insideHint:requiredViews.find(({view})=>view===taking)?.hint || '');
  if(mainPhoto && stage==='preview'){
    const materialScore=preview?.status==='supported' && !preview.resinCode
      ?preview.crop_scores?.find(match=>match.label===preview.label)?.score:undefined;
    const title=preview?.status==='supported'?(SCAN_MATERIAL_NAMES[preview.label] || 'Supported material'):
      preview?.status==='photo_review'?'Photo Needs Review':preview?.status==='unavailable'?'Material Check Unavailable':'Checking material';
    const handling=preview && handlingMessage(preview);
    const reportCode=(code:'1'|'2')=>{
      if(preview?.status!=='photo_review' || !preview.resin_review_token)return;
      setPreview({...preview,status:'supported',label:code==='1'?'pete_bottles':'hdpe_containers',
        reason:`Recycling code #${code} recorded. Photograph the remaining sides to continue.`,
        token:preview.resin_review_token,resinCode:code});
    };
    return <ScrollView key="material-preview" contentContainerStyle={u.page}>
      <ScreenHeader backLabel="Back" backAccessibilityLabel="Back from photo result" onBack={back} disabled={busy}/>
      <Text style={u.title}>1. Photograph the item</Text>
      <View style={u.card}>
        <MainPhotoPreview photo={mainPhoto} preview={preview} onRetake={busy?undefined:()=>setTaking('front')}/>
        {busy?<Processing message="Checking your item. Please wait."/>:!handling?<><Text accessibilityRole="header" style={u.heading}>{error?'Material Check Unavailable':title}</Text>
        {materialScore!==undefined?<Text style={u.body}>{`${(materialScore*100).toFixed(1)}% model confidence`}</Text>:null}
        {error?<Text accessibilityRole="alert" style={u.error}>{error}</Text>:preview?.status!=='supported' || preview.resinCode?<Text style={u.body}>{preview?.reason}</Text>:null}</>:null}
      </View>
      {handling?<View accessibilityRole="alert" style={[u.card,preview?.compost_candidate?{backgroundColor:'#edf5e8',borderColor:'#b9d3aa'}:{backgroundColor:'#fff1e8',borderColor:'#edc5a8'}]}>
        <handling.Icon size={24} color={preview?.compost_candidate?'#176b45':'#a33e21'}/>
        <Text accessibilityRole="header" style={[u.heading,{color:preview?.compost_candidate?'#176b45':'#a33e21'}]}>{handling.title}</Text>
        {handling.label?<Text style={u.body}>{handling.label}</Text>:null}
        <Text style={u.body}>{handling.reason}</Text>
        <Text style={u.body}>{handling.next}</Text>
        {handling.retry?<Text style={u.body}>{handling.retry}</Text>:null}
      </View>:null}
      {preview?.status==='photo_review' && preview.resin_review_token?<View style={u.card}>
        <Text style={u.heading}>Find the plastic code</Text>
        <Text style={u.body}>Look for a small recycling triangle on the bottom. Check the number inside the triangle. If it’s hard to see, tilt the bottom toward a light.</Text>
        <View style={u.buttonRow}>
          <PlasticCodeExample code="1" label="Water and soft drink bottles"/>
          <PlasticCodeExample code="2" label="Thick plastic jugs and bottles"/>
        </View>
        <Text style={u.body}>Tap the number you see. If you’re scanning several items, check the number on each one.</Text>
        <Action title="My item has code #1" onPress={()=>reportCode('1')}/>
        <Action title="My item has code #2" onPress={()=>reportCode('2')}/>
        <Text style={u.small}>If you can’t read the number, retake the photo.</Text>
      </View>:null}
      {preview?.status==='supported'?<Action title="Photograph the other sides" icon={Camera} variant="primary" onPress={()=>setStage('views')}/>:null}
      {!busy && (!preview || preview.status==='unavailable')?<Action title="Try again" variant="primary" onPress={()=>{void checkMainPhoto(mainPhoto);}}/>:null}
      {!busy?<Action title="Retake photo" icon={RotateCcw} onPress={()=>setTaking('front')}/>:null}
      {!busy && preview?.status==='photo_review'?<Action title="Choose material without a photo" variant="ghost" onPress={onManual}/>:null}
    </ScrollView>;
  }
  if(!mainPhoto)return <Modal visible transparent animationType="fade" onRequestClose={onBack}>
    <View style={{flex:1,justifyContent:'center',backgroundColor:'#091912aa',padding:20}}>
      <ScrollView style={{maxHeight:'85%',backgroundColor:'#f7f9f5',borderRadius:20}} contentContainerStyle={{padding:22}}>
        <Text accessibilityRole="header" style={[u.heading,{textAlign:'center'}]}>Take your main photo</Text>
        <Text style={u.body}>Start with the front or largest side. Keep the whole item inside the camera frame.</Text>
        <Text style={u.body}>Use good lighting and a plain background. If you’re scanning a group, keep the same pieces in every photo.</Text>
        <Text style={u.body}>If you spot a leak, exposed sharp edge, or other danger, leave the item in place. Do not turn it over for a photo.</Text>
        <View style={u.row}>{Object.keys(MATERIAL_EXAMPLE_PHOTOS).map(label=><View key={label} style={{width:'30%',marginBottom:8}}>
          <Image source={MATERIAL_EXAMPLE_PHOTOS[label]} resizeMode="contain" style={{width:'100%',height:58}}/>
          <Text style={u.small}>{SCAN_MATERIAL_NAMES[label]}</Text>
        </View>)}</View>
        <Action title="Open camera" icon={Camera} variant="primary" onPress={()=>setTaking('front')}/>
        <Action title="Cancel scan" variant="ghost" onPress={onBack}/>
      </ScrollView>
    </View>
  </Modal>;
  if(stage==='views')return <ScrollView key="item-views" contentContainerStyle={u.page}>
    <ScreenHeader backLabel="Front photo" backAccessibilityLabel="Back to front photo" onBack={back}/>
    <Text accessibilityRole="header" style={u.title}>1. Photograph the item</Text>
    <Text accessibilityLiveRegion="polite" style={u.body}>{capturedCount} of {requiredViews.length+1} required photos taken</Text>
    <Text style={u.body}>Keep the same item or group in each photo.</Text>
    {category==='paper'?<Text style={u.body}>{PAPER_GUIDANCE}</Text>:null}
    {nextView?<View style={u.card}><Text accessibilityRole="header" style={u.heading}>Next photo · {nextView.name}</Text><Text style={u.body}>{nextView.hint}</Text>
      <Action title={`Take ${nextView.name.toLowerCase()} photo`} icon={Camera} variant="primary" onPress={()=>setTaking(nextView.view)}/>
    </View>:null}
    {!nextView && capturePlan?.inside?<View style={u.card}>
      <Text style={u.heading}>Inside the item (optional)</Text>
      <Text style={u.body}>{insideHint}</Text>
      {sidePhotos.inside?<Text accessibilityLiveRegion="polite" style={u.body}>Inside photo added</Text>:null}
      {sidePhotos.inside?<ReviewablePhoto source={photoSource(sidePhotos.inside)} crop={(w,h)=>cropPhoto(sidePhotos.inside!,w,h)} label="Inside photo" onRetake={()=>setTaking('inside')}/>:null}
      <Action title={sidePhotos.inside?'Retake inside photo':'Take inside photo'} icon={sidePhotos.inside?RotateCcw:Camera} onPress={()=>setTaking('inside')}/>
      {sidePhotos.inside?<Action title="Remove inside photo" variant="ghost" onPress={()=>{
        setSidePhotos(previous=>({...previous,inside:undefined}));changed();
      }}/>:null}
    </View>:null}
    {!nextView?<Text accessibilityLiveRegion="polite" style={u.body}>All required photos are ready.</Text>:null}
    <Action title="Continue to item details" icon={ClipboardList} variant="primary" disabled={!!nextView} onPress={()=>setStage('details')}/>
    {([{view:'front' as const,name:'Front',photo:mainPhoto},...requiredViews.map(item=>({...item,photo:sidePhotos[item.view]}))]).filter(item=>item.photo).map(({view,name,photo})=><View key={view} style={u.card}>
      {photo?<Check size={24} color="#176b45"/>:<Camera size={24} color="#176b45"/>}
      <Text style={u.heading}>{name}</Text>
      {photo?<><ReviewablePhoto label={`${name} photo`} source={photoSource(photo)} crop={(w,h)=>cropPhoto(view==='front'?{...photo,box:preview?.box}:photo,w,h)} style={{height:100,width:'100%'}} onRetake={()=>setTaking(view)}/>
        <Action title={`Retake ${name.toLowerCase()} photo`} icon={RotateCcw} onPress={()=>setTaking(view)}/></>:null}
    </View>)}
  </ScrollView>;
  return <ScrollView key="item-details" contentContainerStyle={u.page} keyboardShouldPersistTaps="handled">
    <ScreenHeader backLabel="Item photos" backAccessibilityLabel="Back to item photos" onBack={back} disabled={busy}/>
    <Text accessibilityRole="header" style={u.title}>2. Tell us about the item</Text>
    {category?<View style={u.card}>
      <Image source={SCAN_MATERIAL_ICONS[category]} resizeMode="contain" style={{width:48,height:48}}/>
      <Text style={u.heading}>{SCAN_MATERIAL_NAMES[category]}</Text>
    </View>:null}
    <View style={u.card}><Text style={u.heading}>Count your items</Text>
      <Text style={u.body}>Count the items in this scan. For one item, enter 1.</Text>
      <Field label="How many pieces?" placeholder="e.g. 1" numeric value={quantity} editable={!busy} onChange={v=>{setQuantity(v);setUsableQuantity('');if(inspectionReport==='none_seen')setInspectionReport(undefined);changed();}}/>
      {quantity && !quantityReady?<Text style={u.error}>Enter a whole number from 1 to 100,000.</Text>:null}</View>
    {sizeGuide?<View style={u.card}>
      <View style={{flexDirection:'row',alignItems:'center',gap:10}}>
        <View importantForAccessibility="no-hide-descendants"><Ruler size={22} color="#176b45"/></View>
        <Text accessibilityRole="header" style={[u.heading,{flex:1}]}>Size of one item</Text>
      </View>
      <SizeFields guide={sizeGuide} amounts={sizeAmounts} unit={sizeUnit} editable={!busy}
        onAmount={(index,value)=>{setSizeAmounts(previous=>sizeGuide.fields.map((_,i)=>i===index?value:previous[i] || ''));changed();}}
        onUnit={value=>{setSizeUnit(value);changed();}}/>
      <Text style={u.small}>{!sizePreset && sizeGuide.fields.length>1?'Use the same unit for all measurements. ':''}Scan different sizes separately.</Text>
      {sizeUnit==='g' || sizeUnit==='kg'?<Text style={u.small}>Weight can be recorded here. Projects with capacity requirements still need a volume measurement.</Text>:null}
      {!sizePreset && amounts.some(amount=>amount && !validAmount(amount))?<Text style={u.error}>Enter a valid measurement greater than zero.</Text>:null}
    </View>:null}
    <View style={u.card}>
      <Text accessibilityRole="header" style={u.heading}>Check for damage or dirt</Text>
      <Text style={u.body}>{INSPECTION[category] || 'Check each piece, including its edges.'}</Text>
      <Text style={u.body}>Look for cracks, stains, damp spots, or anything unusual. If you suspect mold or chemicals, set the item aside. Take a photo only if it’s safe.</Text>
      <Chip title="I found no problems" icon={Check} selected={inspectionReport==='none_seen'} disabled={busy || concernPhotos.length>0}
        style={{marginBottom:10,minHeight:52}} onPress={()=>{setInspectionReport('none_seen');setReportedConcern(undefined);setMoisture(undefined);setUsableQuantity('');changed();}}/>
      <Text style={u.fieldLabel}>What did you find?</Text>
      <View style={u.row}>{Object.entries(CONCERNS).map(([value,label])=><Chip key={value} title={label}
        selected={reportedConcern===value} disabled={busy} onPress={()=>{
          setReportedConcern(value as ReportedConcern);setInspectionReport('concern_photo');setMoisture(undefined);setUsableQuantity('');changed();
        }}/>)}</View>
      {reportedConcern==='wet'?<View><Text style={u.fieldLabel}>What made it wet?</Text>
        <View style={u.row}>{MOISTURE_OPTIONS.map(value=><Chip title={value==='Unknown'?'Not sure':value} key={value}
          selected={moisture===value} disabled={busy} onPress={()=>{setMoisture(value);setUsableQuantity('');changed();}}/>)}</View>
      </View>:null}
      {hazardReported?<Text style={u.body}>Keep these items separate. Take a photo only if you can do so safely.</Text>:null}
      <Chip title={concernPhotos.length?'Add another close-up':'Take a close-up of a problem'} icon={Camera}
        selected={inspectionReport==='concern_photo'} disabled={busy} style={{minHeight:52}}
        onPress={()=>{setReplaceConcern(undefined);setTaking('concern');}}/>
    </View>
    {concernPhotos.length>0?<View style={u.card}>
      <Text style={u.fieldLabel}>Inspection close-ups</Text>
      <Text style={u.small}>These photos show the areas you want checked.</Text>
      {concernPhotos.map((photo,index)=><View key={`${photo.uri}-${index}`}>
        <ReviewablePhoto label={`Inspection close-up ${index+1}`} source={photoSource(photo)} crop={(w,h)=>cropPhoto(photo,w,h)}
          onRetake={busy?undefined:()=>{setReplaceConcern(index);setTaking('concern');}}/>
        <Action title={`Retake close-up ${index+1}`} icon={RotateCcw} disabled={busy} onPress={()=>{setReplaceConcern(index);setTaking('concern');}}/>
        <Action title={`Remove close-up ${index+1}`} variant="ghost" disabled={busy} onPress={()=>{
          setConcernPhotos(previous=>previous.filter((_,position)=>position!==index));
          if(concernPhotos.length===1 && !reportedConcern){setInspectionReport(undefined);setUsableQuantity('');}
          changed();
        }}/>
      </View>)}
    </View>:null}
    {needsUsableQuantity && !hazardReported?<Field label={batchInspection?.question || 'Usable pieces after inspection'} placeholder="e.g. 2" numeric value={usableQuantity} editable={!busy}
      onChange={v=>{setUsableQuantity(v);changed();}}/>:null}
    {needsUsableQuantity && !hazardReported?<Text style={u.body}>Set aside {batchInspection?.exclude || 'pieces with problems'}. Count only pieces in good condition that match the size you entered. Enter 0 if none are left.</Text>:null}
    {needsUsableQuantity && !hazardReported && usableQuantity.trim() && !usableQuantityReady?
      <Text accessibilityRole="alert" style={u.error}>Enter a whole number from 0 to {Math.max(0,usableLimit)}.</Text>:null}
    {error?<Text accessibilityRole="alert" style={u.error}>{error}</Text>:null}
    {busy?<Processing message="Checking your photos and answers. Please wait."/>:null}
    {!detailsReady?<Text accessibilityLiveRegion="polite" style={u.body}>{!quantityReady?'Enter the number of pieces.':!sizeReady?(amountsReady && !sizeUnit?'Choose a measurement unit.':'Enter the size of one item.'):!inspectionReport?'Tell us if you found any problems.':reportedConcern==='wet' && !moisture?'Tell us what made the item wet.':!usableQuantityReady?'Enter the number of usable pieces.':'Add a close-up of the problem.'}</Text>:null}
    <Action title={error?'Try again':'Check my item'} icon={error?RotateCcw:Check} variant="primary" disabled={busy || !detailsReady} onPress={analyze}/>
    <Action title="Choose material without a photo" variant="ghost" disabled={busy} onPress={onManual}/>
  </ScrollView>;
}
