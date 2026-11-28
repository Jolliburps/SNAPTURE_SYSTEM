import React from 'react';
import {Modal,ScrollView} from 'react-native';
import {launchImageLibrary} from 'react-native-image-picker';
import Renderer from 'react-test-renderer';
import CommunityFeed,{ProjectSubmission} from '../src/CommunityProjects';
import {upcyclingRequest,type Completion} from '../src/upcyclingApi';
import {ResidentDraftAccount} from '../src/residentDraft';

jest.mock('react-native-safe-area-context',()=>({SafeAreaProvider:require('react-native').View,SafeAreaView:require('react-native').View}));
jest.mock('../src/upcyclingApi',()=>({upcyclingRequest:jest.fn()}));
jest.mock('../src/UpcyclingUI',()=>({...jest.requireActual('../src/UpcyclingUI'),PrivatePhoto:()=>null}));

const summary={title:'Seed Starter Set',description:'For the garden',creator_name:'Resident',
  materials:[{name:'Bottles',quantity:3}],image_url:'/finished/'};
const post={...summary,id:3,mine:false,steps:[{instruction:'Prepare the bottle bases',photos:['/shared/']}]};
const press=(tree:Renderer.ReactTestRenderer,label:string)=>Renderer.act(async()=>{
  const action=tree.root.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress);
  expect(action).toBeDefined();
  await action!.props.onPress();
});

test('a failed comment stays on the phone when the resident reopens the thread',async()=>{
  const request=upcyclingRequest as jest.Mock;
  request.mockReset().mockImplementation(async (path:string,method?:string)=>{
    if(method==='POST')throw new Error('Offline');
    if(path.endsWith('/comments/'))return {comments:[],next_before:null};
    return {posts:[post],next_before:null};
  });
  let tree!:Renderer.ReactTestRenderer;
  const open=async()=>{
    await Renderer.act(async()=>{tree=Renderer.create(<ResidentDraftAccount.Provider value={90210}><CommunityFeed/></ResidentDraftAccount.Provider>);});
    await press(tree,'Comment on Seed Starter Set');
  };
  const input=()=>tree.root.findAllByProps({accessibilityLabel:'Write a comment'}).find(node=>node.props.onChangeText)!;
  await open();
  await Renderer.act(async()=>input().props.onChangeText('Will this work for herbs?'));
  await press(tree,'Post comment');
  const requestId=request.mock.calls.find(([,method])=>method==='POST')![2].request_id;
  await Renderer.act(async()=>tree.unmount());
  await open();
  expect(input().props.value).toBe('Will this work for herbs?');
  await press(tree,'Post comment');
  expect(request).toHaveBeenLastCalledWith('community-feed/3/comments/','POST',{message:'Will this work for herbs?',request_id:requestId});
  await Renderer.act(async()=>tree.unmount());
});

test('submission previews the creator and posts only the selected evidence',async()=>{
  (upcyclingRequest as jest.Mock).mockReset()
    .mockResolvedValueOnce({post:null,preview:{...summary,steps:['Prepare the bottle bases'],
      photos:[{id:7,step_index:0,image_url:'/step/7/'},{id:8,step_index:0,image_url:'/step/8/'}]}})
    .mockResolvedValueOnce({post:{...post,mine:true}});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ProjectSubmission completion={{id:1} as Completion}/>);});
  await press(tree,'Share to Community');
  expect(JSON.stringify(tree.toJSON())).toContain('Resident');
  await press(tree,'Share step 1 photo 2');
  await press(tree,'Post to Community');
  expect(upcyclingRequest).toHaveBeenCalledWith('completions/1/community/','POST',{step_photo_ids:[8]});
  expect(JSON.stringify(tree.toJSON())).toContain('View Community post');
  await Renderer.act(async()=>tree.unmount());
});

test('a checklist project can post written steps with only a finished photo',async()=>{
  (upcyclingRequest as jest.Mock).mockReset()
    .mockResolvedValueOnce({post:null,preview:{...summary,image_url:null,steps:['Prepare the bottle bases'],photos:[]}})
    .mockResolvedValueOnce({post:{...post,mine:true,steps:[{instruction:'Prepare the bottle bases',photos:[]}]}});
  (launchImageLibrary as jest.Mock).mockResolvedValueOnce({assets:[{uri:'file:///finished.jpg'}]});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<ProjectSubmission projectId={14}/>);});
  await press(tree,'Share to Community');
  const publish=()=>tree.root.findAllByProps({accessibilityLabel:'Post to Community'}).find(node=>node.props.onPress)!;
  expect(publish().props.accessibilityState.disabled).toBe(true);
  await press(tree,'Choose finished photo');
  expect(publish().props.accessibilityState.disabled).toBe(false);
  await press(tree,'Post to Community');
  expect(upcyclingRequest).toHaveBeenLastCalledWith('projects/14/community/','POST',undefined,{
    uri:'file:///finished.jpg',fields:{step_photo_ids:'[]'},
  });
  await Renderer.act(()=>tree.unmount());
});

test('the project details back bar stays outside the scroll view and returns to the existing feed',async()=>{
  const older={...post,id:2,title:'Paper basket'};
  const request=upcyclingRequest as jest.Mock;
  request.mockReset()
    .mockResolvedValueOnce({posts:[post],next_before:3})
    .mockResolvedValueOnce({posts:[older],next_before:null})
    .mockResolvedValueOnce({post})
    .mockResolvedValueOnce({post});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<CommunityFeed/>);});
  await press(tree,'Load more projects');
  const olderCard=tree.root.findAllByProps({accessibilityLabel:'Open post: Paper basket, by Resident'}).find(node=>node.props.onPress);
  await press(tree,'Open post: Seed Starter Set, by Resident');
  const modal=tree.root.findByType(Modal);
  expect(modal.findByType(ScrollView).findAllByProps({accessibilityLabel:'Back to Community'})).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain('Prepare the bottle bases');
  await press(tree,'How I made it');
  expect(JSON.stringify(tree.toJSON())).toContain('Prepare the bottle bases');
  await press(tree,'Back to Community');
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Open post: Paper basket, by Resident'}).find(node=>node.props.onPress)).toBe(olderCard);

  await press(tree,'Open post: Seed Starter Set, by Resident');
  await Renderer.act(()=>tree.root.findByType(Modal).props.onRequestClose());
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(request.mock.calls.filter(([path])=>path==='community-feed/')).toHaveLength(1);
  await Renderer.act(async()=>tree.unmount());
});

test('opened posts load the comments sheet on demand and keep a draft after dismissal',async()=>{
  const request=upcyclingRequest as jest.Mock;
  request.mockReset()
    .mockResolvedValueOnce({posts:[post],next_before:null})
    .mockResolvedValueOnce({post})
    .mockResolvedValueOnce({comments:[],next_before:null});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<CommunityFeed/>);});
  await press(tree,'Open post: Seed Starter Set, by Resident');
  expect(request).toHaveBeenCalledTimes(2);

  const modal=tree.root.findByType(Modal);
  const action=(label:string)=>modal.findAllByProps({accessibilityLabel:label})
    .find(node=>node.props.onPress && node.props.accessibilityState)!;
  const input=()=>modal.findAllByProps({accessibilityLabel:'Write a comment'}).find(node=>node.props.onChangeText)!;
  await Renderer.act(async()=>action('Comment on Seed Starter Set').props.onPress());
  expect(request).toHaveBeenLastCalledWith('community-feed/3/comments/');
  expect(modal.findAllByType(ScrollView).every(scroll=>scroll.findAllByProps({accessibilityLabel:'Write a comment'}).length===0)).toBe(true);
  await Renderer.act(async()=>input().props.onChangeText('What size bottle did you use?'));
  await press(tree,'Close comments');
  expect(tree.root.findByType(Modal)).toBe(modal);
  await Renderer.act(async()=>action('How I made it').props.onPress());
  expect(action('How I made it').props.accessibilityState.expanded).toBe(true);
  await Renderer.act(async()=>action('Comment on Seed Starter Set').props.onPress());
  expect(input().props.value).toBe('What size bottle did you use?');
  expect(request).toHaveBeenCalledTimes(3);
  await Renderer.act(async()=>tree.unmount());
});

test('rating an opened post shows the selection and confirms the saved rating',async()=>{
  const first={...post,rating:{average:null,count:0,mine:null}};
  (upcyclingRequest as jest.Mock).mockReset()
    .mockResolvedValueOnce({posts:[first],next_before:null})
    .mockResolvedValueOnce({post:first})
    .mockResolvedValueOnce({rating:{average:4,count:1,mine:4}});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<CommunityFeed/>);});
  await press(tree,'Open post: Seed Starter Set, by Resident');
  const modal=tree.root.findByType(Modal);
  const action=(label:string)=>modal.findAllByProps({accessibilityLabel:label}).find(node=>node.props.onPress)!;
  await Renderer.act(()=>action('Rate project: Seed Starter Set').props.onPress());
  await press(tree,'4 stars out of 5');
  expect(JSON.stringify(tree.toJSON())).toContain('Selected: 4 out of 5');
  await press(tree,'Save rating');
  expect(upcyclingRequest).toHaveBeenLastCalledWith('community-feed/3/rating/','PUT',{stars:4});
  expect(JSON.stringify(tree.toJSON())).toContain('Rating saved · 4 out of 5');
  await press(tree,'Done');
  expect(modal.findAllByProps({accessibilityLabel:'Save rating'})).toHaveLength(0);
  await Renderer.act(()=>tree.unmount());
});

test('the feed comment action opens a sheet over the feed and closes in one step',async()=>{
  const rating={average:4,count:1,mine:null};
  const request=upcyclingRequest as jest.Mock;
  request.mockReset()
    .mockResolvedValueOnce({posts:[{...post,rating}],next_before:null})
    .mockResolvedValueOnce({rating:{average:4.5,count:2,mine:5}})
    .mockResolvedValueOnce({comments:[],next_before:null})
    .mockResolvedValueOnce({comment:{id:17,author_name:'Resident',message:'Nice work!',created_at:'2026-11-23T00:00:00Z',mine:true}});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<CommunityFeed/>);});
  expect(upcyclingRequest).toHaveBeenCalledTimes(1);

  await press(tree,'Rate project: Seed Starter Set');
  await press(tree,'5 stars out of 5');
  await press(tree,'Save rating');
  expect(upcyclingRequest).toHaveBeenLastCalledWith('community-feed/3/rating/','PUT',{stars:5});
  expect(JSON.stringify(tree.toJSON())).toContain('4.5 out of 5 (2 ratings)');

  const feedPost=tree.root.findAllByProps({accessibilityLabel:'Open post: Seed Starter Set, by Resident'}).find(node=>node.props.onPress);
  await press(tree,'Comment on Seed Starter Set');
  const comments=tree.root.findByType(Modal);
  expect(comments.props.transparent).toBe(true);
  expect(comments.findAllByProps({accessibilityLabel:'How I made it'})).toHaveLength(0);
  expect(comments.findAll(node => Array.isArray(node.props.edges) && node.props.edges.includes('bottom'))
    .some(node => node.findAllByProps({accessibilityLabel:'Post comment'}).length > 0)).toBe(true);
  expect(request).toHaveBeenCalledTimes(3);
  expect(upcyclingRequest).toHaveBeenLastCalledWith('community-feed/3/comments/');
  const input=comments.findAllByProps({accessibilityLabel:'Write a comment'}).find(node=>node.props.onChangeText)!;
  await Renderer.act(async()=>{input.props.onChangeText('Nice work!');});
  await press(tree,'Post comment');
  expect(upcyclingRequest).toHaveBeenLastCalledWith('community-feed/3/comments/','POST',{
    message:'Nice work!',request_id:expect.any(String),
  });
  expect(JSON.stringify(tree.toJSON())).toContain('Nice work!');
  await Renderer.act(()=>comments.props.onRequestClose());
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Write a comment'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Open post: Seed Starter Set, by Resident'}).find(node=>node.props.onPress)).toBe(feedPost);
  await Renderer.act(async()=>tree.unmount());
});
