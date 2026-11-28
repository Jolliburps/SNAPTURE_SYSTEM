import React from 'react';
import Renderer from 'react-test-renderer';
import AppOverview from '../src/AppOverview';

test('Start is available only on the third overview page',async()=>{
  const finish=jest.fn().mockResolvedValue(undefined);
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<AppOverview onFinish={finish}/>);});
  const press=(label:string)=>Renderer.act(async()=>{
    const action=tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress);
    await action!.props.onPress();
  });
  expect(JSON.stringify(tree.toJSON())).toContain('Scan a household item');
  expect(tree.root.findAllByProps({accessibilityLabel:'Start'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Next'})).toHaveLength(0);
  await press('Go to overview page 2');
  expect(JSON.stringify(tree.toJSON())).toContain('Know what to do next');
  expect(tree.root.findAllByProps({accessibilityLabel:'Start'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Next'})).toHaveLength(0);
  await press('Go to overview page 3');
  expect(JSON.stringify(tree.toJSON())).toContain('Make something useful');
  await press('Start');
  expect(finish).toHaveBeenCalledTimes(1);
  await Renderer.act(async()=>tree.unmount());
});

test('a swipe selects the final page and its matching action',async()=>{
  const finish=jest.fn().mockResolvedValue(undefined);
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<AppOverview onFinish={finish}/>);});
  const viewport=tree.root.findAllByProps({testID:'overview-viewport'}).find(node=>node.props.onLayout)!;
  await Renderer.act(()=>viewport.props.onLayout({nativeEvent:{layout:{width:360}}}));
  const pager=tree.root.findAllByProps({testID:'overview-pager'}).find(node=>node.props.onMomentumScrollEnd)!;
  await Renderer.act(()=>pager.props.onMomentumScrollEnd({nativeEvent:{contentOffset:{x:720}}}));
  const indicator=tree.root.findAllByProps({accessibilityLabel:'Go to overview page 3'}).find(node=>node.props.onPress)!;
  expect(indicator.props.accessibilityState.selected).toBe(true);
  expect(tree.root.findAllByProps({accessibilityLabel:'Start'}).length).toBeGreaterThan(0);
  expect(finish).not.toHaveBeenCalled();
  await Renderer.act(async()=>tree.unmount());
});
