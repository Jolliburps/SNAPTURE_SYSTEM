import React from 'react';
import Renderer from 'react-test-renderer';
import ScanUpcyclingIdeas from '../src/ScanUpcyclingIdeas';
import SceneResults from '../src/SceneResults';
import {getScene,startProject,type Prediction,type ScanScene} from '../src/api';
import {ProjectFlowContext} from '../src/ProjectFlowContext';
import {projectPhotos} from '../testFixtures/projectPhotos';

jest.mock('../src/api',()=>({getScene:jest.fn(),startProject:jest.fn(),imageUrl:(uri:string)=>uri,publicFileUrl:(uri:string)=>uri}));
const prediction={id:12,decision:'paper',assessment:{material:{label:'paper',status:'needs_confirmation'},segregation:{instructions:[]}},title:'Paper',recommendation_choices:[],upcycling_ideas:[
  {id:'paper_wrap',title:'Gift wrapping',summary:'Reuse a clean sheet.',materials:['Paper','String'],safety_note:'Use clean, dry paper.',steps:['Flatten the paper.','Wrap the gift.','Tie with string.'],photos:projectPhotos(3)},
]} as unknown as Prediction;
function action(tree:Renderer.ReactTestRenderer,label:string){return tree.root.findAllByProps({accessibilityLabel:label}).find(node=>typeof node.props.onPress==='function')!;}
async function press(tree:Renderer.ReactTestRenderer,label:string){await Renderer.act(()=>action(tree,label).props.onPress());}

test('choosing a task saves a project and opens its persistent guide',async()=>{
  const project={id:8,title:'Gift wrapping',steps:['Flatten the paper.']};
  const open=jest.fn();
  (startProject as jest.Mock).mockResolvedValue({project});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<ProjectFlowContext.Provider value={open}><ScanUpcyclingIdeas prediction={prediction}/></ProjectFlowContext.Provider>);});
  const screen=()=>JSON.stringify(tree.toJSON());
  await press(tree,'View project guide: Gift wrapping');
  expect(screen()).toContain('Use clean, dry paper.');
  expect(screen()).not.toContain('Flatten the paper.');
  await press(tree,'View steps');
  expect(screen()).toContain('Flatten the paper.');
  expect(screen()).not.toContain('Wrap the gift.');
  await press(tree,'Next step');
  expect(screen()).toContain('Wrap the gift.');
  expect(screen()).not.toContain('Flatten the paper.');
  await press(tree,'Choose task: Gift wrapping');
  await press(tree,'Confirm project fit');
  expect(startProject).toHaveBeenCalledWith(12,'paper_wrap');
  expect(open).toHaveBeenCalledWith(project);
  await Renderer.act(()=>tree.unmount());
});

test('scan result keeps general ideas out of the action selection so belongings are not treated as craft supplies',async()=>{
  const scene={id:8,image_url:'',width:200,height:200,status:'complete',quality:{flags:[]},items:[
    {id:1,name:'Paper',box:[0,0,1,1],score:0,display_box:false,prediction,route:{reason:'Review the item.'}},
  ]} as unknown as ScanScene;
  (getScene as jest.Mock).mockResolvedValue({scene});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<SceneResults initial={scene} onBack={jest.fn()} onRetry={jest.fn()}/>);});
  expect(action(tree,'Continue with 0 selected items').props.disabled).toBe(true);
  expect(action(tree,'Choose task: Gift wrapping')).toBeUndefined();
  expect(action(tree,'Keep item 1')).toBeUndefined();
  expect(action(tree,'Recycle / upcycle item 1')).toBeUndefined();
  expect(action(tree,'Select item 1: Paper')).toBeDefined();
  await Renderer.act(()=>tree.unmount());
});

test('a failed project save keeps the task choices and does not navigate',async()=>{
  const open=jest.fn();
  (startProject as jest.Mock).mockRejectedValue(new Error('Connection lost'));
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<ProjectFlowContext.Provider value={open}><ScanUpcyclingIdeas prediction={prediction}/></ProjectFlowContext.Provider>);});
  await press(tree,'Choose task: Gift wrapping');
  await press(tree,'Confirm project fit');
  expect(open).not.toHaveBeenCalled();
  expect(JSON.stringify(tree.toJSON())).toContain('Connection lost');
  expect(action(tree,'Confirm project fit').props.disabled).toBe(false);
  await Renderer.act(()=>tree.unmount());
});

test('unidentified material with no ideas does not display a made-up guide',async()=>{
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<ScanUpcyclingIdeas prediction={{...prediction,upcycling_ideas:[]}}/>);});
  expect(tree.toJSON()).toBeNull();
  await Renderer.act(()=>tree.unmount());
});
