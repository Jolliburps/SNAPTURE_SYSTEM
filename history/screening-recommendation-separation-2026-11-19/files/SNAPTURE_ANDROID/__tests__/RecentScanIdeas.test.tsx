import React from 'react';
import Renderer from 'react-test-renderer';
import {savedScanIdeas} from '../src/savedScanIdeas';
import ScanUpcyclingIdeas from '../src/ScanUpcyclingIdeas';
import type {Prediction} from '../src/api';

const gift={id:'paper_gift_wrap',title:'Gift wrapping',summary:'Local description',materials:['Paper'],steps:['Local step']};
const paper={id:72,decision:'paper',condition:'Clean and dry',answers:{contamination:'None known',moisture:'Dry'},
  assessment:{material:{label:'paper',status:'user_selected'}},upcycling_ideas:[gift],recommendation_choices:[gift]} as unknown as Prediction;
test('eligible history keeps original content and removes duplicate choices',()=>{
  expect(savedScanIdeas(paper)).toEqual([gift]);expect(savedScanIdeas(paper)[0]).toBe(gift);
});
test.each(['Needs cleaning','Not sure','Damaged or cracked','Moldy or contaminated'])('history hides ideas for %s',condition=>{
  expect(savedScanIdeas({...paper,condition})).toEqual([]);
});
test('history rejects uncertain, wet and chemical-contact items and filters torn paper',()=>{
  expect(savedScanIdeas({...paper,answers:{moisture:'Wet'}})).toEqual([]);
  expect(savedScanIdeas({...paper,previous_contents:'Chemical or cleaning product'})).toEqual([]);
  expect(savedScanIdeas({...paper,assessment:{...paper.assessment!,material:{...paper.assessment!.material,status:'needs_confirmation'}}})).toEqual([]);
  const craft={...gift,id:'paper_craft'};
  expect(savedScanIdeas({...paper,condition:'Torn or crumpled, clean and dry',upcycling_ideas:[gift,craft]})).toEqual([craft]);
});
test('choosing an eligible recent-scan idea uses that scan ID after fit confirmation',async()=>{
  const open=jest.fn().mockResolvedValue(undefined);let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<ScanUpcyclingIdeas prediction={{...paper,upcycling_ideas:savedScanIdeas(paper)}} onOpenGuide={open}/>);});
  const press=async(label:string)=>Renderer.act(async()=>{await tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!.props.onPress();});
  await press('Choose task: Gift wrapping');expect(open).not.toHaveBeenCalled();
  await press('Confirm project fit');expect(open).toHaveBeenCalledWith(expect.objectContaining({id:72}),'paper_gift_wrap');
  await Renderer.act(()=>tree.unmount());
});
