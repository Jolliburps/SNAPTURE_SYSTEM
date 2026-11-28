import React from 'react';
import Renderer from 'react-test-renderer';
import { Modal } from 'react-native';
import App from '../App';
import SavedScanReview from '../src/SavedScanReview';
import SceneResults from '../src/SceneResults';
import { deleteScene, getSavedScan, getScene, listPredictions, listProjects, getCurrentUser, type Prediction, type ScanScene } from '../src/api';

jest.mock('react-native-safe-area-context',()=>({SafeAreaProvider:({children}:{children:React.ReactNode})=>children,SafeAreaView:jest.requireActual('react-native').View}));
jest.mock('../src/api',()=>({
  ...jest.requireActual('../src/api'),deleteScene:jest.fn().mockResolvedValue({deleted:true}),getSavedScan:jest.fn(),getScene:jest.fn(),listPredictions:jest.fn(),getCurrentUser:jest.fn().mockResolvedValue(null),
  getMaterials:jest.fn().mockResolvedValue({materials:[]}),getPredictionOverview:jest.fn().mockResolvedValue({predictions:[],total_count:0}),listProjects:jest.fn().mockResolvedValue([]),listSavedPredictions:jest.fn().mockResolvedValue([]),
  getStoredToken:jest.fn().mockResolvedValue('test-scan-token'),
}));
function record(id:number):Prediction {return {id,decision:'paper',title:`Saved paper ${id}`,created_at:'2026-10-20T10:00:00Z',image_url:`/saved-${id}.jpg`,confidence:.81,input_method:'camera',recommendation_choices:[],assessment:{material:{label:'paper',status:'needs_confirmation'},segregation:{category:'Saved category',explanation:'Saved explanation.',instructions:['Saved preparation.']}}} as unknown as Prediction;}
function action(tree:Renderer.ReactTestRenderer,label:string){return tree.root.findAllByProps({accessibilityLabel:label}).find(node=>typeof node.props.onPress==='function')!;}
async function press(tree:Renderer.ReactTestRenderer,label:string){await Renderer.act(async()=>action(tree,label).props.onPress());}
function photoSource(tree:Renderer.ReactTestRenderer,label:string){return tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.source)?.props.source;}
beforeEach(()=>jest.clearAllMocks());

test('a saved scan links only to the tracked project that came from it',async()=>{
  const linked={id:3,title:'Paper organizer',completion_title:'My desk organizer',source_prediction_id:11,recommendation_id:'organizer'};
  (getSavedScan as jest.Mock).mockResolvedValueOnce({prediction:record(11),scene:null});
  (listProjects as jest.Mock).mockResolvedValueOnce([linked,
    {...linked,id:4,title:'Other project',completion_title:null,source_prediction_id:12},
    {...linked,id:5,title:'Saved draft',completion_title:null,recommendation_id:''},
  ]);
  const onOpenProject=jest.fn();
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<SavedScanReview id={11} onBack={jest.fn()} onRetry={jest.fn()} onOpenProject={onOpenProject}/>);});
  expect(action(tree,'Open Other project')).toBeUndefined();
  expect(action(tree,'Open Saved draft')).toBeUndefined();
  await press(tree,'Open My desk organizer');
  expect(onOpenProject).toHaveBeenCalledWith(linked);
  await Renderer.act(()=>tree.unmount());
});

test('a grouped photo entry shows the recognized name and item count and deletes the whole scan only after confirmation',async()=>{
  (getCurrentUser as jest.Mock).mockResolvedValue({id:1,role:'regular'});
  (listPredictions as jest.Mock).mockResolvedValue([{...record(30),title:'Paper scrap',scene_id:6,item_count:14,original_image_url:'/media/scenes/original-6.jpg'}]);
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<App/>);});
  await Renderer.act(async()=>tree.root.find(node=>typeof node.type==='function' && node.type.name==='MainShell').props.navigate('history'));
  expect(action(tree,'Open saved scan: Paper scrap')).toBeDefined();
  expect(JSON.stringify(tree.toJSON())).toContain('14 detected items');
  expect(photoSource(tree,'Photo preview for scan 30')).toEqual({
    uri:expect.stringContaining('/media/scenes/original-6.jpg'),headers:{Authorization:'Bearer test-scan-token'},
  });
  await press(tree,'Delete saved scan 30');
  expect(deleteScene).not.toHaveBeenCalled();
  expect(JSON.stringify(tree.toJSON())).toContain('all detected item results');
  expect(tree.root.findAllByProps({accessibilityViewIsModal:true}).length).toBeGreaterThan(0);
  await Renderer.act(async()=>tree.root.findByType(Modal).props.onRequestClose());
  expect(deleteScene).not.toHaveBeenCalled();
  expect(action(tree,'Delete')).toBeUndefined();
  await press(tree,'Delete saved scan 30');
  await press(tree,'Delete');
  expect(deleteScene).toHaveBeenCalledWith(6);
  expect(JSON.stringify(tree.toJSON())).toContain('Your scan history starts here');
  await Renderer.act(()=>tree.unmount());
});

test('My scans explains scope and handling flags beside the saved item names',async()=>{
  (getCurrentUser as jest.Mock).mockResolvedValue({id:1,role:'regular'});
  (listPredictions as jest.Mock).mockResolvedValue([
    {...record(31),title:'Metal can',history_flag:'out_of_scope'},
    {...record(32),title:'Glass bottle',history_flag:'special_handling'},
    {...record(33),title:'Unidentified item',history_flag:'needs_review'},
  ]);
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<App/>);});
  await Renderer.act(async()=>tree.root.find(node=>typeof node.type==='function' && node.type.name==='MainShell').props.navigate('history'));
  expect(action(tree,'Open saved scan: Metal can. Outside the 7 upcycling categories')).toBeDefined();
  expect(action(tree,'Open saved scan: Glass bottle. Needs special handling')).toBeDefined();
  expect(action(tree,'Open saved scan: Unidentified item. Material needs review')).toBeDefined();
  await Renderer.act(()=>tree.unmount());
});

test('each legacy history row opens its own ID, photo and saved result; Back restores history',async()=>{
  (getCurrentUser as jest.Mock).mockResolvedValue({id:1,role:'regular'});
  (listPredictions as jest.Mock).mockResolvedValue([record(11),record(22)]);
  (getSavedScan as jest.Mock).mockImplementation(async id=>({prediction:record(id),scene:null}));
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<App/>);});
  const shell=tree.root.find(node=>typeof node.type==='function' && node.type.name==='MainShell');
  await Renderer.act(async()=>shell.props.navigate('history'));
  expect(JSON.stringify(tree.toJSON())).not.toContain('81%');
  expect(photoSource(tree,'Photo preview for scan 11')?.uri).toContain('/saved-11.jpg');
  expect(photoSource(tree,'Photo preview for scan 22')?.uri).toContain('/saved-22.jpg');
  await press(tree,'Open saved scan: Saved paper 11');
  expect(getSavedScan).toHaveBeenLastCalledWith(11);
  expect(photoSource(tree,'Original scanned photo')?.uri).toContain('/saved-11.jpg');
  await press(tree,'Back to scan history');
  await press(tree,'Open saved scan: Saved paper 22');
  expect(getSavedScan).toHaveBeenLastCalledWith(22);
  expect(photoSource(tree,'Original scanned photo')?.uri).toContain('/saved-22.jpg');
  await press(tree,'Expand saved item details');
  expect(JSON.stringify(tree.toJSON())).toContain('Saved preparation.');
  await Renderer.act(()=>tree.unmount());
});

test('history handles missing preview files and no-photo assessments without blocking saved results',async()=>{
  (getCurrentUser as jest.Mock).mockResolvedValue({id:1,role:'regular'});
  (listPredictions as jest.Mock).mockResolvedValue([record(11),{...record(12),input_method:'manual',image_url:null}]);
  (getSavedScan as jest.Mock).mockResolvedValue({prediction:record(11),scene:null});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<App/>);});
  await Renderer.act(async()=>tree.root.find(node=>typeof node.type==='function' && node.type.name==='MainShell').props.navigate('history'));
  expect(JSON.stringify(tree.toJSON())).toContain('No photo · manual assessment');
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'Photo preview for scan 11'})[0].props.onError());
  expect(JSON.stringify(tree.toJSON())).toContain('Photo unavailable · tap to view saved results');
  await press(tree,'Open saved scan: Saved paper 11');
  expect(getSavedScan).toHaveBeenCalledWith(11);
  await Renderer.act(()=>tree.unmount());
});

test('a scene-linked record shows its original photo and all saved item accordions without refetching live results',async()=>{
  const prediction=record(8);
  const scene={id:4,image_url:'/original-4.jpg',created_at:prediction.created_at,width:100,height:100,status:'complete',quality:{flags:[]},items:[{id:9,name:'saved paper scrap',score:.81,box:[.1,.1,.4,.4],prediction,display_group:'review',route:{label:'Saved route',reason:'Saved reason.'}}]} as unknown as ScanScene;
  (getSavedScan as jest.Mock).mockResolvedValue({prediction,scene});
  scene.disposal_selection={confirmed:true,item_ids:[9]};
  const onBack=jest.fn();let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<SavedScanReview id={8} onBack={onBack} onRetry={jest.fn()}/>);});
  expect(tree.root.findByType(SceneResults).props.historical).toBe(true);
  expect(getScene).not.toHaveBeenCalled();
  expect(photoSource(tree,'Original scanned photo')?.uri).toContain('/original-4.jpg');
  expect(action(tree,'Select item 1 card').props.accessibilityState.expanded).toBe(true);
  expect(JSON.stringify(tree.toJSON())).toContain('Saved preparation.');
  expect(action(tree,'Review item 1')).toBeDefined();
  await press(tree,'Back');expect(onBack).toHaveBeenCalledTimes(1);
  // Simulate reopening the app: re-fetch the selected ID, not camera memory.
  await Renderer.act(()=>tree.unmount());
  await Renderer.act(()=>{tree=Renderer.create(<SavedScanReview id={8} onBack={onBack} onRetry={jest.fn()}/>);});
  expect(getSavedScan).toHaveBeenCalledTimes(2);
  expect(photoSource(tree,'Original scanned photo')?.uri).toContain('/original-4.jpg');
  await Renderer.act(()=>tree.unmount());
});

test('a missing file keeps saved results readable and a failed request offers retry',async()=>{
  (getSavedScan as jest.Mock).mockRejectedValueOnce(new Error('Saved scan not found.')).mockResolvedValue({prediction:record(5),scene:null});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<SavedScanReview id={5} onBack={jest.fn()} onRetry={jest.fn()}/>);});
  expect(JSON.stringify(tree.toJSON())).toContain('Saved scan not found.');
  await press(tree,'Retry saved scan');
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'Original scanned photo'})[0].props.onError());
  expect(JSON.stringify(tree.toJSON())).toContain('The original photo is unavailable.');
  expect(JSON.stringify(tree.toJSON())).toContain('Paper');expect(getSavedScan).toHaveBeenLastCalledWith(5);
  await Renderer.act(()=>tree.unmount());
});

test('no-photo entries do not substitute the latest camera image',async()=>{
  (getSavedScan as jest.Mock).mockResolvedValue({prediction:{...record(7),image_url:null,input_method:'manual',assessment:null},scene:null});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<SavedScanReview id={7} onBack={jest.fn()} onRetry={jest.fn()}/>);});
  expect(tree.root.findAllByProps({accessibilityLabel:'Original scanned photo'})).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('No photo was saved.');
  await press(tree,'Expand saved item details');
  expect(JSON.stringify(tree.toJSON())).toContain('No assessment snapshot was saved');
  await Renderer.act(()=>tree.unmount());
});
