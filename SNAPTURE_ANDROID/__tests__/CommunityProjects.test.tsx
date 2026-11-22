import React from 'react';
import Renderer from 'react-test-renderer';
import CommunityFeed,{ProjectSubmission} from '../src/CommunityProjects';
import {upcyclingRequest,type Completion} from '../src/upcyclingApi';

jest.mock('react-native-safe-area-context',()=>({SafeAreaProvider:require('react-native').View,SafeAreaView:require('react-native').View}));
jest.mock('../src/upcyclingApi',()=>({upcyclingRequest:jest.fn()}));
jest.mock('../src/UpcyclingUI',()=>({...jest.requireActual('../src/UpcyclingUI'),PrivatePhoto:()=>null}));

const summary={title:'Seed Starter Set',description:'For the garden',creator_name:'Resident',
  materials:[{name:'Bottles',quantity:3}],image_url:'/finished/'};
const post={...summary,id:3,mine:false,average_rating:null,rating_count:0,my_rating:null,steps:[{instruction:'Prepare the bottle bases',photos:['/shared/']}]};
const press=(tree:Renderer.ReactTestRenderer,label:string)=>Renderer.act(async()=>{
  const action=tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress);
  expect(action).toBeDefined();
  await action!.props.onPress();
});

test('submission previews the creator and posts only the selected evidence',async()=>{
  (upcyclingRequest as jest.Mock).mockReset()
    .mockResolvedValueOnce({post:null,preview:{...summary,steps:['Prepare the bottle bases'],
      photos:[{id:7,step_index:0,image_url:'/step/7/'},{id:8,step_index:0,image_url:'/step/8/'}]}})
    .mockResolvedValueOnce({post:{...post,mine:true}});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ProjectSubmission completion={{id:1} as Completion}/>);});
  await press(tree,'Review submission');
  expect(JSON.stringify(tree.toJSON())).toContain('Resident');
  await press(tree,'Share step 1 photo 2');
  await press(tree,'Post to Community');
  expect(upcyclingRequest).toHaveBeenLastCalledWith('completions/1/community/','POST',{step_photo_ids:[8]});
  expect(JSON.stringify(tree.toJSON())).toContain('View post');
  await Renderer.act(async()=>tree.unmount());
});

test('residents can submit a rating and see its saved average',async()=>{
  (upcyclingRequest as jest.Mock).mockReset()
    .mockResolvedValueOnce({posts:[post],next_before:null}).mockResolvedValueOnce({post})
    .mockResolvedValueOnce({post:{...post,average_rating:5,rating_count:1,my_rating:5}});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<CommunityFeed/>);});
  await press(tree,'View project: Seed Starter Set');
  await press(tree,'5 stars');
  expect(upcyclingRequest).toHaveBeenLastCalledWith('community-feed/3/rating/','POST',{score:5});
  expect(JSON.stringify(tree.toJSON())).toContain('5.0/5 (1 resident ratings)');
  await Renderer.act(async()=>tree.unmount());
});

test('the feed opens project details and expands the saved instructions',async()=>{
  (upcyclingRequest as jest.Mock).mockReset()
    .mockResolvedValueOnce({posts:[post],next_before:null}).mockResolvedValueOnce({post});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<CommunityFeed/>);});
  await press(tree,'View project: Seed Starter Set');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Prepare the bottle bases');
  await press(tree,'How I made it');
  expect(JSON.stringify(tree.toJSON())).toContain('Prepare the bottle bases');
  await Renderer.act(async()=>tree.unmount());
});
