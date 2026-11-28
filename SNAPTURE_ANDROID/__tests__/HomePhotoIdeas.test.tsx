import React from 'react';
import Renderer from 'react-test-renderer';
import {Image} from 'react-native';
import MaterialIdeaReferences from '../src/MaterialIdeaReferences';
import type {IdeaReference} from '../src/api';

const bowl:IdeaReference={id:'coconut_bowl',title:'Decorative bowl',summary:'Use a prepared shell.',materials:['Shell'],steps:['Clean.','Smooth.','Use.'],status:'educational',can_start:false,source:'https://example.com/bowl',review_note:'Not expert approved.',conditions:[],
  photos:{version:'v1',source_id:'COCO-004',source_url:'https://example.com/bowl',credit:'Creator',photo_rights:'Not verified for app reuse',finished:{url:'/api/tutorial-assets/bowl.jpg',source_stage:'finished',photo_status:'reference'},steps:[{url:null,source_stage:4,step_index:0,photo_status:'Dedicated process photo needed'}]}};
const scoop:IdeaReference={...bowl,id:'hdpe_scoop',title:'Garden scoop',photos:{...bowl.photos!,finished:{...bowl.photos!.finished,url:'/api/tutorial-assets/scoop.jpg'},steps:[{url:'/api/tutorial-assets/cut.jpg',source_stage:3,step_index:0,photo_status:'reference'}]}};
const complete = {...scoop, steps:['Cut.'], photos:{...scoop.photos!,source_id:'HDPE-004'}};
const advanced = {...complete,id:'tutorial:WOOD-001:v1',title:'Wooden pencil holder',photos:{...complete.photos,source_id:'WOOD-001'}};
test('Waste photo guides hide text-only concepts, incomplete guides, and the advanced wood project',async()=>{
  const pending:IdeaReference={...bowl,id:'pending:pete',title:'PET concept',status:'awaiting_review',steps:[],photos:undefined};
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<MaterialIdeaReferences ideas={[pending,bowl,complete,advanced]}
    material="Household material" label="hdpe_containers" showThumbnails compactDetails/>);});
  const screen=JSON.stringify(tree.toJSON());
  expect(screen).not.toContain('PET concept');
  expect(screen).not.toContain('Decorative bowl');
  expect(screen).not.toContain('Wooden pencil holder');
  expect(tree.root.findAllByType(Image).map(image=>image.props.accessibilityLabel)).toEqual(['Garden scoop: finished product']);
  await Renderer.act(()=>tree.unmount());
});

test('complete Waste photo guides show maker credits and no tracked Start action',async()=>{
  const tutorial={...complete,id:'tutorial:PET-003:v1',title:'Self-watering bottle planter'};
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<MaterialIdeaReferences ideas={[tutorial]}
    material="PET bottle" label="pete_bottles" showThumbnails compactDetails/>);});
  const card=tree.root.findAllByProps({accessibilityLabel:'Read idea: Self-watering bottle planter'}).find(node=>node.props.onPress)!;
  await Renderer.act(()=>card.props.onPress());
  const screen=JSON.stringify(tree.toJSON());
  expect(screen).toContain('Creator');
  expect(screen).not.toContain('https://example.com/bowl');
  expect(tree.root.findAllByProps({accessibilityLabel:'Start project'})).toHaveLength(0);
  await Renderer.act(()=>tree.unmount());
});
