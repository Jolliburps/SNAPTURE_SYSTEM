import React,{useEffect,useRef,useState} from 'react';
import {Alert,Modal,ScrollView,View} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import Text from './PublicText';
import {Action,Chip,PrivatePhoto,ScreenHeader,u} from './UpcyclingUI';
import {upcyclingRequest,type Completion} from './upcyclingApi';
import {ScreenTransition} from './motion';

type ProjectContent={title:string;description:string;creator_name:string;materials:Completion['materials'];image_url:string};
type Post=ProjectContent & {id:number;mine:boolean;steps:Array<{instruction:string;photos:string[]}>;average_rating:number|null;rating_count:number;my_rating:number|null};
type Preview=ProjectContent & {steps:string[];photos:Array<{id:number;step_index:number;image_url:string}>};
type Submission={post:Post} | {post:null;preview:Preview};
type Page={posts:Post[];next_before:number|null};

function ProjectSummary({project}:{project:ProjectContent}){
  return <><Text accessibilityRole="header" style={u.heading}>{project.title}</Text>
    <Text style={u.body}>By {project.creator_name}</Text>
    <PrivatePhoto path={project.image_url} label={`Finished product for ${project.title}`}/>
    {project.description?<Text style={u.body}>{project.description}</Text>:null}</>;
}

function Materials({materials}:{materials:Completion['materials']}){
  return <><Text style={u.fieldLabel}>Materials used</Text>
    {materials.map((material,i)=><Text key={i} style={u.body}>{material.quantity} × {material.name}</Text>)}</>;
}

function PostDetails({post,onUnpublish,busy,onRate}:{post:Post;onUnpublish:()=>void;busy:boolean;onRate?:(score:number)=>void}){
  const [expanded,setExpanded]=useState(false);
  return <View style={u.card}><ProjectSummary project={post}/>
    <Text style={u.body}>{post.rating_count?`${post.average_rating?.toFixed(1)}/5 (${post.rating_count} resident ratings)`:'No resident ratings yet.'}</Text>
    {!post.mine && onRate?<View style={u.section}><Text style={u.fieldLabel}>Your rating</Text><View style={u.row}>{[1,2,3,4,5].map(score=><Chip key={score} title={`${score} star${score===1?'':'s'}`} selected={post.my_rating===score} disabled={busy} onPress={()=>onRate(score)}/>)}</View></View>:null}
    <Materials materials={post.materials}/>
    <Action title="How I made it" expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>
    {expanded?post.steps.map((step,index)=><View key={index} style={u.section}>
      <Text style={u.body}>{index+1}. {step.instruction}</Text>
      {step.photos.map(path=><PrivatePhoto key={path} path={path} label={`Shared photo for step ${index+1}`}/>)}
    </View>):null}
    {post.mine?<Action title="Unpublish" variant="danger" disabled={busy} onPress={onUnpublish}/>:null}
  </View>;
}

function confirmUnpublish(action:()=>void){
  Alert.alert('Unpublish this project?','Your saved creation will stay in My Projects.',[
    {text:'Cancel',style:'cancel'},{text:'Unpublish',style:'destructive',onPress:action},
  ]);
}

function useCommunityRequest(){
  const lock=useRef(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const run=async(work:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;
    setBusy(true);
    setError('');
    try{await work();}
    catch(reason){setError(reason instanceof Error?reason.message:'Something went wrong. Try again.');}
    finally{lock.current=false;setBusy(false);}
  };
  return {run,busy,error};
}

export function ProjectSubmission({completion}:{completion:Completion}){
  const [open,setOpen]=useState(false);
  const [data,setData]=useState<Submission|null>(null);
  const [selected,setSelected]=useState<number[]>([]);
  const {run,busy,error}=useCommunityRequest();
  const path=`completions/${completion.id}/community/`;
  const load=async()=>{setData(await upcyclingRequest<Submission>(path));setSelected([]);};
  return <>
    <Action title={(data?data.post:completion.community_post_id)?'View post':'Review submission'} disabled={busy} onPress={()=>{
      setOpen(true);void run(load);
    }}/>
    <Modal visible={open} animationType="slide" onRequestClose={()=>{if(!busy)setOpen(false);}}>
      <SafeAreaProvider><SafeAreaView style={u.safeArea}>
        <ScrollView contentContainerStyle={u.page}>
          <ScreenHeader backLabel="Back to my project" disabled={busy} onBack={()=>setOpen(false)}/>
          <Text accessibilityRole="header" style={u.title}>{data?.post?'Community post':'Review submission'}</Text>
          {busy?<Text accessibilityLiveRegion="polite" style={u.body}>Please wait…</Text>:null}
          {error?<><Text accessibilityRole="alert" style={u.error}>{error}</Text><Action title="Refresh submission" disabled={busy} onPress={()=>{void run(load);}}/></>:null}
          {data?.post?<PostDetails key={data.post.id} post={data.post} busy={busy} onUnpublish={()=>confirmUnpublish(()=>{
            const post=data.post;
            if(!post)return;
            void run(async()=>{await upcyclingRequest(`community-feed/${post.id}/`,'DELETE');await load();});
          })}/>:data?<View style={u.card}>
            <Text style={u.body}>Residents will see your display name, finished photo, materials, instructions, and the progress photos you select.</Text>
            <ProjectSummary project={data.preview}/>
            <Materials materials={data.preview.materials}/>
            <Text style={u.fieldLabel}>Steps and optional progress photos</Text>
            {data.preview.steps.map((step,index)=><View key={index} style={u.section}>
              <Text style={u.body}>{index+1}. {step}</Text>
              {data.preview.photos.filter(photo=>photo.step_index===index).map((photo,position)=><View key={photo.id}>
                <PrivatePhoto path={photo.image_url} label={`Progress photo ${position+1} for step ${index+1}`}/>
                <Chip title={`Share step ${index+1} photo ${position+1}`} selected={selected.includes(photo.id)} disabled={busy}
                  onPress={()=>setSelected(ids=>ids.includes(photo.id)?ids.filter(id=>id!==photo.id):[...ids,photo.id])}/>
              </View>)}
            </View>)}
            <Action title="Post to Community" variant="primary" disabled={busy} onPress={()=>{void run(async()=>{
              setData(await upcyclingRequest<Submission>(path,'POST',{step_photo_ids:selected}));
            });}}/>
          </View>:null}
        </ScrollView>
      </SafeAreaView></SafeAreaProvider>
    </Modal>
  </>;
}

export default function CommunityFeed(){
  const [page,setPage]=useState<Page|null>(null);
  const [selected,setSelected]=useState<Post|null>(null);
  const {run,busy,error}=useCommunityRequest();
  const load=async()=>{setPage(await upcyclingRequest<Page>('community-feed/'));};
  useEffect(()=>{void run(load);},[]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <Text accessibilityRole="header" style={u.title}>Community Feed</Text>
    {busy?<Text accessibilityLiveRegion="polite" style={u.body}>Loading projects…</Text>:null}
    {error?<Text accessibilityRole="alert" style={u.error}>{error}</Text>:null}
    <ScreenTransition screen={selected?`post-${selected.id}`:'feed'}>
    {selected?<><Action title="Back to feed" onPress={()=>setSelected(null)}/>
      <PostDetails key={selected.id} post={selected} busy={busy} onRate={score=>{void run(async()=>{
        const result=await upcyclingRequest<{post:Post}>(`community-feed/${selected.id}/rating/`,'POST',{score});
        setSelected(result.post);
        setPage(current=>current?{...current,posts:current.posts.map(post=>post.id===result.post.id?result.post:post)}:current);
      });}} onUnpublish={()=>confirmUnpublish(()=>{
        void run(async()=>{
          await upcyclingRequest(`community-feed/${selected.id}/`,'DELETE');
          setSelected(null);await load();
        });
      })}/>
    </>:<>
      <Action title="Refresh community feed" disabled={busy} onPress={()=>{void run(load);}}/>
      {page?.posts.length===0?<Text style={u.body}>No projects have been shared yet.</Text>:null}
      {page?.posts.map(post=><View key={post.id} style={u.card}>
        <ProjectSummary project={post}/>
        <Text style={u.small}>{post.rating_count?`${post.average_rating?.toFixed(1)}/5 (${post.rating_count} resident ratings)`:'No resident ratings yet.'}</Text>
        <Action title={`View project: ${post.title}`} label="View project" disabled={busy} onPress={()=>{void run(async()=>{
          const result=await upcyclingRequest<{post:Post}>(`community-feed/${post.id}/`);
          setSelected(result.post);
        });}}/>
      </View>)}
      {page?.next_before?<Action title="Load more projects" disabled={busy} onPress={()=>{void run(async()=>{
        const more=await upcyclingRequest<Page>(`community-feed/?before=${page.next_before}`);
        setPage({posts:[...page.posts,...more.posts],next_before:more.next_before});
      });}}/>:null}
    </>}
    </ScreenTransition>
  </>;
}
