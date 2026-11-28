import React from 'react';
import Renderer from 'react-test-renderer';
import { Text } from 'react-native';
import App from '../App';
import { createScene, createPrediction, getScene, type ScanScene } from '../src/api';
import * as api from '../src/api';
import * as cameraApi from 'react-native-vision-camera';
import {launchImageLibrary} from 'react-native-image-picker';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaView: jest.requireActual('react-native').View,
}));

jest.mock('../src/api', () => ({
  ...jest.requireActual('../src/api'),
  getCurrentUser: jest.fn().mockResolvedValue({ id: 1, role: 'regular', display_name: 'Test user', barangay: '' }),
  getMaterials: jest.fn().mockResolvedValue({ materials: [] }),
  getPredictionOverview: jest.fn().mockResolvedValue({ predictions: [], total_count: 0 }),
  listProjects: jest.fn().mockResolvedValue([]), listSavedPredictions: jest.fn().mockResolvedValue([]),
  createScene: jest.fn(), createPrediction: jest.fn(), getScene: jest.fn(),
  previewScanMaterial:jest.fn().mockResolvedValue({status:'supported',label:'cardboard',reason:'Matches a supported material.',capture_plan:{views:['back','side'],inside:true},token:'signed-preview'}),
  checkScanView:jest.fn().mockResolvedValue({status:'view_ready'}),
  preparePrivatePreview:jest.fn().mockResolvedValue({preview_uri:'data:image/jpeg;base64,cHJvdGVjdGVk',faces_blurred:0,version:'face-v1'}),
}));

beforeEach(() => {
  jest.clearAllMocks();
  (api.getCurrentUser as jest.Mock).mockResolvedValue({ id:1,role:'regular',email:'test@example.com',display_name:'Test user',barangay:'' });
  (api.getMaterials as jest.Mock).mockResolvedValue({materials:[]});
  (api.getPredictionOverview as jest.Mock).mockResolvedValue({predictions:[],total_count:0});
  (api.listProjects as jest.Mock).mockResolvedValue([]);
  (api.listSavedPredictions as jest.Mock).mockResolvedValue([]);
});

async function finishCardboardPhotos(tree:Renderer.ReactTestRenderer, press:(label:string)=>Promise<void>){
  const change=(label:string,value:string)=>Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:label}).find(n=>n.props.onChangeText)!.props.onChangeText(value));
  await press('Photograph the other sides');
  for(const view of ['back','edge']){
    (launchImageLibrary as jest.Mock).mockImplementationOnce((_options,callback)=>callback({assets:[{uri:`file:///${view}.jpg`}]}));
    await press(`Take ${view} photo`);await press('Open gallery');await press('Use this photo');
  }
  await press('Continue to item details');
  await change('How many pieces?','1');
  await change('Length','20');await change('Width','10');
  await press('Measurement unit');await press('cm');
  await press('I found no problems');await press('No chemical contact known');
}

test.each([1,2])('camera sends one framed-item request and keeps legacy result compatibility (%i)', async count => {
  const scene = { id: 5, width: 200, height: 200, image_url: '/test-scene.jpg', status: 'complete', quality: { flags: [] }, items: Array.from({ length: Number(count) }, (_, index) => ({ id: index+1, name: 'paper scrap', score: .7, box: [.1+index*.3,.1,.3+index*.3,.4], suggested_group: 'recyclable', route: { key: 'review', label: 'Needs review', reason: 'Confirm the material.' }, prediction: { id: index+1, decision:'paper', image_url: null, title: 'Paper', recommendation_choices: [], assessment: { material: { label:'paper', status: 'needs_confirmation' }, missing_information: [], segregation: { status: 'needs_information', instructions: [] } } } })) } as unknown as ScanScene;
  (createScene as jest.Mock).mockResolvedValue({ scene }); (getScene as jest.Mock).mockResolvedValue({ scene });
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(async () => { tree = Renderer.create(<App />); });
  const press = async (label: string) => { const node = tree.root.findAllByProps({ accessibilityLabel: label }).find(item=>typeof item.props.onPress==='function'); expect(node).toBeDefined(); await Renderer.act(async () => { await node?.props.onPress(); }); };
  await press('Camera');
  await press('Open camera');
  let json = JSON.stringify(tree.toJSON());
  expect(json).not.toContain('Single item'); expect(json).not.toContain('Mixed items');
  expect(json).toContain('Show the whole item');
  const camera = tree.root.findAll(node=>typeof node.props.onStarted==='function')[0];
  expect(camera.props.enableNativeTapToFocusGesture).toBe(true);
  await Renderer.act(async () => { camera.props.onStarted(); });
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'Camera framing area'}).find(node=>node.props.onLayout)!.props.onLayout({nativeEvent:{layout:{width:400,height:600}}}));
  await press('Take photo');
  await finishCardboardPhotos(tree,press);
  await press('Check my item');
  json = JSON.stringify(tree.toJSON()); expect(json).toContain('Check detected items');
  expect(tree.root.findAllByProps({accessibilityLabel:'Select box 1'})[0].props.accessibilityState.checked).toBe(false);
  await press('Select box 1');
  expect(tree.root.findAllByProps({accessibilityLabel:'Select box 1'})[0].props.accessibilityState.checked).toBe(true);
  expect(tree.root.findAllByProps({accessibilityLabel:'Discard item 1'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Keep item 1'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Recycle / upcycle item 1'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Review item 1'})).toHaveLength(0);
  expect(createScene).toHaveBeenCalled(); expect(createPrediction).not.toHaveBeenCalled();
  expect((createScene as jest.Mock).mock.calls[0][2]).toEqual({aspect:400/600,x:.1,y:140/600,width:.8,height:320/600});
  expect((createScene as jest.Mock).mock.calls[0][3]).toBe(true);
  await Renderer.act(async () => { tree.unmount(); });
});

test('flash status is hidden initially, lasts 2.5 seconds after taps and resets its timer', async () => {
  jest.useFakeTimers({doNotFake:['queueMicrotask','nextTick','setImmediate']});
  const device = jest.spyOn(cameraApi, 'useCameraDevice').mockImplementation(position => ({ id: `mock-${position}`, position, hasFlash: true, hasTorch: false } as unknown as ReturnType<typeof cameraApi.useCameraDevice>));
  let tree!: Renderer.ReactTestRenderer;
  try {
    await Renderer.act(async () => { tree = Renderer.create(<App />); });
    const press = async (label: string) => {
      const button = tree.root.findAllByProps({ accessibilityLabel: label }).find(node => typeof node.props.onPress === 'function')!;
      expect(button).toBeDefined();
      await Renderer.act(async () => { button.props.onPress(); });
    };
    const status = () => tree.root.findAllByType(Text).filter(node => node.props.accessibilityLiveRegion === 'polite');
    await press('Camera');
    await press('Open camera');
    expect(status()).toHaveLength(0);
    await press('Flash: Off');
    expect(status()[0].props.children.join('')).toBe('Flash: On');
    await Renderer.act(async () => { jest.advanceTimersByTime(2000); });
    await press('Flash: On');
    expect(status()[0].props.children.join('')).toBe('Flash: Auto');
    await Renderer.act(async () => { jest.advanceTimersByTime(2499); });
    expect(status()).toHaveLength(1);
    await Renderer.act(async () => { jest.advanceTimersByTime(1); });
    expect(status()).toHaveLength(0);
    await press('Flash: Auto');
    expect(status()[0].props.children.join('')).toBe('Flash: Off');
    await press('Switch to front camera');
    expect(status()).toHaveLength(0);
    await press('Switch to rear camera');
    await press('Flash: Off');
    await Renderer.act(async () => { tree.unmount(); jest.advanceTimersByTime(3000); });
  } finally { device.mockRestore(); jest.useRealTimers(); }
});

test.each([false,true])('gallery keeps its reviewed center-square crop and handles a multiple-item retake (error=%s)',async fail=>{
  const scene={id:51,width:200,height:200,image_url:'/crop.jpg',single_item:{enabled:true},status:'complete',quality:{flags:[]},items:[]} as unknown as ScanScene;
  (launchImageLibrary as jest.Mock).mockImplementationOnce((_options,callback)=>callback({assets:[{uri:'file:///gallery.jpg'}]}));
  if(fail)(createScene as jest.Mock).mockRejectedValueOnce(new Error('More than one item was found inside the border. Retake with one whole item inside it.'));
  else (createScene as jest.Mock).mockResolvedValueOnce({scene});
  (getScene as jest.Mock).mockResolvedValue({scene});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<App/>);});
  const press=async(label:string)=>Renderer.act(async()=>{await tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!.props.onPress();});
  await press('Camera');await press('Open camera');await press('Open gallery');
  await finishCardboardPhotos(tree,press);
  await press('Check my item');
  expect(createScene).toHaveBeenLastCalledWith('file:///gallery.jpg',expect.any(String),{aspect:1,x:0,y:0,width:1,height:1},true,expect.objectContaining({
    primaryView:'front',views:[
      {view:'back',uri:'file:///back.jpg',frame:expect.any(Object)},
      {view:'side',uri:'file:///edge.jpg',frame:expect.any(Object)},
    ],
    details:{mode:'single',quantity:1,approximate_size:'20 x 10 cm',inspection_report:'none_seen',previous_contents:'No chemical contact known',condition_policy:'visible-inspection-v2',capture_mode:'material-guided-v1'},
  }));
  expect(JSON.stringify(tree.toJSON())).toContain(fail?'More than one item was found':'Check framed item');
  await Renderer.act(()=>tree.unmount());
});
