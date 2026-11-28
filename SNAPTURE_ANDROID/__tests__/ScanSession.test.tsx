import React from 'react';
import Renderer from 'react-test-renderer';
import {Image,Pressable,ScrollView,Text} from 'react-native';
import ScanSession from '../src/ScanSession';
import {ResidentDraftAccount} from '../src/residentDraft';
import {MATERIAL_EXAMPLE_PHOTOS} from '../src/MaterialConditionGuide';
import {checkScanView,createScene,previewScanMaterial} from '../src/api';
jest.mock('../src/api',()=>({...jest.requireActual('../src/api'),checkScanView:jest.fn(),createScene:jest.fn(),previewScanMaterial:jest.fn()}));
beforeEach(()=>{
  jest.clearAllMocks();
  (checkScanView as jest.Mock).mockResolvedValue({status:'view_ready'});
  (previewScanMaterial as jest.Mock).mockResolvedValue({status:'supported',label:'cardboard',reason:'Matches a supported material.',token:'signed-test-preview',box:[.2,.25,.8,.75],image_width:100,image_height:200,capture_plan:{views:['back','side'],inside:true}});
});

test('the main photo card shows a loading indicator until the material check finishes',async()=>{
  let finish!:(result:{status:string;reason:string})=>void;
  (previewScanMaterial as jest.Mock).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()}
    renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture('file:///main.jpg')}/>}/>);});
  const press=async(label:string)=>Renderer.act(async()=>{
    tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!.props.onPress();
  });
  await press('Open camera');
  await press('Test shutter');
  const loader=()=>tree.root.findAllByProps({accessibilityLiveRegion:'polite',children:'Checking your item…'});
  expect(loader().length).toBeGreaterThan(0);
  await Renderer.act(async()=>finish({status:'photo_review',reason:'Retake with one item in frame.'}));
  expect(loader()).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('Retake with one item in frame.');
  await Renderer.act(()=>tree.unmount());
});

test('a timed-out material check offers manual selection and retries the same photo',async()=>{
  (previewScanMaterial as jest.Mock).mockRejectedValueOnce(new Error('The server took too long to respond.'));
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()}
    renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture('file:///retry.jpg')}/>}/>);});
  const action=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!;
  const press=async(label:string)=>Renderer.act(async()=>action(label).props.onPress());
  await press('Open camera');
  await press('Test shutter');
  expect(action('Choose material without a photo')).toBeDefined();
  await press('Try again');
  expect((previewScanMaterial as jest.Mock).mock.calls.map(([uri])=>uri)).toEqual(['file:///retry.jpg','file:///retry.jpg']);
  expect(action('Photograph the other sides')).toBeDefined();
  await Renderer.act(()=>tree.unmount());
});

test('the guided scan submits each side and the completed inspection form',async()=>{
  let tree!:Renderer.ReactTestRenderer;let count=0;const complete=jest.fn();
  const open=()=>Renderer.act(async()=>{tree=Renderer.create(<ResidentDraftAccount.Provider value={90211}><ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={complete} renderCamera={(capture,back,hint)=><><Text>{hint}</Text><Pressable accessibilityLabel="Test shutter" onPress={()=>capture(`file:///photo-${++count}.jpg`)}><Text>Capture</Text></Pressable><Pressable accessibilityLabel="Camera back" onPress={back}/></>}/></ResidentDraftAccount.Provider>);});
  await open();
  const press=async(label:string)=>Renderer.act(async()=>{const n=tree.root.findAllByProps({accessibilityLabel:label}).find(x=>x.props.onPress)!;expect(n).toBeDefined();await n.props.onPress();});
  expect(tree.root.findAllByProps({accessibilityLabel:'Approximate size'})).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('Take your main photo');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Photograph your item');
  expect(tree.root.findAllByProps({accessibilityLabel:'Test shutter'})).toHaveLength(0);
  const instructions=tree.root.findAllByType(ScrollView).find(node=>
    node.findAllByProps({testID:'material example-viewport'}).length>0);
  expect(instructions).toBeDefined();
  expect(instructions?.findAllByProps({accessibilityLabel:'Open camera'})).toHaveLength(0);
  expect(instructions?.findAllByProps({accessibilityLabel:'Cancel scan'})).toHaveLength(0);
  const exampleImages=()=>tree.root.findAllByType(Image).filter(node=>Object.values(MATERIAL_EXAMPLE_PHOTOS).includes(node.props.source));
  expect(exampleImages()).toHaveLength(2);
  await press('Go to material example page 7');
  expect(tree.root.findAllByProps({accessibilityLabel:'Go to material example page 7'}).find(node=>node.props.onPress)?.props.accessibilityState.selected).toBe(true);
  expect(exampleImages().map(node=>node.props.source)).toContain(MATERIAL_EXAMPLE_PHOTOS.dry_untreated_wood_scraps);
  await press('Open camera');
  await press('Test shutter');
  await Renderer.act(()=>tree.root.findAll(n=>typeof n.props.onLayout==='function')[0].props.onLayout({nativeEvent:{layout:{width:300,height:220}}}));
  expect(tree.root.findAllByProps({accessibilityLabel:'Detected object outline'})[0].props.style.left).toBe(117);
  expect(tree.root.findAllByProps({accessibilityLabel:'Approximate size'})).toHaveLength(0);
  expect(previewScanMaterial).toHaveBeenCalledWith('file:///photo-1.jpg',expect.any(Object));
  expect(createScene).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({accessibilityLabel:'Choose a different material'}).some(node=>node.props.onPress)).toBe(true);
  await press('Photograph the other sides');
  expect(tree.root.findAllByProps({accessibilityLabel:'Continue to item details'}).find(n=>n.props.onPress)?.props.disabled).toBe(true);
  for(const view of ['back','edge']){await press(`Take ${view} photo`);await press('Test shutter');await press('Use this photo');}
  expect(checkScanView).toHaveBeenCalledWith('file:///photo-2.jpg',expect.any(Object),'cardboard','back');
  expect(JSON.stringify(tree.toJSON())).toContain('Inside the item (optional)');
  await press('Continue to item details');
  expect(tree.root.findAllByProps({accessibilityLabel:'Check my item'}).find(n=>n.props.onPress)?.props.disabled).toBe(true);
  for(const [label,value] of [['Length','20'],['Width','10']]){
    await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:label}).find(n=>n.props.onChangeText)!.props.onChangeText(value));
  }
  await press('Measurement unit');
  await press('cm');
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'How many pieces?'}).find(n=>n.props.onChangeText)!.props.onChangeText('1'));
  await press('I found no problems');
  await press('No chemical contact known');
  expect(createScene).not.toHaveBeenCalled();
  (createScene as jest.Mock).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({scene:{id:7}});
  await press('Check my item');
  expect(complete).not.toHaveBeenCalled();
  await Renderer.act(async()=>tree.unmount());
  await open();
  expect(tree.root.findAllByProps({accessibilityLabel:'Length'}).find(n=>n.props.onChangeText)?.props.value).toBe('20');
  await press('Check my item');
  expect(createScene).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(tree.toJSON())).not.toContain('Review your scan');
  const [failed,call]=(createScene as jest.Mock).mock.calls;
  expect(call[1]).toBe(failed[1]);expect(call[0]).toBe('file:///photo-1.jpg');expect(call[3]).toBe(true);expect(call[4].details).toEqual({mode:'single',quantity:1,approximate_size:'20 x 10 cm',inspection_report:'none_seen',previous_contents:'No chemical contact known',condition_policy:'visible-inspection-v2',capture_mode:'material-guided-v1'});expect(call[4].primaryView).toBe('front');
  expect(call[4].views.map(({view,uri}:{view:string;uri:string})=>[view,uri])).toEqual(
    ['back','side'].map((view,index)=>[view,`file:///photo-${index+2}.jpg`]));
  expect(call[4].previewToken).toBe('signed-test-preview');
  expect(complete).toHaveBeenCalledWith({id:7});await Renderer.act(async()=>tree.unmount());
});

test('PETE submits all retained close-ups and the inspected batch count',async()=>{
  let tree!:Renderer.ReactTestRenderer;
  const complete=jest.fn();
  let captures=0;
  const petPlan={views:['back','top','bottom'],inside:true};
  (previewScanMaterial as jest.Mock).mockResolvedValueOnce({status:'photo_review',reason:'Check the base.',resin_review_token:'signed-resin',crop_scores:[{label:'pete_bottles',score:.52}],capture_plan:petPlan,resin_capture_plans:{
    '1':petPlan,'2':{views:['back','side','top','bottom'],inside:true},
  }});
  await Renderer.act(()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={complete} renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture(`file:///capture-${++captures}.jpg`)}><Text>Capture</Text></Pressable>}/>);});
  const button=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(n=>n.props.onPress)!;
  const press=async(label:string)=>Renderer.act(async()=>{await button(label).props.onPress();});
  await press('Open camera'); await press('Test shutter');
  expect(button('Retake photo')).toBeDefined();
  expect(tree.root.findAllByProps({accessibilityLabel:'Example plastic code 1 for Water and soft drink bottles'}).length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Example plastic code 2 for Thick plastic jugs and bottles'}).length).toBeGreaterThan(0);
  await press('My item has code #1');
  await press('Photograph the other sides');
  for(const view of petPlan.views){
    await press(`Take ${view} photo`);await press('Test shutter');await press('Use this photo');
  }
  await press('Take inside photo');await press('Test shutter');await press('Use this photo');
  await press('Continue to item details');
  expect(button('Human-assisted activity')).toBeUndefined();
  expect(button('Single item')).toBeUndefined();
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'How many pieces?'}).find(n=>n.props.onChangeText)!.props.onChangeText('2'));
  expect(button('500 mL')).toBeUndefined();
  const capacity=tree.root.findAllByProps({accessibilityLabel:'Bottle capacity'}).find(n=>n.props.onChangeText)!;
  await Renderer.act(()=>capacity.props.onChangeText('500'));
  await press('Measurement unit');await press('mL');
  expect(button('Check my item').props.disabled).toBe(true);
  const closeUp=(number:number)=>tree.root.findAllByProps({accessibilityLabel:`Inspection close-up ${number}`}).find(node=>node.props.source);
  expect(closeUp(1)).toBeUndefined();
  await press('Small tear, bend, or chip');
  for(let i=0;i<3;i++){await press(i?'Add another close-up':'Take a close-up of a problem');await press('Test shutter');await press('Use this photo');}
  expect(closeUp(1)?.props.source).toEqual({uri:'file:///capture-6.jpg'});
  expect(closeUp(2)?.props.source).toEqual({uri:'file:///capture-7.jpg'});
  await press('Remove close-up 2');
  expect(closeUp(2)?.props.source).toEqual({uri:'file:///capture-8.jpg'});
  await press('Water or beverage');
  const count=tree.root.findAllByProps({accessibilityLabel:'How many PET bottles are clean, empty, and intact?'}).find(n=>n.props.onChangeText)!;
  await Renderer.act(()=>count.props.onChangeText('3'));
  expect(button('Check my item').props.disabled).toBe(true);
  await Renderer.act(()=>count.props.onChangeText('1'));
  expect(button('Check my item').props.disabled).toBe(false);
  (createScene as jest.Mock).mockResolvedValue({scene:{id:8}});
  await press('Check my item');
  expect(createScene).toHaveBeenCalledWith('file:///capture-1.jpg',expect.any(String),expect.any(Object),true,expect.objectContaining({
    details:{mode:'batch',quantity:2,approximate_size:'500 mL',inspection_report:'concern_photo',previous_contents:'Water or beverage',usable_quantity:1,condition_policy:'visible-inspection-v2',reported_concern:'minor_damage',capture_mode:'material-guided-v1'},
    views:[...petPlan.views,'inside'].map((view,index)=>({view,uri:`file:///capture-${index+2}.jpg`,frame:expect.any(Object)})),
    previewToken:'signed-resin',resinCode:'1',concernPhotos:[
      {uri:'file:///capture-6.jpg',frame:expect.any(Object)},{uri:'file:///capture-8.jpg',frame:expect.any(Object)}],
  }));
  expect(complete).toHaveBeenCalledWith({id:8});
  await Renderer.act(()=>tree.unmount());
});

test('HDPE requires one side profile and lets the user skip the inside photo',async()=>{
  (previewScanMaterial as jest.Mock).mockResolvedValueOnce({status:'supported',label:'hdpe_containers',reason:'HDPE',token:'hdpe-preview',
    capture_plan:{views:['back','side','top','bottom'],inside:true}});
  let tree!:Renderer.ReactTestRenderer;
  let captures=0;
  await Renderer.act(()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()}
    renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture(`file:///hdpe-${++captures}.jpg`)} />}/>);});
  const button=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress);
  const press=(label:string)=>Renderer.act(async()=>{await button(label)!.props.onPress();});
  await press('Open camera');await press('Test shutter');await press('Photograph the other sides');
  await press('Take back photo');await press('Test shutter');await press('Use this photo');
  expect(JSON.stringify(tree.toJSON())).toContain('where it joins the container');
  expect(button('Continue to item details')?.props.disabled).toBe(true);
  for(const view of ['side profile','top','bottom']){
    await press(`Take ${view} photo`);await press('Test shutter');await press('Use this photo');
  }
  expect(checkScanView).toHaveBeenCalledWith('file:///hdpe-3.jpg',expect.any(Object),'hdpe_containers','side');
  expect(button('Take inside photo')).toBeDefined();
  expect(button('Continue to item details')?.props.disabled).toBe(false);
  await Renderer.act(()=>tree.unmount());
});

test('paper only asks for the front and back before item details',async()=>{
  (previewScanMaterial as jest.Mock).mockResolvedValue({status:'supported',label:'paper',reason:'Paper',token:'paper-preview',capture_plan:{views:['back'],inside:false}});
  (checkScanView as jest.Mock).mockResolvedValueOnce({status:'unavailable',reason:'Try the same photo again.'});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()}
    renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture('file:///paper.jpg')} />}/>);});
  const button=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress);
  const quantity=()=>tree.root.findAllByProps({accessibilityLabel:'How many pieces?'}).find(node=>node.props.onChangeText)!;
  const press=(label:string)=>Renderer.act(async()=>{await button(label)!.props.onPress();});
  await press('Open camera');
  await press('Test shutter');
  await press('Photograph the other sides');
  expect(button('Continue to item details')?.props.disabled).toBe(true);
  await press('Take back photo');
  await press('Test shutter');
  expect(button('Use this photo')?.props.disabled).toBe(true);
  await press('Try again');
  await press('Use this photo');
  expect(button('Continue to item details')?.props.disabled).toBe(false);
  expect(button('Take inside photo')).toBeUndefined();
  expect(button('Take top photo')).toBeUndefined();
  expect(checkScanView).toHaveBeenCalledTimes(2);
  expect(checkScanView).toHaveBeenLastCalledWith('file:///paper.jpg',expect.any(Object),'paper','back');
  await press('Continue to item details');
  await Renderer.act(()=>quantity().props.onChangeText('3'));
  await press('A4');await press('I found no problems');await press('No chemical contact known');
  expect(button('Check my item')?.props.disabled).toBe(false);
  await press('Item photos');await press('Retake front photo');await press('Test shutter');
  await press('Photograph the other sides');
  expect(button('Continue to item details')?.props.disabled).toBe(true);
  await press('Take back photo');await press('Test shutter');await press('Use this photo');
  await press('Continue to item details');
  expect(quantity().props.value).toBe('3');
  expect(button('A4')?.props.accessibilityState.selected).toBe(false);
  expect(button('I found no problems')?.props.accessibilityState.selected).toBe(false);
  expect(button('Check my item')?.props.disabled).toBe(true);
  await press('Letter');await press('I found no problems');await press('Chemical or cleaning product');
  (createScene as jest.Mock).mockResolvedValue({scene:{id:9}});
  await press('Check my item');
  expect(createScene).toHaveBeenCalledWith('file:///paper.jpg',expect.any(String),expect.any(Object),true,expect.objectContaining({
    details:expect.objectContaining({approximate_size:'Letter',quantity:3,previous_contents:'Chemical or cleaning product',inspection_report:'none_seen'}),
  }));
  await Renderer.act(()=>tree.unmount());
});

test.each([
  ['photo_review',"Couldn't identify the material",{crop_scores:[{label:'paper',score:.82}],guide_scores:[{label:'fabric_scraps',score:.57}]}],
  ['out_of_scope','For Disposal',{disposal_token:'legacy-token'}],
  ['out_of_scope','For Composting',{compost_candidate:true,disposal_token:'legacy-token'}],
  ['special_handling','Keep this item separate',{handling_kind:'separate'}],
  ['special_handling','Possible Hazard',{handling_kind:'hazardous',uncertain:true}],
  ['special_handling','Hazardous',{handling_kind:'hazardous'}],
] as const)('material screening blocks details for %s (%s)',async(status,title,extra)=>{
  (previewScanMaterial as jest.Mock).mockResolvedValueOnce({status,reason:'Material check result.',...extra});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()} renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture('file:///main.jpg')}><Text>Capture</Text></Pressable>}/>);});
  const button=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(n=>n.props.onPress);
  const press=async(label:string)=>Renderer.act(async()=>{await button(label)!.props.onPress();});
  await press('Open camera');await press('Test shutter');
  expect(JSON.stringify(tree.toJSON())).toContain(title);
  expect(button('Retake photo')).toBeDefined();
  expect(button('Photograph the other sides')).toBeUndefined();
  expect(button('Continue to item details')).toBeUndefined();
  if(status==='photo_review'){
    expect(JSON.stringify(tree.toJSON())).toContain('82.0%');
    expect(JSON.stringify(tree.toJSON())).not.toContain('57.0%');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Full camera guide');
    expect(button('Choose material without a photo')).toBeDefined();
  }
  expect(button('Report glass or metal')).toBeUndefined();
  expect(button('Report another out-of-scope item')).toBeUndefined();
  expect(tree.root.findAllByProps({accessibilityLabel:'Approximate size'})).toHaveLength(0);
  expect(createScene).not.toHaveBeenCalled();
  await Renderer.act(()=>tree.unmount());
});
