import React,{useCallback,useEffect,useImperativeHandle,useLayoutEffect,useRef,useState,type Ref} from 'react';
import LoadingState from './LoadingState';
import {useResidentDraft} from './residentDraft';
import {Animated,Image,Keyboard,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,StyleSheet,Text as NativeText,TextInput,View,type ScrollViewInstance} from 'react-native';
import {launchCamera,launchImageLibrary} from 'react-native-image-picker';
import {useSnaptureDialog,type ShowDialog} from './SnaptureDialog';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import Star from 'lucide-react-native/icons/star';
import MessageCircle from 'lucide-react-native/icons/message-circle';
import BookOpen from 'lucide-react-native/icons/book-open';
import Trash from 'lucide-react-native/icons/trash';
import X from 'lucide-react-native/icons/x';
import Text from './PublicText';
import {Action,Chip,PrivatePhoto,ScreenHeader,u} from './UpcyclingUI';
import {upcyclingRequest,type Completion} from './upcyclingApi';
import {useReducedMotion} from './motion';

type ProjectContent={title:string;description:string;creator_name:string;materials:Completion['materials'];image_url:string|null};
type Rating = { average: number | null; count: number; mine: number | null };
type Post=ProjectContent & {id:number;image_url:string;mine:boolean;published_at?:string;steps:Array<{instruction:string;photos:string[]}>;rating?:Rating};
type Preview=ProjectContent & {steps:string[];photos:Array<{id:number;step_index:number;image_url:string}>};
type CompletionMetadata={completion_id?:number;completion_photo_url?:string|null};
type Submission=({post:Post} | {post:null;preview:Preview}) & CompletionMetadata;
type Page={posts:Post[];next_before:number|null};
type ProjectComment = { id: number; author_name: string; message: string; created_at: string; mine: boolean };
type CommentPage = { comments: ProjectComment[]; next_before: number | null };
const COMMENT_LIMIT = 500;

function ProjectSummary({project}:{project:ProjectContent}){
  return <><Text accessibilityRole="header" style={u.heading}>{project.title}</Text>
    <Text style={u.body}>By {project.creator_name}</Text>
    {project.image_url?<PrivatePhoto path={project.image_url} label={`Finished product for ${project.title}`}/>:null}
    {project.description?<Text style={u.body}>{project.description}</Text>:null}</>;
}

function Materials({materials}:{materials:Completion['materials']}){
  if(!materials.length)return null;
  return <><Text style={u.fieldLabel}>Materials used</Text>
    {materials.map((material,i)=><Text key={i} style={u.body}>{material.quantity} × {material.name}</Text>)}</>;
}

const STAR_OPTIONS = [1, 2, 3, 4, 5];
const SUMMARY_STAR_SIZE = 22;

function authorInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase();
}

function shortDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
}

function RatingSummary({rating}: {rating: Rating}) {
  return <View style={ratingStyles.summary}>
    <View style={ratingStyles.summaryStars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {STAR_OPTIONS.map(stars => {
        const fill = Math.max(0, Math.min(1, (rating.average ?? 0) - stars + 1));
        return <View key={stars}>
          <Star size={SUMMARY_STAR_SIZE} color="#8a754f"/>
          {fill > 0 ? <View style={[ratingStyles.starFill, {width: SUMMARY_STAR_SIZE * fill}]}>
            <Star size={SUMMARY_STAR_SIZE} color="#805419" fill="#eab54e"/>
          </View> : null}
        </View>;
      })}
    </View>
    <Text style={ratingStyles.summaryText}>
      {rating.average === null
        ? 'No ratings yet'
        : `${rating.average.toFixed(1)} out of 5 (${rating.count} ${rating.count === 1 ? 'rating' : 'ratings'})`}
    </Text>
  </View>;
}

function RatingEditor({rating,onSave,onCancel,onLayout}: {
  rating: Rating;
  onSave: (stars: number) => Promise<void>;
  onCancel?: () => void;
  onLayout?: () => void;
}) {
  const [draft, setDraft] = useState(rating.mine ?? 0);
  const [saved,setSaved]=useState(false);
  const {run, busy, error} = useCommunityRequest();

  return <View onLayout={onLayout} style={ratingStyles.panel}>
    <Text accessibilityRole="header" style={feedStyles.title}>Your rating</Text>
    <View accessibilityRole="radiogroup" style={ratingStyles.stars}>
      {STAR_OPTIONS.map(stars => <Pressable
        key={stars}
        accessibilityRole="radio"
        accessibilityLabel={`${stars} ${stars === 1 ? 'star' : 'stars'} out of 5`}
        accessibilityState={{checked: draft === stars, disabled: busy}}
        disabled={busy}
        onPress={() => {setDraft(stars);setSaved(false);}}
        style={({pressed}) => [ratingStyles.star, draft === stars && ratingStyles.starSelected, pressed && ratingStyles.starPressed]}
      >
        <Star size={27} fill={stars <= draft ? '#eab54e' : 'none'} color="#805419" accessible={false}/>
        <Text style={ratingStyles.starNumber}>{stars}</Text>
      </Pressable>)}
    </View>
    <Text accessibilityLiveRegion="polite" style={ratingStyles.summaryText}>
      {saved?`Rating saved · ${rating.mine} out of 5`:
        draft>0 && draft!==rating.mine?`Selected: ${draft} out of 5`:
        rating.mine===null?'Tap a star to choose your rating.':`Saved rating: ${rating.mine} out of 5`}
    </Text>
    {error ? <Text accessibilityRole="alert" style={u.error}>{error}</Text> : null}
    <Action
      title={busy ? 'Saving rating…' : 'Save rating'}
      variant="primary"
      disabled={busy || draft === 0 || draft === rating.mine}
      onPress={() => { void run(async()=>{await onSave(draft);setSaved(true);}); }}
    />
    {onCancel?<Action title={saved?'Done':'Close rating'} variant="ghost" disabled={busy} onPress={onCancel}/>:null}
  </View>;
}

function ProjectComments({postId}: {postId: number}) {
  const showDialog=useSnaptureDialog();
  const path = `community-feed/${postId}/comments/`;
  const [page, setPage] = useState<CommentPage | null>(null);
  const commentDraft=useResidentDraft<{text:string;requestId?:string}>(`comment:${postId}`,{text:''});
  const draft=commentDraft.value.text;
  const [posting,setPosting]=useState(false);
  const list=useRef<ScrollViewInstance>(null);
  const {run, busy, error} = useCommunityRequest();
  const load = useCallback(async () => {
    setPage(await upcyclingRequest<CommentPage>(path));
  }, [path]);
  useEffect(() => { void run(load); }, [run, load]);

  const message = draft.trim();
  const nextBefore = page?.next_before;
  function postComment() {
    if (!message) return;
    const id=commentDraft.value.requestId ?? `comment_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    commentDraft.setDraft({text:draft,requestId:id});
    void run(async () => {
      setPosting(true);
      try {
        const {comment} = await upcyclingRequest<{comment: ProjectComment}>(path, 'POST', {
          message,
          request_id: id,
        });
        setPage(current => current && {
          ...current,
          comments: [comment, ...current.comments.filter(item => item.id !== comment.id)],
        });
        commentDraft.clear();
        list.current?.scrollTo({y:0,animated:false});
      } finally {
        setPosting(false);
      }
    });
  }

  function deleteComment(commentId: number) {
    showDialog('Delete your comment?', 'It will be removed from this project.', [
      {text: 'Cancel', style: 'cancel'},
      {text: 'Delete', style: 'destructive', onPress: () => {
        void run(async () => {
          await upcyclingRequest(`${path}${commentId}/`, 'DELETE');
          setPage(current => current && {
            ...current,
            comments: current.comments.filter(comment => comment.id !== commentId),
          });
        });
      }},
    ]);
  }

  async function loadOlderComments(before: number) {
    const older = await upcyclingRequest<CommentPage>(`${path}?before=${before}`);
    setPage(current => current && {
      comments: [...current.comments, ...older.comments],
      next_before: older.next_before,
    });
  }

  return <>
    <ScrollView ref={list} style={commentStyles.list} contentContainerStyle={commentStyles.listContent} keyboardShouldPersistTaps="handled">
      {error ? <Text accessibilityRole="alert" style={u.error}>{error}</Text> : null}
      {page ? <>
        {page.comments.length === 0 && !page.next_before ? <View style={commentStyles.empty}>
          <MessageCircle size={25} color="#176b45" accessible={false}/>
          <Text style={commentStyles.author}>No comments yet</Text>
          <Text style={commentStyles.emptyCopy}>Ask how it was made or share what you liked.</Text>
        </View> : null}
        {page.comments.map(comment => <View key={comment.id} style={commentStyles.comment}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={commentStyles.avatar}>
            <NativeText style={feedStyles.initials}>{authorInitials(comment.author_name)}</NativeText>
          </View>
          <View style={commentStyles.commentBody}>
            <View style={commentStyles.commentHeader}>
              <NativeText style={commentStyles.author}>{comment.author_name}</NativeText>
              <Text style={commentStyles.date}>{shortDate(comment.created_at)}</Text>
            </View>
            <NativeText style={commentStyles.message}>{comment.message}</NativeText>
          </View>
          {comment.mine ? <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete your comment"
            disabled={busy}
            onPress={() => deleteComment(comment.id)}
            style={commentStyles.deleteButton}
          ><Trash size={17} color="#63756a" accessible={false}/></Pressable> : null}
        </View>)}
        {nextBefore ? <Action
          title="Load older comments"
          disabled={busy}
          onPress={() => { void run(() => loadOlderComments(nextBefore)); }}
        /> : null}
      </> : error
        ? <Action title="Retry comments" disabled={busy} onPress={() => { void run(load); }}/>
        : <LoadingState label="Loading comments…"/>}
    </ScrollView>
    <View style={commentStyles.composer}>
      <TextInput
        accessibilityLabel="Write a comment"
        placeholder="Write a comment..."
        placeholderTextColor="#63756a"
        value={draft}
        onChangeText={text=>commentDraft.setDraft({text,requestId:text.trim()===message ? commentDraft.value.requestId : undefined})}
        editable={commentDraft.ready && !posting}
        multiline
        maxLength={COMMENT_LIMIT}
        style={[u.input, commentStyles.input]}
      />
      <Pressable accessibilityRole="button" accessibilityLabel="Post comment" disabled={!page || busy || !message}
        accessibilityState={{disabled:!page || busy || !message,busy:posting}}
        onPress={postComment} style={[commentStyles.send,(!page || busy || !message) && commentStyles.disabled]}>
        <Text style={commentStyles.sendText}>{posting?'Posting…':'Post'}</Text>
      </Pressable>
    </View>
  </>;
}

function CommentsSheet({post,visible,onClose}:{post:Post;visible:boolean;onClose:()=>void}){
  const reducedMotion=useReducedMotion();
  const offset=useRef(new Animated.Value(reducedMotion?0:48)).current;
  useLayoutEffect(()=>{
    if(!visible || reducedMotion){
      offset.setValue(0);
      return;
    }
    offset.setValue(48);
    const animation=Animated.timing(offset,{toValue:0,duration:190,useNativeDriver:true,isInteraction:false});
    animation.start();
    return ()=>animation.stop();
  },[offset,reducedMotion,visible]);

  return <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':'height'}
    style={[commentStyles.overlay,!visible && commentStyles.hidden]}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose}/>
    <Animated.View accessibilityViewIsModal style={[commentStyles.sheet,{transform:[{translateY:offset}]}]}>
      <SafeAreaView edges={['bottom','left','right']} style={commentStyles.sheetContent}>
        <View style={commentStyles.sheetHeader}>
          <View style={commentStyles.headerIcon}>
            <MessageCircle size={20} color="#176b45" accessible={false}/>
          </View>
          <View style={commentStyles.sheetHeading}>
            <Text accessibilityRole="header" style={feedStyles.title}>Comments</Text>
            <NativeText style={commentStyles.projectTitle} numberOfLines={2}>{post.title}</NativeText>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close comments" onPress={onClose} style={commentStyles.close}>
            <X size={20} color="#176b45"/>
          </Pressable>
        </View>
        <ProjectComments postId={post.id}/>
      </SafeAreaView>
    </Animated.View>
  </KeyboardAvoidingView>;
}

function confirmUnpublish(showDialog:ShowDialog,action:()=>void){
  showDialog('Unpublish this project?','Your saved creation will stay in My Projects.',[
    {text:'Cancel',style:'cancel'},{text:'Unpublish',style:'destructive',onPress:action},
  ]);
}

function useCommunityRequest(){
  const lock=useRef(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const run=useCallback(async(work:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;
    setBusy(true);
    setError('');
    try{await work();}
    catch(reason){setError(reason instanceof Error?reason.message:'Something went wrong. Try again.');}
    finally{lock.current=false;setBusy(false);}
  },[]);
  return {run,busy,error};
}

type SubmissionProps=({completion:Completion;projectId?:never;communityPostId?:never} | {completion?:never;projectId:number;communityPostId?:number|null}) & {
  onPostChange?:(id:number|null,metadata?:CompletionMetadata)=>void;
};

export function ProjectSubmission({completion,projectId,communityPostId,onPostChange}:SubmissionProps){
  const showDialog=useSnaptureDialog();
  const reducedMotion=useReducedMotion();
  const [open,setOpen]=useState(false);
  const [comments,setComments]=useState<boolean|null>(null);
  const [data,setData]=useState<Submission|null>(null);
  const [selected,setSelected]=useState<number[]>([]);
  const [cover,setCover]=useState<string>();
  const {run,busy,error}=useCommunityRequest();
  const path=completion?`completions/${completion.id}/community/`:`projects/${projectId}/community/`;
  const load=async()=>{const result=await upcyclingRequest<Submission>(path);setData(result);setSelected([]);onPostChange?.(result.post?.id ?? null,result);};
  const pickCover=(takePhoto:boolean)=>void run(async()=>{
    const photo=await (takePhoto?launchCamera:launchImageLibrary)({mediaType:'photo',quality:.8,maxWidth:1800,maxHeight:1800});
    if(photo.didCancel)return;
    const uri=photo.assets?.[0]?.uri;
    if(!uri)throw new Error(photo.errorMessage || 'Choose a readable finished-project photo.');
    setCover(uri);
  });
  const closeComments=()=>{Keyboard.dismiss();setComments(false);};
  return <>
    <Action title={(data?data.post:completion?.community_post_id ?? communityPostId)?'View Community post':'Share to Community'} disabled={busy} onPress={()=>{
      setCover(undefined);setComments(null);setOpen(true);void run(load);
    }}/>
    <Modal visible={open} animationType={reducedMotion?'none':'slide'} onRequestClose={()=>{
      if(comments)closeComments();
      else if(!busy)setOpen(false);
    }}>
      <SafeAreaProvider><SafeAreaView style={u.safeArea}>
        <ScrollView contentContainerStyle={u.page} keyboardShouldPersistTaps="handled"
          accessibilityElementsHidden={!!comments} importantForAccessibility={comments?'no-hide-descendants':'auto'}>
          <ScreenHeader backLabel="Back to my project" disabled={busy} onBack={()=>setOpen(false)}/>
          <Text accessibilityRole="header" style={u.title}>{data?.post?'Community post':'Review submission'}</Text>
          {busy?<Text accessibilityLiveRegion="polite" style={u.body}>Please wait…</Text>:null}
          {error?<><Text accessibilityRole="alert" style={u.error}>{error}</Text><Action title="Refresh submission" disabled={busy} onPress={()=>{void run(load);}}/></>:null}
          {data?.post?<PostDetails key={data.post.id} post={data.post} busy={busy} onComments={()=>setComments(true)} onUnpublish={()=>confirmUnpublish(showDialog,()=>{
            const post=data.post;
            if(!post)return;
            void run(async()=>{await upcyclingRequest(`community-feed/${post.id}/`,'DELETE');await load();});
          })}/>:data?<View style={u.card}>
            <Text style={u.body}>Residents will see your display name, finished photo, written steps, and any progress photos you select.</Text>
            <ProjectSummary project={data.preview}/>
            {!data.preview.image_url?<View style={u.section}>
              <Text style={u.fieldLabel}>Finished project photo</Text>
              {cover?<Image source={{uri:cover}} accessibilityLabel="Selected finished project photo" resizeMode="contain" style={u.photo}/>:null}
              <Action title="Take finished photo" disabled={busy} onPress={()=>pickCover(true)}/>
              <Action title={cover?'Choose a different photo':'Choose finished photo'} variant="ghost" disabled={busy} onPress={()=>pickCover(false)}/>
            </View>:null}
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
            <Action title="Post to Community" variant="primary" disabled={busy || (!data.preview.image_url && !cover)} onPress={()=>{void run(async()=>{
              const result=cover?await upcyclingRequest<Submission>(path,'POST',undefined,{uri:cover,fields:{step_photo_ids:JSON.stringify(selected)}})
                :await upcyclingRequest<Submission>(path,'POST',{step_photo_ids:selected});
              setCover(undefined);setData(result);onPostChange?.(result.post?.id ?? null,result);
            });}}/>
          </View>:null}
        </ScrollView>
        {data?.post && comments!==null?<CommentsSheet key={data.post.id} post={data.post} visible={comments} onClose={closeComments}/>:null}
      </SafeAreaView></SafeAreaProvider>
    </Modal>
  </>;
}

export type CommunityFeedHandle = {refresh: (returnToFeed?: boolean) => Promise<void>};

type PostPanel = 'rating' | 'steps';

function FeedAction({icon:Icon,label,accessibilityLabel,active=false,expanded,disabled,fitLabel=false,onPress}:{
  icon:typeof Star;label:string;accessibilityLabel:string;active?:boolean;expanded?:boolean;disabled?:boolean;fitLabel?:boolean;onPress:()=>void;
}){
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    accessibilityState={{disabled,expanded}} disabled={disabled} onPress={onPress}
    style={({pressed})=>[feedStyles.action,fitLabel && feedStyles.actionFitLabel,active && feedStyles.actionActive,disabled && {opacity:.45},pressed && {opacity:.75}]}>
    <Icon size={19} color="#176b45"/>
    <Text style={feedStyles.actionText}>{label}</Text>
  </Pressable>;
}

function PostHeader({post,preview=false}:{post:Post;preview?:boolean}){
  const creator=post.creator_name.trim() || 'SNAPTURE resident';
  const initials=authorInitials(creator);
  const published=post.published_at && shortDate(post.published_at);
  return <>
    <View style={feedStyles.header}>
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={feedStyles.avatar}>
        <NativeText style={feedStyles.initials}>{initials}</NativeText>
      </View>
      <View style={feedStyles.author}>
        <NativeText style={feedStyles.creator}>{creator}</NativeText>
        {published?<Text style={feedStyles.date}>{published}</Text>:null}
      </View>
    </View>
    <View style={feedStyles.caption}>
      <NativeText accessibilityRole="header" style={[feedStyles.title,!preview && feedStyles.detailTitle]}>{post.title}</NativeText>
      {post.description?<NativeText numberOfLines={preview?4:undefined}
        style={[feedStyles.description,!preview && feedStyles.detailDescription]}>{post.description}</NativeText>:null}
    </View>
  </>;
}

function PostDetails({post,onUnpublish,busy,onRate,onComments,onRatingLayout}:{
  post:Post;onUnpublish:()=>void;busy:boolean;onRate?:(stars:number)=>Promise<void>;onComments:()=>void;onRatingLayout?:()=>void;
}){
  const [panel,setPanel]=useState<PostPanel | null>(null);
  const {rating}=post;
  const rateProject=post.mine?undefined:onRate;
  const togglePanel=(section:PostPanel)=>setPanel(current=>current===section?null:section);

  return <>
    <View style={feedStyles.card}>
      <PostHeader post={post}/>
      <PrivatePhoto path={post.image_url} label={`Finished product for ${post.title}`} style={feedStyles.photo}/>
      {rating?<View style={feedStyles.summary}><RatingSummary rating={rating}/></View>:null}
      <View style={feedStyles.actions}>
        {rateProject && rating?<FeedAction fitLabel icon={Star} label={rating.mine?'Edit rating':'Rate project'}
          accessibilityLabel={`Rate project: ${post.title}`} active={panel==='rating'} expanded={panel==='rating'}
          onPress={()=>togglePanel('rating')}/>:null}
        <FeedAction fitLabel icon={MessageCircle} label="Comments" accessibilityLabel={`Comment on ${post.title}`}
          onPress={onComments}/>
        <FeedAction fitLabel icon={BookOpen} label={panel==='steps'?'Hide steps':'View steps'} accessibilityLabel="How I made it"
          active={panel==='steps'} expanded={panel==='steps'} onPress={()=>togglePanel('steps')}/>
      </View>
      {rateProject && rating && panel==='rating'?<View style={feedStyles.panel}>
        <RatingEditor rating={rating} onSave={rateProject} onCancel={()=>setPanel(null)} onLayout={onRatingLayout}/>
      </View>:null}
    </View>
    {panel==='steps'?<View style={feedStyles.detailPanel}>
      <Text accessibilityRole="header" style={feedStyles.title}>How I made it</Text>
      <Materials materials={post.materials}/>
      {post.steps.length===0?<Text style={u.body}>No steps are available for this project.</Text>:null}
      {post.steps.map((step,index)=><View key={index} style={feedStyles.step}>
        <View style={feedStyles.stepHeader}>
          <View style={u.stepCircle}><Text style={u.stepNumber}>{index+1}</Text></View>
          <Text style={[u.body,feedStyles.instruction]}>{step.instruction}</Text>
        </View>
        {step.photos.map(path=><PrivatePhoto key={path} path={path} label={`Shared photo for step ${index+1}`}/>)}
      </View>)}
    </View>:null}
    {post.mine?<Action title="Unpublish" variant="danger" disabled={busy} onPress={onUnpublish}/>:null}
  </>;
}

function FeedPost({post,busy,ratingOpen,onToggleRating,onComment,onOpen,onRate}:{
  post:Post;busy:boolean;ratingOpen:boolean;onToggleRating:()=>void;onComment:()=>void;
  onOpen:()=>void;onRate:(stars:number)=>Promise<void>;
}){
  return <View style={feedStyles.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open post: ${post.title}, by ${post.creator_name}`}
      accessibilityHint="Opens the finished project and its steps" disabled={busy} onPress={onOpen}>
      <PostHeader post={post} preview/>
      <PrivatePhoto path={post.image_url} label={`Finished product for ${post.title}`} style={feedStyles.photo}/>
    </Pressable>
    {post.rating?<View style={feedStyles.summary}><RatingSummary rating={post.rating}/></View>:null}
    <View style={feedStyles.actions}>
      {!post.mine && post.rating?<FeedAction icon={Star} label={post.rating.mine?'Edit rating':'Rate project'}
        accessibilityLabel={`Rate project: ${post.title}`} active={ratingOpen} expanded={ratingOpen} onPress={onToggleRating}/>:null}
      <FeedAction icon={MessageCircle} label="Comments" accessibilityLabel={`Comment on ${post.title}`}
        disabled={busy} onPress={onComment}/>
    </View>
    {ratingOpen && !post.mine && post.rating?<View style={feedStyles.panel}>
      <RatingEditor rating={post.rating} onSave={onRate}/>
    </View>:null}
  </View>;
}

export default function CommunityFeed({ref,showHeading=true,showRefreshButton=true}:{
  ref?: Ref<CommunityFeedHandle>;
  showHeading?: boolean;
  showRefreshButton?: boolean;
}){
  const showDialog=useSnaptureDialog();
  const [page,setPage]=useState<Page|null>(null);
  const [selected,setSelected]=useState<Post|null>(null);
  const [comments,setComments]=useState<boolean|null>(null);
  const [feedDiscussion,setFeedDiscussion]=useState<Post|null>(null);
  const [ratingPostId,setRatingPostId]=useState<number|null>(null);
  const detailScroll=useRef<ScrollViewInstance>(null);
  const {run,busy,error}=useCommunityRequest();
  const reducedMotion=useReducedMotion();
  const load=useCallback(async()=>{setPage(await upcyclingRequest<Page>('community-feed/'));},[]);
  useEffect(()=>{void run(load);},[load,run]);
  useImperativeHandle(ref,()=>({
    refresh: (returnToFeed) => run(async()=>{
      if(returnToFeed){setSelected(null);setComments(null);setFeedDiscussion(null);setRatingPostId(null);}
      await load();
    }),
  }),[load,run]);

  async function saveRating(postId: number, stars: number) {
    const {rating} = await upcyclingRequest<{rating: Rating}>(`community-feed/${postId}/rating/`, 'PUT', {stars});
    setSelected(current => current?.id === postId ? {...current,rating} : current);
    setPage(current => current && {
      ...current,
      posts: current.posts.map(post => post.id === postId ? {...post, rating} : post),
    });
  }

  function openProject(postId:number) {
    void run(async()=>{
      const result=await upcyclingRequest<{post:Post}>(`community-feed/${postId}/`);
      setSelected(result.post);
      setComments(null);
    });
  }

  function closeComments() {
    Keyboard.dismiss();
    setComments(false);
  }

  function closePostView() {
    if(comments)closeComments();
    else if(!busy)setSelected(null);
  }

  function closeFeedDiscussion() {
    Keyboard.dismiss();
    setFeedDiscussion(null);
  }

  return <>
    {showHeading?<Text accessibilityRole="header" style={[u.title,feedStyles.headingText]}>Community Feed</Text>:null}
    {busy && !page?<LoadingState label="Loading projects…" fill/>:null}
    {error && !selected?<Text accessibilityRole="alert" style={u.error}>{showRefreshButton?error:`${error}\nPull down to try again.`}</Text>:null}
    {showRefreshButton?<Action title="Refresh community feed" disabled={busy} onPress={()=>{void run(load);}}/>:null}
    {page?.posts.length===0?<View style={feedStyles.empty}>
      <MessageCircle size={25} color="#176b45"/>
      <Text style={feedStyles.title}>No projects have been shared yet.</Text>
      <Text style={feedStyles.description}>Completed projects shared by residents will appear here.</Text>
    </View>:null}
    {page?.posts.map(post=><FeedPost key={post.id} post={post} busy={busy} ratingOpen={ratingPostId===post.id}
      onToggleRating={()=>setRatingPostId(current=>current===post.id?null:post.id)}
      onComment={()=>setFeedDiscussion(post)}
      onOpen={()=>openProject(post.id)} onRate={stars=>saveRating(post.id,stars)}/>)}
    {page?.next_before?<Action title="Load more projects" disabled={busy} onPress={()=>{void run(async()=>{
      const more=await upcyclingRequest<Page>(`community-feed/?before=${page.next_before}`);
      setPage({posts:[...page.posts,...more.posts],next_before:more.next_before});
    });}}/>:null}
    {feedDiscussion?<Modal visible transparent animationType="none" onRequestClose={closeFeedDiscussion}>
      <SafeAreaProvider><SafeAreaView style={commentStyles.modalArea}>
        <CommentsSheet post={feedDiscussion} visible onClose={closeFeedDiscussion}/>
      </SafeAreaView></SafeAreaProvider>
    </Modal>:null}
    {selected?<Modal visible animationType={reducedMotion?'none':'slide'} onRequestClose={closePostView}>
      <SafeAreaProvider><SafeAreaView style={u.safeArea} accessibilityViewIsModal>
        <View style={feedStyles.detailHeader} accessibilityElementsHidden={!!comments}
          importantForAccessibility={comments?'no-hide-descendants':'auto'}>
          <ScreenHeader backLabel="Community" backAccessibilityLabel="Back to Community" disabled={busy} onBack={closePostView}/>
        </View>
        <ScrollView ref={detailScroll} contentContainerStyle={feedStyles.detailContent} keyboardShouldPersistTaps="handled"
          accessibilityElementsHidden={!!comments} importantForAccessibility={comments?'no-hide-descendants':'auto'}>
          {error?<Text accessibilityRole="alert" style={u.error}>{error}</Text>:null}
          <PostDetails key={selected.id} post={selected} busy={busy} onComments={()=>setComments(true)}
            onRatingLayout={()=>detailScroll.current?.scrollToEnd({animated:!reducedMotion})}
            onRate={stars=>saveRating(selected.id,stars)} onUnpublish={()=>confirmUnpublish(showDialog,()=>{
            void run(async()=>{
              await upcyclingRequest(`community-feed/${selected.id}/`,'DELETE');
              setPage(current=>current && {...current,posts:current.posts.filter(post=>post.id!==selected.id)});
              setSelected(null);
            });
          })}/>
        </ScrollView>
        {comments!==null?<CommentsSheet key={selected.id} post={selected} visible={comments} onClose={closeComments}/>:null}
      </SafeAreaView></SafeAreaProvider>
    </Modal>:null}
  </>;
}

const feedStyles = StyleSheet.create({
  headingText:{fontSize:22,lineHeight:29,flexShrink:1},
  card:{backgroundColor:'#fff',borderColor:'#dce9df',borderWidth:1,borderRadius:20,overflow:'hidden',marginBottom:16},
  header:{flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:14,paddingTop:14},
  avatar:{width:42,height:42,borderRadius:14,backgroundColor:'#d5eddd',alignItems:'center',justifyContent:'center'},
  initials:{color:'#143f30',fontSize:14,fontWeight:'800'},
  author:{flex:1,minWidth:0},
  creator:{color:'#1c3027',fontSize:15,lineHeight:20,fontWeight:'800'},
  date:{color:'#50655a',fontSize:12,lineHeight:18,marginTop:2},
  caption:{paddingHorizontal:14,paddingVertical:12,gap:4},
  title:{color:'#143f30',fontSize:17,lineHeight:23,fontWeight:'800'},
  description:{color:'#35483e',fontSize:14,lineHeight:21},
  photo:{width:undefined,height:undefined,aspectRatio:4/3,marginHorizontal:14,marginVertical:0,borderRadius:14,backgroundColor:'#f5f9f5'},
  summary:{paddingHorizontal:14,paddingVertical:8},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:4,paddingHorizontal:8,paddingVertical:4,backgroundColor:'#fff',
    borderTopWidth:1,borderTopColor:'#e0e8df'},
  action:{minHeight:46,minWidth:84,flexBasis:'30%',flexGrow:1,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,
    paddingVertical:8,paddingHorizontal:5,borderRadius:12},
  actionFitLabel:{flexBasis:'auto'},
  actionActive:{backgroundColor:'#d5eddd'},
  actionText:{color:'#176b45',fontSize:13,lineHeight:18,fontWeight:'700',flexShrink:1},
  panel:{paddingHorizontal:14,paddingTop:8,paddingBottom:14},
  empty:{backgroundColor:'#fff',borderColor:'#dce9df',borderWidth:1,borderRadius:16,padding:16,gap:6},
  detailHeader:{backgroundColor:'#fff',borderBottomWidth:1,borderBottomColor:'#dce9df',paddingHorizontal:20,paddingTop:6},
  detailContent:{paddingHorizontal:16,paddingTop:12,paddingBottom:32},
  detailTitle:{fontSize:22,lineHeight:28},
  detailDescription:{fontSize:15,lineHeight:23},
  detailPanel:{paddingHorizontal:14,paddingVertical:12,backgroundColor:'#fff',borderColor:'#dce9df',borderWidth:1,borderRadius:20,gap:8},
  step:{paddingVertical:6},
  stepHeader:{flexDirection:'row',alignItems:'center',gap:8},
  instruction:{flex:1,marginBottom:0},
});

const ratingStyles = StyleSheet.create({
  summary: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4},
  summaryStars: {flexDirection: 'row', alignItems: 'center', gap: 4},
  starFill: {position: 'absolute', top: 0, left: 0, overflow: 'hidden'},
  summaryText: {flexShrink: 1, color: '#50655a', fontSize: 13, lineHeight: 19},
  panel: {backgroundColor: '#f5f9f5', borderRadius: 14, padding: 12, gap: 8},
  stars: {flexDirection: 'row', flexWrap: 'wrap', gap: 4},
  star: {flexGrow:1,minWidth:48,minHeight:56,paddingVertical:5,alignItems:'center',justifyContent:'center',borderRadius:10},
  starNumber:{color:'#654514',fontSize:12,fontWeight:'600',marginTop:2},
  starSelected: {backgroundColor: '#fff0d5'},
  starPressed: {backgroundColor: '#f6e0b7'},
});

const commentStyles = StyleSheet.create({
  modalArea:{flex:1},
  overlay:{...StyleSheet.absoluteFill,justifyContent:'flex-end',backgroundColor:'#10251c66'},
  hidden:{display:'none'},
  sheet:{maxHeight:'88%',flexShrink:1,backgroundColor:'#fff',borderTopLeftRadius:26,borderTopRightRadius:26,overflow:'hidden'},
  sheetContent:{flexShrink:1,backgroundColor:'#fff'},
  sheetHeader:{flexDirection:'row',alignItems:'center',gap:10,paddingLeft:20,paddingRight:8,paddingVertical:12,
    borderBottomWidth:1,borderBottomColor:'#dce9df'},
  headerIcon:{height:38,width:38,borderRadius:12,backgroundColor:'#e8f5ec',alignItems:'center',justifyContent:'center'},
  sheetHeading:{flex:1,minWidth:0},
  projectTitle:{fontSize:13,lineHeight:18,color:'#50655a'},
  close:{width:48,height:48,alignItems:'center',justifyContent:'center'},
  list:{flexGrow:0,flexShrink:1},
  listContent:{minHeight:148,paddingHorizontal:20,paddingVertical:6},
  empty:{alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:12,paddingVertical:24},
  emptyCopy:{color:'#50655a',fontSize:14,lineHeight:21,textAlign:'center'},
  composer:{flexDirection:'row',alignItems:'flex-end',gap:8,padding:12,borderTopWidth:1,borderTopColor:'#dce9df',backgroundColor:'#fff'},
  input:{flex:1,minWidth:0,maxHeight:110,borderRadius:14,marginVertical:0},
  send:{minWidth:62,minHeight:48,paddingHorizontal:12,paddingVertical:8,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:'#176b45'},
  sendText:{color:'#fff',fontWeight:'700',fontSize:14,lineHeight:20},
  disabled:{backgroundColor:'#63756a'},
  comment:{flexDirection:'row',alignItems:'flex-start',gap:10,paddingVertical:14,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#dce9df'},
  avatar:{width:34,height:34,borderRadius:17,alignItems:'center',justifyContent:'center',backgroundColor:'#e4f1e7'},
  commentBody:{flex:1,minWidth:0},
  commentHeader:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',columnGap:8,marginBottom:4},
  author: {flexShrink:1,color: '#143f30', fontSize: 15, lineHeight: 21, fontWeight: '700'},
  date:{color:'#50655a',fontSize:12,lineHeight:18},
  message:{color:'#35483e',fontSize:15,lineHeight:23},
  deleteButton: {width:48,height:48,alignItems:'center',justifyContent:'center'},
});
