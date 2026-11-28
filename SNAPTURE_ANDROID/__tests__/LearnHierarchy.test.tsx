import React, { useState } from 'react';
import { BackHandler, Text } from 'react-native';
import Renderer from 'react-test-renderer';
import { MainExperience, type MainRoute } from '../src/MainExperience';
import CESDLearning from '../src/CESDLearning';
import { getLearningInformation, getMaterials } from '../src/api';

jest.mock('../src/localUpdates',()=>({getLocalUpdates:jest.fn().mockResolvedValue([])}));
jest.mock('../src/api',()=>({getMaterials:jest.fn().mockResolvedValue({materials:[]}),getPredictionOverview:jest.fn().mockResolvedValue({predictions:[],total_count:0}),listSavedPredictions:jest.fn().mockResolvedValue([]),listProjects:jest.fn().mockResolvedValue([]),getLearningInformation:jest.fn().mockResolvedValue({entries:[]}),publicFileUrl:(path:string)=>path}));
function Harness({initial,onCategory=jest.fn()}:{initial:MainRoute;onCategory?:(label:string)=>void}){
  const [screen,navigate]=useState(initial);
  return <MainExperience screen={screen} navigate={navigate} user={null} onUserChange={jest.fn()} onCategory={onCategory} onLogout={jest.fn()}/>;
}

test('swiping the Waste guides selects a category and opens its existing guide',async()=>{
  const response={materials:[
    {label:'cardboard',title:'Cardboard',examples:['Shipping boxes'],upcycling:[]},
    {label:'paper',title:'Paper',examples:['School paper'],upcycling:[]},
  ]};
  (getMaterials as jest.Mock).mockResolvedValueOnce(response);
  const open=jest.fn();
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<Harness initial="waste" onCategory={open}/>);});
  expect(getMaterials).toHaveBeenCalledTimes(1);
  const viewport=tree.root.findAllByProps({testID:'material guide-viewport'}).find(node=>node.props.onLayout)!;
  await Renderer.act(()=>viewport.props.onLayout({nativeEvent:{layout:{width:300}}}));
  const pager=tree.root.findAllByProps({testID:'material guide-pager'}).find(node=>node.props.onMomentumScrollEnd)!;
  await Renderer.act(()=>pager.props.onMomentumScrollEnd({nativeEvent:{contentOffset:{x:300}}}));
  const selected=tree.root.findAllByProps({accessibilityLabel:'Go to material guide page 2'}).find(node=>node.props.onPress)!;
  expect(selected.props.accessibilityState.selected).toBe(true);
  const button=tree.root.findAllByProps({accessibilityLabel:'Open guide for Paper sheets and scraps'}).find(node=>node.props.onPress)!;
  await Renderer.act(()=>button.props.onPress());
  expect(open).toHaveBeenCalledWith('paper');
  await Renderer.act(()=>tree.unmount());
});

test('the on-screen and Android Back controls return from project ideas to Learn',async()=>{
  (getLearningInformation as jest.Mock).mockClear();
  const backListener=jest.spyOn(BackHandler,'addEventListener');
  let tree!:Renderer.ReactTestRenderer;
  try{
    await Renderer.act(async()=>{tree=Renderer.create(<Harness initial="learn"/>);});
    expect(tree.root.findAllByType(CESDLearning)).toHaveLength(1);
    expect(getLearningInformation).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Bacoor Waste Ordinances & Policies');
    expect(tree.root.findAllByProps({accessibilityLabel:'Waste materials'})).toHaveLength(0);
    const action=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label,accessibilityRole:'button'}).find(node=>node.props.onPress)!;
    await Renderer.act(()=>action('Project ideas').props.onPress());
    expect(JSON.stringify(tree.toJSON())).toContain('Upcycling Ideas');
    await Renderer.act(()=>action('Back to Learn').props.onPress());
    expect(tree.root.findAllByType(CESDLearning)).toHaveLength(1);

    await Renderer.act(()=>action('Project ideas').props.onPress());
    const [event,handleBack]=backListener.mock.calls[backListener.mock.calls.length-1];
    expect(event).toBe('hardwareBackPress');
    await Renderer.act(()=>{expect(handleBack({type:'hardwareBackPress',timeStamp:0})).toBe(true);});
    expect(tree.root.findAllByType(CESDLearning)).toHaveLength(1);
  }finally{
    await Renderer.act(()=>tree?.unmount());
    backListener.mockRestore();
  }
});

test('Home keeps the center camera and local updates without the shortcut row',async()=>{
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<Harness initial="home"/>);});
  expect(tree.root.findAllByType(CESDLearning)).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Scan Material'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Scan History'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Collection schedule'})).toHaveLength(0);
  for(const label of ['Camera','Announcements','CESD Events']){
    expect(tree.root.findAllByProps({accessibilityLabel:label}).some(node=>typeof node.props.onPress==='function')).toBe(true);
  }
  await Renderer.act(()=>tree.unmount());
});

test('project ideas use short filter labels and retain the full material name in details',async()=>{
  const photos={finished:{url:'/finished.jpg'},steps:[{url:'/step.jpg',step_index:0}]};
  (getMaterials as jest.Mock).mockResolvedValueOnce({materials:[
    {label:'pete_bottles',title:'PETE bottles',upcycling:[{id:'planter',title:'Bottle planter',summary:'Use a bottle.',steps:['Cut the bottle.'],materials:[],photos}]},
    {label:'hdpe_containers',title:'HDPE containers',upcycling:[{id:'scoop',title:'Garden scoop',summary:'Use a container.',steps:['Cut the container.'],materials:[],photos}]},
  ]});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<Harness initial="ideas"/>);});
  const action=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!;
  for(const label of ['PETE bottles','HDPE containers']){
    const texts=action(`Filter ideas: ${label}`).findAllByType(Text);
    expect(texts.some(node=>node.props.children===label)).toBe(true);
  }
  await Renderer.act(()=>action('Filter ideas: PETE bottles').props.onPress());
  expect(action('Preview Garden scoop')).toBeUndefined();
  await Renderer.act(()=>action('Preview Bottle planter').props.onPress());
  expect(tree.root.findAllByType(Text).some(node=>node.props.children==='Material: PETE bottles (Polyethylene Terephthalate)')).toBe(true);
  await Renderer.act(()=>tree.unmount());
});
