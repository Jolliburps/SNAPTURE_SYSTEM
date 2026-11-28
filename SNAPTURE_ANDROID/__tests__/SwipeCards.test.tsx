import React from 'react';
import {AccessibilityInfo} from 'react-native';
import Renderer from 'react-test-renderer';
import {MotionProvider} from '../src/motion';
import SwipeCards from '../src/SwipeCards';

test.each([false,true])('automatic examples respect reduced motion (%s) and manual navigation',async reduced=>{
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(reduced);
  let tree:Renderer.ReactTestRenderer|undefined;
  try{
    const cards=['first','second','third'].map(key=>({key,render:()=>null}));
    await Renderer.act(async()=>{
      tree=Renderer.create(<MotionProvider><SwipeCards name="example" cards={cards} autoAdvance/></MotionProvider>);
    });
    const viewport=tree!.root.findByProps({testID:'example-viewport'});
    const dot=(page:number)=>tree!.root.findAllByProps({accessibilityLabel:`Go to example page ${page}`}).find(node=>node.props.onPress)!;
    Renderer.act(()=>viewport.props.onLayout({nativeEvent:{layout:{width:300}}}));
    Renderer.act(()=>{jest.advanceTimersByTime(4500);});
    expect(dot(reduced?1:2).props.accessibilityState.selected).toBe(true);
    if(!reduced){
      Renderer.act(()=>{jest.advanceTimersByTime(4500);});
      expect(dot(3).props.accessibilityState.selected).toBe(true);
      expect(JSON.stringify(tree!.toJSON())).not.toContain('Replay examples');
      Renderer.act(()=>{jest.advanceTimersByTime(4500);});
      expect(dot(1).props.accessibilityState.selected).toBe(true);
    }
    Renderer.act(()=>dot(1).props.onPress());
    Renderer.act(()=>{jest.advanceTimersByTime(9000);});
    expect(dot(1).props.accessibilityState.selected).toBe(true);
  }finally{
    Renderer.act(()=>tree?.unmount());
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
});
