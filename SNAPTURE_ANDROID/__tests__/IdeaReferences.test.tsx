import React from 'react';
import Renderer from 'react-test-renderer';
import { MainExperience } from '../src/MainExperience';
import IdeaDetails from '../src/IdeaDetails';
import MaterialIdeaReferences from '../src/MaterialIdeaReferences';
import { getMaterials, type IdeaReference } from '../src/api';

jest.mock('../src/localUpdates',()=>({getLocalUpdates:jest.fn().mockResolvedValue([])}));
jest.mock('../src/api',()=>({...jest.requireActual('../src/api'),getMaterials:jest.fn(),getPredictionOverview:jest.fn().mockResolvedValue({predictions:[],total_count:0}),listProjects:jest.fn().mockResolvedValue([]),listSavedPredictions:jest.fn().mockResolvedValue([])}));
const reference:IdeaReference={id:'reference:paper:v1',title:'Paper gift wrapping',summary:'Reuse a sheet for a non-food gift.',materials:['Clean paper'],steps:['Fold the paper.'],safety_note:'No contaminated material or food contact.',status:'source_checked',can_start:false,source:'Named public source',review_note:'Not CESD approval.',conditions:['Condition: Clean and dry']};
const pending:IdeaReference={...reference,id:'pending:wood',title:'Wood reuse ideas',status:'awaiting_review',materials:[],steps:[],source:'',conditions:[],summary:'Construction methods await review.'};
const photoReference:IdeaReference={...reference,photos:{
  version:'v1',source_id:'PAPER-001',source_url:'https://example.com/paper',credit:'Paper artist',photo_rights:'',
  finished:{url:'/api/tutorial-assets/finish.jpg',source_stage:'finished',photo_status:'reference'},
  steps:[{url:'/api/tutorial-assets/fold.jpg',source_stage:1,step_index:0,photo_status:'reference'}],
}};
function button(tree:Renderer.ReactTestRenderer,label:string){return tree.root.findAllByProps({accessibilityLabel:label}).find(node=>typeof node.props.onPress==='function')!;}

test('read-only source references display steps and provenance without a Start action',async()=>{
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<MaterialIdeaReferences ideas={[photoReference]} material="Paper" label="paper" showThumbnails/>);});
  expect(JSON.stringify(tree.toJSON())).toContain('General reference · not expert-approved');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Fold the paper.');
  expect(tree.root.findAllByProps({accessibilityLabel:'Paper gift wrapping: finished product'}).length).toBeGreaterThan(0);
  await Renderer.act(()=>button(tree,'Read idea: Paper gift wrapping').props.onPress());
  const text=JSON.stringify(tree.toJSON());
  expect(text).toContain('Fold the paper.');expect(text).not.toContain('Named public source');expect(text).toContain('No contaminated material');
  expect(tree.root.findAll(node=>node.props.accessibilityLabel==='Start project')).toHaveLength(0);
  await Renderer.act(()=>tree.unmount());
});

test('pending concepts never show supplied steps even if a malformed response contains them',async()=>{
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<IdeaDetails idea={{...pending,steps:['UNREVIEWED CUTTING STEP'],material:'Wood',guideLabel:'dry_untreated_wood_scraps'}}/>);});
  expect(JSON.stringify(tree.toJSON())).toContain('Awaiting review');
  expect(JSON.stringify(tree.toJSON())).not.toContain('UNREVIEWED CUTTING STEP');
  expect(JSON.stringify(tree.toJSON())).toContain('Do not begin this concept');
  await Renderer.act(()=>tree.unmount());
});

test('Waste photo guides keep the safety note visible and show one step at a time on demand',async()=>{
  const photos=photoReference.photos!;
  const idea={...photoReference,steps:['Fold the paper.','Close the gift wrap.'],photos:{
    ...photos,steps:[...photos.steps,{...photos.steps[0],url:'/api/tutorial-assets/close.jpg',step_index:1}],
  }};
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<MaterialIdeaReferences ideas={[idea]} material="Paper" label="paper" showThumbnails compactDetails/>);});
  const screen=()=>JSON.stringify(tree.toJSON());
  await Renderer.act(()=>button(tree,'Read idea: Paper gift wrapping').props.onPress());
  expect(screen()).toContain('No contaminated material');
  expect(screen()).toContain('Paper gift wrapping: finished product');
  expect(screen()).not.toContain('Fold the paper.');
  await Renderer.act(()=>button(tree,'Materials and checks').props.onPress());
  expect(screen()).toContain('Clean paper');
  await Renderer.act(()=>button(tree,'View steps').props.onPress());
  expect(screen()).toContain('Fold the paper.');
  expect(screen()).not.toContain('Close the gift wrap.');
  await Renderer.act(()=>button(tree,'Next step').props.onPress());
  expect(screen()).toContain('Close the gift wrap.');
  expect(screen()).not.toContain('Fold the paper.');
  await Renderer.act(()=>tree.unmount());
});

test('Waste cards use a short example and open the selected material guide',async()=>{
  (getMaterials as jest.Mock).mockResolvedValue({materials:[
    {label:'paper',title:'Paper',examples:['Notebook sheet','Scrap sheet'],description:'Long material description',upcycling:[]},
  ]});
  const onCategory=jest.fn();
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<MainExperience screen="waste" navigate={jest.fn()} user={null} onUserChange={jest.fn()} onCategory={onCategory} onLogout={jest.fn()}/>);});
  expect(JSON.stringify(tree.toJSON())).toContain('Notebook sheet');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Long material description');
  await Renderer.act(()=>button(tree,'Open guide for Paper sheets and scraps').props.onPress());
  expect(onCategory).toHaveBeenCalledWith('paper');
  await Renderer.act(()=>tree.unmount());
});
