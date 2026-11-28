import React from 'react';
import {RefreshControl} from 'react-native';
import Renderer from 'react-test-renderer';
import App from '../App';
import {getEventResults,listProjects,setProjectStep,type UserProject} from '../src/api';
import {upcyclingRequest} from '../src/upcyclingApi';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({children}: {children: React.ReactNode}) => children,
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('../src/api', () => ({
  ...jest.requireActual('../src/api'),
  getCurrentUser: jest.fn().mockResolvedValue({id:1,role:'regular',display_name:'Mara',barangay:''}),
  getMaterials: jest.fn().mockResolvedValue({materials:[]}),
  getPredictionOverview: jest.fn().mockResolvedValue({total_count:0}),
  listProjects: jest.fn().mockResolvedValue([]),
  listSavedPredictions: jest.fn().mockResolvedValue([]),
  getLearningInformation: jest.fn().mockResolvedValue({entries:[]}),
  getAnnouncements: jest.fn().mockResolvedValue({entries:[{id:'1',title:'Keep paper dry',description:'Shelter paper from rain.',publishedAt:'2026-11-25T01:00:00Z'}]}),
  getCesdEvents: jest.fn().mockResolvedValue({upcoming:[],past:[{
    id:8,title:'Bacoor reuse exhibit',event_date:'2026-11-24',event_time:'10:30',location:'City Hall',
    description:'An upcycling showcase.',participation_instructions:'Bring your finished project.',rewarded_count:1,
  }]}),
  getEventResults: jest.fn().mockResolvedValue({event:{id:8,title:'Bacoor reuse exhibit'},projects:[{
    id:58,event_id:8,event_name:'Bacoor reuse exhibit',title:'Paper envelope',creator:'Bea',
    description:'Recognized for creative reuse.',recognition_date:'2026-11-24',instructions:['Fold the cover.'],
  }]}),
  setProjectStep: jest.fn(),
}));
jest.mock('../src/upcyclingApi', () => ({upcyclingRequest:jest.fn().mockResolvedValue({posts:[],next_before:null})}));

function action(tree:Renderer.ReactTestRenderer,label:string){
  return tree.root.findAllByProps({accessibilityLabel:label}).find(node=>typeof node.props.onPress==='function');
}
async function press(tree:Renderer.ReactTestRenderer,label:string){
  const button=action(tree,label);
  expect(button).toBeDefined();
  await Renderer.act(async()=>{await button!.props.onPress();});
}
function expectCopy(tree:Renderer.ReactTestRenderer,copy:string){
  const matching=tree.root.findAll(node=>{
    const children=node.props.children;
    return (Array.isArray(children)?children.filter(part=>typeof part==='string').join(''):children)?.includes?.(copy);
  });
  expect(matching.length).toBeGreaterThan(0);
}

test('Home opens update details and the event action opens only its results in Community',async()=>{
  (getEventResults as jest.Mock).mockClear();
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<App/>);});
  await press(tree,'View Keep paper dry');
  expectCopy(tree,'Shelter paper from rain.');
  await press(tree,'Close details');
  await press(tree,'CESD Events');
  expectCopy(tree,'Past CESD events');
  await press(tree,'View Bacoor reuse exhibit');
  expectCopy(tree,'How to participate');
  expectCopy(tree,'Bring your finished project.');
  await press(tree,'View Rewarded Projects');
  expect(getEventResults).toHaveBeenCalledWith(8);
  expect(action(tree,'Community')!.props.accessibilityState.selected).toBe(true);
  expect(action(tree,'Rewarded Projects')!.props.accessibilityState.selected).toBe(true);
  (getEventResults as jest.Mock).mockRejectedValueOnce(new Error('Network unavailable.'));
  await Renderer.act(async()=>{tree.root.findByType(RefreshControl).props.onRefresh();});
  expectCopy(tree,'Pull down to try again.');
  await Renderer.act(async()=>{tree.root.findByType(RefreshControl).props.onRefresh();});
  expect((getEventResults as jest.Mock).mock.calls).toEqual([[8],[8],[8]]);
  expect(tree.root.findByType(RefreshControl).props.refreshing).toBe(false);
  await press(tree,'View Paper envelope');
  expectCopy(tree,'Official CESD recognition');
  expectCopy(tree,'Recognized for creative reuse.');
  expectCopy(tree,'Fold the cover.');
  await Renderer.act(()=>tree.unmount());
});

test('Community can recover from a failed feed refresh by pulling down again',async()=>{
  const request=upcyclingRequest as jest.Mock;
  request.mockClear();
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<App/>);});
  await press(tree,'Community');
  expectCopy(tree,'SNAPTURE');
  expect(action(tree,'Refresh community feed')).toBeUndefined();
  expect(action(tree,'Share a completed project')).toBeDefined();
  request.mockRejectedValueOnce(new Error('Network unavailable.'));
  await Renderer.act(async()=>{tree.root.findByType(RefreshControl).props.onRefresh();});
  expectCopy(tree,'Pull down to try again.');
  let finishRefresh!:()=>void;
  request.mockImplementationOnce(()=>new Promise(resolve=>{
    finishRefresh=()=>resolve({posts:[],next_before:null});
  }));
  await Renderer.act(()=>{tree.root.findByType(RefreshControl).props.onRefresh();});
  expect(tree.root.findByType(RefreshControl).props.refreshing).toBe(true);
  await Renderer.act(async()=>{finishRefresh();});
  expect(tree.root.findByType(RefreshControl).props.refreshing).toBe(false);
  expect(tree.root.findAllByProps({accessibilityRole:'alert'})).toHaveLength(0);
  expect(request.mock.calls).toEqual([['community-feed/'],['community-feed/'],['community-feed/']]);
  await Renderer.act(()=>tree.unmount());
});

test('the preserved Home header and avatar give access to Profile from all four tabs',async()=>{
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<App/>);});
  expectCopy(tree,'Small actions, a cleaner community.');
  for(const label of ['Home','Community','Learn','Projects']){
    await press(tree,label);
    expect(action(tree,label)!.props.accessibilityState.selected).toBe(true);
    await press(tree,'Open profile');
    expect(action(tree,'Open settings')).toBeDefined();
  }
  await Renderer.act(()=>tree.unmount());
});

test('finishing an in-progress project confirms the save and opens it again from Completed',async()=>{
  const current:UserProject={id:24,source_prediction_id:5,recommendation_id:'envelope',title:'Paper envelope',material:'paper',
    summary:'A reusable paper envelope.',materials:['Paper'],safety_note:'',steps:['Fold the cover.'],completed_steps:[],completed_count:0,
    total_steps:1,progress_percent:0,status:'active',created_at:'2026-11-24T01:00:00Z',updated_at:'2026-11-24T01:00:00Z'};
  const completed:UserProject={...current,status:'completed',completed_steps:[0],completed_count:1,
    progress_percent:100,completed_at:'2026-11-25T01:00:00Z'};
  (listProjects as jest.Mock).mockResolvedValue([current]);
  (setProjectStep as jest.Mock).mockResolvedValue({project:completed});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<App/>);});
  await press(tree,'Projects');
  expect(action(tree,'Scan Material')).toBeUndefined();
  await press(tree,'In Progress');
  expectCopy(tree,'0 of 1 step');
  await press(tree,'Open Paper envelope');
  await press(tree,'Finish project');
  expect(setProjectStep).toHaveBeenCalledWith(24,0,true);
  expectCopy(tree,'Saved in Projects');
  await press(tree,'View Completed Project');
  expectCopy(tree,'Project instructions');
  (listProjects as jest.Mock).mockResolvedValue([completed]);
  await press(tree,'Close');
  await press(tree,'Home');
  await press(tree,'Projects');
  await press(tree,'Completed');
  await press(tree,'Open Paper envelope');
  expectCopy(tree,'Fold the cover.');
  await Renderer.act(()=>tree.unmount());
});
