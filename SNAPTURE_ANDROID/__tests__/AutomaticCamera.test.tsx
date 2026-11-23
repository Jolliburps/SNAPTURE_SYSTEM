import React from 'react';
import Renderer from 'react-test-renderer';
import { Text } from 'react-native';
import App from '../App';
import { createScene, createPrediction } from '../src/api';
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
  previewScanMaterial:jest.fn(),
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

test('the live shutter passes the square frame to the main material check', async () => {
  (api.previewScanMaterial as jest.Mock).mockResolvedValueOnce({status:'supported',label:'cardboard',
    reason:'Matches a supported material.',capture_plan:{views:['back','side'],inside:true}});
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(async () => { tree = Renderer.create(<App />); });
  const press = async (label:string) => {
    const control = tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress);
    expect(control).toBeDefined();
    await Renderer.act(async()=>control!.props.onPress());
  };
  await press('Camera');
  await press('Open camera');
  expect(JSON.stringify(tree.toJSON())).toContain('Center the whole item inside the camera guide.');
  await Renderer.act(()=>tree.root.findAll(node=>typeof node.props.onStarted==='function')[0].props.onStarted());
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'Camera framing area'})
    .find(node=>node.props.onLayout)!.props.onLayout({nativeEvent:{layout:{width:400,height:600}}}));
  expect(tree.root.findAllByProps({accessibilityLabel:'Single-item scan border'}).length).toBeGreaterThan(0);
  await press('Take photo');
  expect(api.previewScanMaterial).toHaveBeenCalledWith(expect.any(String),
    {aspect:400/600,x:.1,y:140/600,width:.8,height:320/600});
  await press('Photograph the other sides');
  expect(tree.root.findAllByProps({accessibilityLabel:'Continue to item details'}).find(node=>node.props.onPress)?.props.disabled).toBe(true);
  expect(createScene).not.toHaveBeenCalled();
  expect(createPrediction).not.toHaveBeenCalled();
  await Renderer.act(()=>tree.unmount());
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

test.each(['supported','photo_review','out_of_scope'])('gallery submits the square crop and routes %s results', async status=>{
  (launchImageLibrary as jest.Mock).mockImplementationOnce((_options,callback)=>callback({assets:[{uri:'file:///gallery.jpg'}]}));
  (api.previewScanMaterial as jest.Mock).mockResolvedValueOnce({
    status,label:'paper',reason:'Test photo outcome.',
    ...(status==='supported'?{capture_plan:{views:['back'],inside:false}}:{}),
  });
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<App/>);});
  const press=async(label:string)=>Renderer.act(async()=>tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!.props.onPress());
  await press('Camera');await press('Open camera');await press('Open gallery');
  expect(api.previewScanMaterial).toHaveBeenCalledWith('file:///gallery.jpg',{aspect:1,x:0,y:0,width:1,height:1});
  const result=JSON.stringify(tree.toJSON());
  expect(result).toContain(status==='supported'?'Photograph the other sides':status==='photo_review'?'Photo Needs Review':'For Disposal');
  if(status==='photo_review'){
    await press('Choose material without a photo');
    expect(JSON.stringify(tree.toJSON())).toContain('Choose a material');
  }
  expect(createScene).not.toHaveBeenCalled();
  await Renderer.act(()=>tree.unmount());
});
