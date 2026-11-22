import React from 'react';
import Renderer from 'react-test-renderer';
import {Image} from 'react-native';
import MaterialConditionGuide from '../src/MaterialConditionGuide';
import type {MaterialGuide} from '../src/api';

test.each(['pete_bottles','hdpe_containers','cardboard','paper','fabric_scraps','coconut_shells','dry_untreated_wood_scraps'])('%s shows a distinct photo for each of its three examples',async(label)=>{
  let tree!:Renderer.ReactTestRenderer;
  const examples=['First example','Second example','Third example'];
  await Renderer.act(()=>{tree=Renderer.create(<MaterialConditionGuide guide={{label,title:label,examples} as MaterialGuide}/>);});
  const sources=new Set();
  for(const [index,example] of examples.entries()){
    const indicator=tree.root.findAllByProps({accessibilityLabel:`Go to waste example page ${index+1}`})
      .find(node=>typeof node.props.onPress==='function')!;
    await Renderer.act(()=>indicator.props.onPress());
    expect(indicator.props.accessibilityState.selected).toBe(true);
    const photo=tree.root.findAllByType(Image).find(node=>node.props.accessibilityLabel===example);
    expect(photo).toBeDefined();
    sources.add(photo?.props.source);
  }
  expect(sources.size).toBe(3);
  const json=JSON.stringify(tree.toJSON());
  for(const text of ['Common examples','Condition requirements','Preparation','AI confidence is not an upcycling eligibility percentage'])expect(json).toContain(text);
  expect(json).not.toContain('Recycling guidance');expect(json).not.toContain('Disposal guidance');
  await Renderer.act(()=>tree.unmount());
});
