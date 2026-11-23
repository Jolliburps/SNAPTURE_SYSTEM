import React from 'react';
import Renderer from 'react-test-renderer';
import {Pressable,Text} from 'react-native';
import ScanSession from '../src/ScanSession';
import {checkScanView,createScene,previewScanMaterial} from '../src/api';
jest.mock('../src/api',()=>({...jest.requireActual('../src/api'),checkScanView:jest.fn(),createScene:jest.fn(),previewScanMaterial:jest.fn()}));
beforeEach(()=>{
  jest.clearAllMocks();
  (checkScanView as jest.Mock).mockResolvedValue({status:'view_ready'});
  (previewScanMaterial as jest.Mock).mockResolvedValue({status:'supported',label:'cardboard',object_name:'cardboard box',crop_scores:[{label:'cardboard',score:.887},{label:'paper',score:.069}],reason:'Matches a supported material.',token:'signed-test-preview',box:[.2,.25,.8,.75],image_width:100,image_height:200,capture_plan:{views:['back','side'],inside:true}});
});
const sides=['back','left side','right side','top','bottom'];

test('shows animated processing feedback while the main photo is checked',async()=>{
  let finish!:(value:{status:string;reason:string})=>void;
  (previewScanMaterial as jest.Mock).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()}
    renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture('file:///item.jpg')}/>}/>);});
  const press=async(label:string)=>Renderer.act(async()=>tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!.props.onPress());
  await press('Open camera');
  await press('Test shutter');
  expect(tree.root.findAllByProps({accessibilityLabel:'Checking your item. Please wait.'})).not.toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Retake photo'})).toHaveLength(0);
  await Renderer.act(async()=>finish({status:'photo_review',reason:'Show the whole item.'}));
  expect(tree.root.findAllByProps({accessibilityLabel:'Checking your item. Please wait.'})).toHaveLength(0);
  await Renderer.act(()=>tree.unmount());
});

test('the guided scan submits each side and the completed inspection form',async()=>{
  let tree!:Renderer.ReactTestRenderer;let count=0;const complete=jest.fn();
  await Renderer.act(async()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={complete} renderCamera={(capture,back,hint)=><><Text>{hint}</Text><Pressable accessibilityLabel="Test shutter" onPress={()=>capture(`file:///photo-${++count}.jpg`)}><Text>Capture</Text></Pressable><Pressable accessibilityLabel="Camera back" onPress={back}/></>}/>);});
  const press=async(label:string)=>Renderer.act(async()=>{const n=tree.root.findAllByProps({accessibilityLabel:label}).find(x=>x.props.onPress)!;expect(n).toBeDefined();await n.props.onPress();});
  expect(tree.root.findAllByProps({accessibilityLabel:'Approximate size'})).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('Take your main photo');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Photograph your item');
  expect(tree.root.findAllByProps({accessibilityLabel:'Test shutter'})).toHaveLength(0);
  await press('Open camera');
  await press('Test shutter');
  await Renderer.act(()=>tree.root.findAll(n=>typeof n.props.onLayout==='function')[0].props.onLayout({nativeEvent:{layout:{width:300,height:220}}}));
  const outline=tree.root.findAllByProps({accessibilityLabel:'Detected object outline'})[0];
  expect(outline.props.style).toEqual(expect.objectContaining({left:117,overflow:'hidden'}));
  expect(outline.findAll(node=>node.props.children==='cardboard box').length).toBeGreaterThan(0);
  const result=JSON.stringify(tree.toJSON());
  expect(result).toContain('88.7% model confidence');
  expect(result).not.toContain('Other possible matches');
  expect(result).not.toContain('Supported');
  expect(result).not.toContain('6.9%');
  expect(tree.root.findAllByProps({accessibilityLabel:'Approximate size'})).toHaveLength(0);
  expect(previewScanMaterial).toHaveBeenCalledWith('file:///photo-1.jpg',expect.any(Object));
  expect(createScene).not.toHaveBeenCalled();
  await press('Photograph the other sides');
  expect(tree.root.findAllByProps({accessibilityLabel:'Continue to item details'}).find(n=>n.props.onPress)?.props.disabled).toBe(true);
  for(const view of ['back','edge']){await press(`Take ${view} photo`);await press('Test shutter');await press('Use this photo');}
  expect(JSON.stringify(tree.toJSON())).toContain('Inside the item (optional)');
  await press('Continue to item details');
  const input=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(n=>n.props.onChangeText)!;
  expect(tree.root.findAllByProps({accessibilityLabel:'Check my item'}).find(n=>n.props.onPress)?.props.disabled).toBe(true);
  await Renderer.act(()=>input('Length').props.onChangeText('20'));
  await Renderer.act(()=>input('Width').props.onChangeText('10'));
  await press('Measurement unit');
  await press('cm');
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'How many pieces?'}).find(n=>n.props.onChangeText)!.props.onChangeText('1'));
  await press('I found no problems');
  expect(JSON.stringify(tree.toJSON())).not.toContain('What was inside it');
  expect(createScene).not.toHaveBeenCalled();
  (createScene as jest.Mock).mockResolvedValue({scene:{id:7}});
  await press('Check my item');
  expect(createScene).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(tree.toJSON())).not.toContain('Review your scan');
  const call=(createScene as jest.Mock).mock.calls[0];expect(call[0]).toBe('file:///photo-1.jpg');expect(call[3]).toBe(true);expect(call[4].details).toEqual({mode:'single',quantity:1,approximate_size:'20 x 10 cm',inspection_report:'none_seen',condition_policy:'visible-inspection-v2',capture_mode:'material-guided-v1'});expect(call[4].primaryView).toBe('front');
  expect(call[4].views.map(({view,uri}:{view:string;uri:string})=>[view,uri])).toEqual(
    ['back','side'].map((view,index)=>[view,`file:///photo-${index+2}.jpg`]));
  expect(call[4].previewToken).toBe('signed-test-preview');
  expect(complete).toHaveBeenCalledWith({id:7});await Renderer.act(async()=>tree.unmount());
});

test('PETE submits all retained close-ups and the inspected batch count',async()=>{
  let tree!:Renderer.ReactTestRenderer;
  const complete=jest.fn();
  let captures=0;
  (previewScanMaterial as jest.Mock).mockResolvedValueOnce({status:'photo_review',reason:'Check the base.',resin_review_token:'signed-resin',crop_scores:[{label:'pete_bottles',score:.52}],capture_plan:{views:['back','left','right','top','bottom'],inside:true}});
  await Renderer.act(()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={complete} renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture(`file:///capture-${++captures}.jpg`)}><Text>Capture</Text></Pressable>}/>);});
  const button=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(n=>n.props.onPress)!;
  const press=async(label:string)=>Renderer.act(async()=>{await button(label).props.onPress();});
  await press('Open camera'); await press('Test shutter');
  expect(button('Retake photo')).toBeDefined();
  expect(tree.root.findAllByProps({accessibilityLabel:'Example plastic code 1 for Water and soft drink bottles'}).length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Example plastic code 2 for Thick plastic jugs and bottles'}).length).toBeGreaterThan(0);
  await press('My item has code #1');
  await press('Photograph the other sides');
  for(const view of sides){await press(`Take ${view} photo`);await press('Test shutter');await press('Use this photo');}
  await press('Take inside photo');await press('Test shutter');await press('Use this photo');
  await press('Continue to item details');
  expect(button('Human-assisted activity')).toBeUndefined();
  expect(button('Single item')).toBeUndefined();
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'How many pieces?'}).find(n=>n.props.onChangeText)!.props.onChangeText('2'));
  expect(button('500 mL')).toBeUndefined();
  const capacity=tree.root.findAllByProps({accessibilityLabel:'Bottle size'}).find(n=>n.props.onChangeText)!;
  expect(capacity.props.keyboardType).toBe('decimal-pad');
  expect(capacity.props.placeholder).toBe('e.g. 500');
  await Renderer.act(()=>capacity.props.onChangeText('500'));
  expect(JSON.stringify(tree.toJSON())).toContain('Choose a measurement unit.');
  await press('Measurement unit');
  for(const unit of ['mL','L','US fl oz','g','kg'])expect(button(unit)).toBeDefined();
  expect(JSON.stringify(tree.toJSON())).toContain('Milliliters (mL)');
  await press('mL');
  expect(button('Check my item').props.disabled).toBe(true);
  const closeUp=(number:number)=>tree.root.findAllByProps({accessibilityLabel:`Inspection close-up ${number}`}).find(node=>node.props.source);
  expect(closeUp(1)).toBeUndefined();
  await press('Take a close-up of a problem');await press('Test shutter');await press('Use this photo');
  await press('Add another close-up');await press('Test shutter');await press('Use this photo');
  await press('Add another close-up');await press('Test shutter');await press('Use this photo');
  expect(closeUp(1)?.props.source).toEqual({uri:'file:///capture-8.jpg'});
  expect(closeUp(2)?.props.source).toEqual({uri:'file:///capture-9.jpg'});
  await press('Remove close-up 2');
  expect(closeUp(2)?.props.source).toEqual({uri:'file:///capture-10.jpg'});
  expect(button('Slightly torn or creased, clean and dry')).toBeUndefined();
  const count=tree.root.findAllByProps({accessibilityLabel:'How many PET bottles are clean, empty, and intact?'}).find(n=>n.props.onChangeText)!;
  await Renderer.act(()=>count.props.onChangeText('3'));
  expect(button('Check my item').props.disabled).toBe(true);
  await Renderer.act(()=>count.props.onChangeText('1'));
  expect(button('Check my item').props.disabled).toBe(false);
  (createScene as jest.Mock).mockResolvedValue({scene:{id:8}});
  await press('Check my item');
  expect(createScene).toHaveBeenCalledWith('file:///capture-1.jpg',expect.any(String),expect.any(Object),true,expect.objectContaining({
    details:{mode:'batch',quantity:2,approximate_size:'500 mL',inspection_report:'concern_photo',usable_quantity:1,condition_policy:'visible-inspection-v2',capture_mode:'material-guided-v1'},
    views:expect.arrayContaining([{view:'inside',uri:'file:///capture-7.jpg',frame:expect.any(Object)}]),
    previewToken:'signed-resin',resinCode:'1',concernPhotos:[
      {uri:'file:///capture-8.jpg',frame:expect.any(Object)},{uri:'file:///capture-10.jpg',frame:expect.any(Object)}],
  }));
  expect(complete).toHaveBeenCalledWith({id:8});
  await Renderer.act(()=>tree.unmount());
});

test.each([
  ['pete_bottles', [['Bottle size','500']], 'mL', '500 mL', ['back','left','right','top','bottom'], ['back','left side','right side','top','bottom'], true],
  ['hdpe_containers', [['Container size','1,5']], 'L', '1.5 L', ['back','left','right','top','bottom'], ['back','left side','right side','top','bottom'], true],
  ['paper', [['Length','11'],['Width','8.5']], 'in', '11 x 8.5 in', ['back'], ['back'], false],
  ['paper', [], 'A4', 'A4', ['back'], ['back'], false],
  ['cardboard', [['Length','50'],['Width','30']], 'cm', '50 x 30 cm', ['back','side'], ['back','edge'], true],
  ['fabric_scraps', [['Length','25'],['Width','15']], 'cm', '25 x 15 cm', ['back'], ['back'], false],
  ['coconut_shells', [['Widest diameter','10']], 'cm', '10 cm', ['side','bottom'], ['rim and side','bottom'], true],
  ['dry_untreated_wood_scraps', [['Length','30'],['Width','8'],['Thickness','2']], 'cm', '30 x 8 x 2 cm', ['back','side','bottom'], ['back','edge','cut end'], false],
] as const)('submits the angles, measurements and quantity for %s',async(label,dimensions,unit,size,views,angleLabels,inside)=>{
  (previewScanMaterial as jest.Mock).mockResolvedValueOnce({
    status:'supported',label,token:'signed-test-preview',capture_plan:{views,inside},
  });
  (createScene as jest.Mock).mockResolvedValueOnce({scene:{id:9}});
  let tree!:Renderer.ReactTestRenderer;let photoCount=0;
  await Renderer.act(()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()}
    renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture(`file:///size-${++photoCount}.jpg`)}/>}/>);});
  const button=(name:string)=>tree.root.findAllByProps({accessibilityLabel:name}).find(n=>n.props.onPress)!;
  const press=async(name:string)=>Renderer.act(async()=>{await button(name).props.onPress();});
  const enter=async(name:string,value:string)=>Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:name})
    .find(n=>n.props.onChangeText)!.props.onChangeText(value));
  await press('Open camera'); await press('Test shutter'); await press('Photograph the other sides');
  for(const angle of angleLabels){
    await press(`Take ${angle} photo`); await press('Test shutter'); await press('Use this photo');
  }
  if(inside){
    await press('Take inside photo'); await press('Test shutter'); await press('Use this photo');
    await press('Retake inside photo'); await press('Test shutter'); await press('Use this photo');
    await press('Remove inside photo');
  }
  await press(`Retake ${angleLabels[0]} photo`); await press('Test shutter'); await press('Close photo preview');
  await press('Continue to item details'); await enter('How many pieces?','1'); await press('I found no problems');
  expect(button('Check my item').props.disabled).toBe(true);
  for(const [name,value] of dimensions)await enter(name,value);
  if(unit!=='A4')await press('Measurement unit');
  await press(unit);
  if(unit==='A4'){
    expect(button('Measure with a ruler instead')).toBeDefined();
    expect(tree.root.findAllByProps({accessibilityLabel:'Length'})).toHaveLength(0);
    await press('Measure with a ruler instead'); await press('A4');
  }
  if(label==='paper'){
    await enter('How many pieces?','10');
    await press('Possible mold or chemical contamination');
    expect(button('Check my item').props.disabled).toBe(false);
    await press('Wet or damp');
    expect(button('Check my item').props.disabled).toBe(true);
    await press('Water');
    await press('Stain');
    expect(button('Check my item').props.disabled).toBe(true);
    await press('Take a close-up of a problem'); await press('Test shutter'); await press('Use this photo');
    await enter('How many sheets are clean, dry, and in good condition?','10');
    expect(button('Check my item').props.disabled).toBe(true);
    await enter('How many sheets are clean, dry, and in good condition?','7');
  }
  expect(button('Check my item').props.disabled).toBe(false);
  await press('Check my item');
  expect((createScene as jest.Mock).mock.calls[0][4].details.approximate_size).toBe(size);
  expect((createScene as jest.Mock).mock.calls[0][4].views.map((view:{view:string})=>view.view)).toEqual(views);
  if(label==='paper')expect((createScene as jest.Mock).mock.calls[0][4].details).toMatchObject({reported_concern:'stain',usable_quantity:7,quantity:10});
  await Renderer.act(()=>tree.unmount());
});

test.each([
  ['photo_review','Photo Needs Review','',false],
  ['out_of_scope','For Disposal','shoe',false],
  ['out_of_scope','For Disposal','drinking cup or tumbler',false],
  ['special_handling','Hazardous','glass bottle or glass jar',false],
  ['special_handling','Hazardous','tabletop vanity mirror',false],
  ['special_handling','Hazardous','metal can',false],
  ['out_of_scope','For Composting','leftover cooked food',true],
] as const)('material screening blocks details when necessary (%s, %s, %s)',async(status,title,objectName,compost)=>{
  (previewScanMaterial as jest.Mock).mockResolvedValueOnce({status,label:'cardboard',reason:'Material check result.',
    object_name:objectName,compost_candidate:compost,box:[.1,.1,.8,.8],image_width:100,image_height:200,
    ...(status==='special_handling'?{handling_kind:'separate'}:{}),
    ...(status==='photo_review'?{crop_scores:[{label:'paper',score:.82}],guide_scores:[{label:'fabric_scraps',score:.57}]}:{})});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()} renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture('file:///main.jpg')}><Text>Capture</Text></Pressable>}/>);});
  const button=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(n=>n.props.onPress);
  const press=async(label:string)=>Renderer.act(async()=>{await button(label)!.props.onPress();});
  await press('Open camera');await press('Test shutter');
  expect(JSON.stringify(tree.toJSON())).toContain(title);
  expect(button('Retake photo')).toBeDefined();
  expect(button('Continue to item details')).toBeUndefined();
  if(title==='Hazardous'){
    await Renderer.act(()=>tree.root.findAll(node=>typeof node.props.onLayout==='function')[0].props.onLayout({nativeEvent:{layout:{width:300,height:220}}}));
    const result=JSON.stringify(tree.toJSON());
    expect(result).toContain('Detected object outline');
    expect(result).toContain('For Disposal');
    expect(result.indexOf('Hazardous')).toBeLessThan(result.indexOf('For Disposal'));
    expect(result).not.toContain('Sa larawan');
    expect(result).toContain(objectName==='tabletop vanity mirror'?'This looks like a mirror.':objectName==='metal can'?'This looks like a metal can.':'This looks like glass.');
    if(objectName==='glass bottle or glass jar')expect(result).toContain('If the container is plastic, retake the photo');
    else expect(result).not.toContain('If the container is plastic');
  }
  if(compost){
    expect(JSON.stringify(tree.toJSON())).not.toContain('Para sa compost');
    expect(JSON.stringify(tree.toJSON())).toContain('Fruit peels and vegetable scraps can go into home compost.');
    expect(JSON.stringify(tree.toJSON())).not.toContain('For Disposal');
  }
  if(objectName==='drinking cup or tumbler'){
    const result=JSON.stringify(tree.toJSON());
    expect(result).toContain('The photo could not confirm whether it is glass or plastic.');
    expect(result).toContain('If it is glass, keep it separate from other waste.');
  }
  if(status==='photo_review'){
    expect(JSON.stringify(tree.toJSON())).not.toContain('82.0%');
    expect(button('Other possible matches')).toBeUndefined();
    expect(JSON.stringify(tree.toJSON())).not.toContain('57.0%');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Full camera guide');
  }
  expect(button('Report glass or metal')).toBeUndefined();
  expect(button('Report another out-of-scope item')).toBeUndefined();
  expect(tree.root.findAllByProps({accessibilityLabel:'Approximate size'})).toHaveLength(0);
  expect(createScene).not.toHaveBeenCalled();
  await Renderer.act(()=>tree.unmount());
});

test('a disposal result shows an unlabeled outline and simple barangay guidance',async()=>{
  (previewScanMaterial as jest.Mock).mockResolvedValueOnce({status:'out_of_scope',object_name:'shoe',
    reason:'Check how your barangay collects old footwear.',box:[.2,.2,.7,.8],image_width:300,image_height:400});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<ScanSession onBack={jest.fn()} onManual={jest.fn()} onComplete={jest.fn()}
    renderCamera={capture=><Pressable accessibilityLabel="Test shutter" onPress={()=>capture('file:///shoe.jpg')}/>}/>);});
  for(const label of ['Open camera','Test shutter']){
    await Renderer.act(async()=>tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!.props.onPress());
  }
  await Renderer.act(()=>tree.root.findAll(node=>typeof node.props.onLayout==='function')[0].props.onLayout({nativeEvent:{layout:{width:300,height:220}}}));
  const result=JSON.stringify(tree.toJSON());
  expect(result).toContain('For Disposal');
  expect(result).not.toContain('Detected item:');
  expect(result).not.toContain('shoe ·');
  expect(result).toContain('Detected object outline');
  expect(result).not.toContain('Para sa tamang pagtatapon');
  expect(result).toContain('Ask your barangay how this item should be collected.');
  expect(result).not.toContain('Photograph the other sides');
  await Renderer.act(()=>tree.unmount());
});
