import React from 'react';
import Renderer from 'react-test-renderer';
import ScanResult from '../src/ScanResult';
import {upcyclingRequest,getSuggestions,getVisual,saveRecommendations,startSuitable} from '../src/upcyclingApi';
import {ProjectFlowContext} from '../src/ProjectFlowContext';
import type {Prediction} from '../src/api';
jest.mock('../src/upcyclingApi',()=>({upcyclingRequest:jest.fn(),getSuggestions:jest.fn(),getVisual:jest.fn(),saveRecommendations:jest.fn(),startSuitable:jest.fn()}));
test.each(['hazardous','unsupported','supported'])('saved %s result does not regenerate recommendations',async kind=>{
  (upcyclingRequest as jest.Mock).mockResolvedValue({snapshot:{classification:{kind,reason:'Saved classification'},prediction:{id:1,decision:kind==='supported'?'paper':'unknown_unsupported',title:'Saved material',created_at:'2026-11-20T00:00:00Z'},object:'Saved object',photos:[],visual:{observations:[],views:[],facts:{}},suggestions:{items:[],message:'Saved message',facts:{}}}});
  let tree!:Renderer.ReactTestRenderer;await Renderer.act(async()=>{tree=Renderer.create(<ScanResult prediction={{id:1} as Prediction} historical onBack={jest.fn()} onRetry={jest.fn()}/>);});
  const output=JSON.stringify(tree.toJSON());
  if(kind==='hazardous'){expect(output).toContain('HAZARDOUS WASTE');expect(output).toContain('not eligible for upcycling');expect(output).not.toContain('Projects for this item');}
  if(kind==='unsupported'){expect(output).toContain('Photo Needs Review');expect(output).not.toContain('Projects for this item');}
  if(kind==='supported')expect(output).toContain('Projects for this item');
  expect(getSuggestions).not.toHaveBeenCalled();await Renderer.act(async()=>tree.unmount());
});

test('a saved inspection can check the current catalog and start a ready project',async()=>{
  const prediction={id:58,decision:'pete_bottles',created_at:'2026-11-20T00:00:00Z'} as Prediction;
  const visual={scan_details:{condition_policy:'inspection-first-v1',inspection_report:'none_seen',quantity:1,approximate_size:'7 L'},
    workflow:{inspection_confirmed:true,usable_quantity:1},primary:{status:'not_assessed'},observations:[],conflicts:[],views:[],facts:{}};
  const ready={id:'pete_planter',title:'Self-watering planter',status:'suitable',can_start:true,missing_information:[],requirements:{},steps:[]};
  const pending={...ready,id:'pete_organizer',title:'Desk organizer',status:'needs_information',can_start:false,requires_project_review:true,steps:[]};
  (upcyclingRequest as jest.Mock).mockResolvedValue({snapshot:{classification:{kind:'supported'},prediction,photos:[],visual,suggestions:{items:[],facts:{}}}});
  (getSuggestions as jest.Mock).mockClear().mockResolvedValue({items:[ready,pending],facts:{},verdict:{code:'suitable'}});
  (getVisual as jest.Mock).mockResolvedValue({assessment:visual});
  const project={id:12};
  (startSuitable as jest.Mock).mockResolvedValue({project});
  const openProject=jest.fn();
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ProjectFlowContext.Provider value={openProject}>
    <ScanResult prediction={prediction} historical onBack={jest.fn()} onRetry={jest.fn()}/>
  </ProjectFlowContext.Provider>);});
  const action=(name:string)=>tree.root.findAllByProps({accessibilityLabel:name}).find(node=>node.props.onPress);
  expect(getSuggestions).not.toHaveBeenCalled();
  await Renderer.act(async()=>action('Check current project matches')!.props.onPress());
  expect(getSuggestions).toHaveBeenCalledWith(58,'',false);
  expect(action('Start Desk organizer')).toBeUndefined();
  await Renderer.act(async()=>action('View project: Self-watering planter')!.props.onPress());
  expect(action('Start Self-watering planter')?.props.disabled).toBe(false);
  await Renderer.act(async()=>action('Start Self-watering planter')!.props.onPress());
  expect(startSuitable).toHaveBeenCalledWith(58,'pete_planter',false);
  expect(openProject).toHaveBeenCalledWith(project);
  await Renderer.act(async()=>tree.unmount());
});

test('the six-side verdict distinguishes disposal guidance from a material retake',async()=>{
  const prediction={id:58,decision:'unknown_unsupported',recognition:{status:'unsupported'}} as Prediction;
  (upcyclingRequest as jest.Mock).mockResolvedValue({snapshot:{
    classification:{kind:'disposal',reason:'Outside the catalog.',next_action:'Ask your barangay how to sort it.'},
    prediction,photos:[],visual:{scan_details:{capture_mode:'all-sides-v1'}},suggestions:{items:[]},
  }});
  (getSuggestions as jest.Mock).mockClear();
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ScanResult prediction={prediction} onBack={jest.fn()} onRetry={jest.fn()}/>);});
  expect(JSON.stringify(tree.toJSON())).toContain('For disposal or recycling');
  expect(JSON.stringify(tree.toJSON())).toContain('Ask your barangay how to sort it.');
  expect(getSuggestions).not.toHaveBeenCalled();
  await Renderer.act(async()=>tree.unmount());
});

test('save for later waits for persistence before opening My Projects',async()=>{
  const prediction={id:59,decision:'paper'} as Prediction;
  const visual={scan_details:{condition_policy:'visible-inspection-v2',capture_mode:'material-guided-v1',inspection_report:'none_seen'},
    primary:{status:'unavailable'},views:[],observations:[],facts:{}};
  const suggestions={items:[{id:'paper_gift_wrap',title:'Gift wrapping',steps:[],requirements:{},missing_information:[]}],facts:{},verdict:{code:'suitable'}};
  (upcyclingRequest as jest.Mock).mockResolvedValue({snapshot:{classification:{kind:'supported'},prediction,photos:[],visual,suggestions}});
  (getSuggestions as jest.Mock).mockResolvedValue(suggestions);
  (getVisual as jest.Mock).mockResolvedValue({assessment:visual});
  let complete!:()=>void;
  (saveRecommendations as jest.Mock).mockReturnValue(new Promise<void>(resolve=>{complete=resolve;}));
  let tree!:Renderer.ReactTestRenderer;
  const onSaved=jest.fn();
  await Renderer.act(async()=>{tree=Renderer.create(<ScanResult prediction={prediction} onBack={jest.fn()} onRetry={jest.fn()} onSaved={onSaved}/>);});
  await Renderer.act(async()=>{tree.root.findAllByProps({accessibilityLabel:'Save for later'}).find(node=>node.props.onPress)!.props.onPress();});
  expect(saveRecommendations).toHaveBeenCalledWith(59);
  expect(onSaved).not.toHaveBeenCalled();
  await Renderer.act(async()=>complete());
  expect(onSaved).toHaveBeenCalledTimes(1);
  await Renderer.act(()=>tree.unmount());
});

test('a submitted close-up returns guidance without repeating the condition question',async()=>{
  const prediction={id:60,decision:'paper'} as Prediction;
  const decision={code:'condition_review',title:'Keep it aside',reason:'The close-up did not show enough to recommend upcycling.',
    next_action:'Keep the item separate. You can rescan with a clear close-up in good light.'};
  const visual={scan_details:{condition_policy:'visible-inspection-v2',capture_mode:'material-guided-v1',
    inspection_report:'concern_photo',mode:'single',quantity:1,approximate_size:'A4'},
  primary:{status:'unavailable'},views:[],observations:[],facts:{},verdict:decision};
  const suggestions={items:[],facts:{},verdict:decision};
  (upcyclingRequest as jest.Mock).mockResolvedValue({snapshot:{classification:{kind:'supported'},prediction,photos:[],visual,suggestions}});
  (getSuggestions as jest.Mock).mockResolvedValue(suggestions);
  (getVisual as jest.Mock).mockResolvedValue({assessment:visual});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ScanResult prediction={prediction} onBack={jest.fn()} onRetry={jest.fn()}/>);});
  const output=JSON.stringify(tree.toJSON());
  expect(output).toContain('Keep it aside');
  expect(output).not.toContain('Known dirt or cooking oil');
  expect(output).not.toContain('Suspected mold or chemicals');
  await Renderer.act(()=>tree.unmount());
});

test.each([
  [{status:'needs_review'}, 'Photo Needs Review','Retake scan'],
  [{status:'unsupported'}, 'Out of Scope','Scan another item'],
  [{status:'needs_review',unavailable:true}, 'Material Check Unavailable','Scan another item'],
] as const)('unconfirmed scan results show the matching heading and next action (%s)',async (recognition,title,action)=>{
  (upcyclingRequest as jest.Mock).mockResolvedValue({snapshot:null});
  (getSuggestions as jest.Mock).mockResolvedValue({items:[],facts:{},message:'No matching project.'});
  (getVisual as jest.Mock).mockResolvedValue({assessment:{primary:{status:'unavailable'},observations:[],conflicts:[],views:[],facts:{}}});
  const retry=jest.fn();
  let tree!:Renderer.ReactTestRenderer;
  const prediction={id:1,decision:'unknown_unsupported',recognition:{...recognition,suggested_label:null,reason:''}} as Prediction;
  await Renderer.act(async()=>{tree=Renderer.create(<ScanResult prediction={prediction} onBack={jest.fn()} onRetry={retry}/>);});
  expect(JSON.stringify(tree.toJSON())).toContain(title);
  await Renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:action}).find(node=>node.props.onPress)!.props.onPress());
  expect(retry).toHaveBeenCalledTimes(1);
  await Renderer.act(()=>tree.unmount());
});
