import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Image,Modal,Pressable,RefreshControl,ScrollView,StyleSheet,Text,View,type StyleProp,type ViewStyle} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {getCesdEvents,getEventResults,getRewardedEvents,imageUrl,type CesdEvent,type CesdRecognition} from './api';
import {getLocalUpdates,type LocalUpdate} from './localUpdates';
import {Action,Chip,ScreenHeader,u} from './UpcyclingUI';
import CommunityFeed,{type CommunityFeedHandle} from './CommunityProjects';
import useContentRefresh from './useContentRefresh';
import {useReducedMotion} from './motion';
import Info from 'lucide-react-native/icons/info';
import Megaphone from 'lucide-react-native/icons/megaphone';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import MessageCircle from 'lucide-react-native/icons/message-circle';
import Award from 'lucide-react-native/icons/award';
import LoadingState from './LoadingState';

const dateFormatter=new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeZone:'Asia/Manila'});
function dateLabel(date:string){
  const value=new Date(date.length===10?`${date}T12:00:00+08:00`:date);
  return Number.isNaN(value.getTime())?null:dateFormatter.format(value);
}
function eventWhen(event:CesdEvent){
  if(!event.event_time)return dateLabel(event.event_date);
  const time=new Date(`${event.event_date}T${event.event_time}:00+08:00`);
  return `${dateLabel(event.event_date)} · ${time.toLocaleTimeString('en-PH',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Manila'})}`;
}

function UpdatePhoto({path,label}:{path?:string|null;label:string}){
  return path?<Image accessibilityLabel={label} source={{uri:imageUrl(path)}} style={u.photo} resizeMode="contain"/>:null;
}

function Detail({title,onClose,children}:{title:string;onClose:()=>void;children:React.ReactNode}){
  const reducedMotion=useReducedMotion();
  return <Modal visible animationType={reducedMotion?'none':'fade'} onRequestClose={onClose}><SafeAreaProvider><SafeAreaView style={u.safeArea}>
    <ScrollView contentContainerStyle={u.page}>
      <ScreenHeader backLabel="Back" backAccessibilityLabel="Close details" onBack={onClose}/>
      <Text accessibilityRole="header" style={u.title}>{title}</Text>{children}
    </ScrollView>
  </SafeAreaView></SafeAreaProvider></Modal>;
}

function EventCard({event,onPress}:{event:CesdEvent;onPress:()=>void}){
  return <Pressable style={u.card} accessibilityRole="button" accessibilityLabel={`View ${event.title}`} onPress={onPress}>
    <UpdatePhoto path={event.image_url} label={`Photo for ${event.title}`}/>
    <Text style={u.heading}>{event.title}</Text>
    <Text style={u.body}>{eventWhen(event)} · {event.location}</Text>
    <Text style={u.small} numberOfLines={3}>{event.description}</Text>
    {event.participation_instructions && <Text style={u.small} numberOfLines={2}>{event.participation_instructions}</Text>}
  </Pressable>;
}

function LoadMessage({error,empty,retry}:{error:string;empty?:string;retry:()=>void}){
  return error?<View>
    <Text accessibilityRole="alert" style={u.error}>{error}</Text><Action title="Try again" onPress={retry}/>
  </View>:empty?<Text style={u.body}>{empty}</Text>:null;
}

export function ResidentUpdates({onViewResults,refreshRevision=0,onLoadFinished}:{onViewResults:(eventId:number)=>void;refreshRevision?:number;onLoadFinished?:()=>void}){
  const {revision,refresh}=useContentRefresh();
  const [tab,setTab]=useState<'announcements'|'events'>('announcements');
  const [announcements,setAnnouncements]=useState<LocalUpdate[]>([]);
  const [events,setEvents]=useState<{upcoming:CesdEvent[];past:CesdEvent[]}>({upcoming:[],past:[]});
  const [announcement,setAnnouncement]=useState<LocalUpdate>();
  const [event,setEvent]=useState<CesdEvent>();
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    setBusy(true);setError('');
    const request=tab==='announcements'?async()=>{const rows=await getLocalUpdates();if(active)setAnnouncements(rows);}:
      async()=>{const rows=await getCesdEvents();if(active)setEvents(rows);};
    request().catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Unable to load updates.');})
      .finally(()=>{if(active){setBusy(false);onLoadFinished?.();}});
    return ()=>{active=false;};
  },[tab,revision,refreshRevision,onLoadFinished]);
  return <View style={busy?loadingStyles.fill:undefined}>
    <View accessibilityRole="tablist" style={[u.row,tabStyles.row]}>
      <Chip title="Announcements" icon={Megaphone} style={tabStyles.button} selected={tab==='announcements'} onPress={()=>setTab('announcements')}/>
      <Chip title="CESD Events" icon={CalendarDays} verbatim style={tabStyles.button} selected={tab==='events'} onPress={()=>setTab('events')}/>
    </View>
    {busy?<LoadingState label="Loading updates…" fill/>:<LoadMessage error={error} retry={refresh} empty={tab==='announcements' && !announcements.length?'No announcements available.':undefined}/>}
    {!busy && !error && (tab==='announcements'?announcements.map(row=><Pressable key={row.id} accessibilityRole="button"
      accessibilityLabel={`View ${row.title}`} style={announcementStyles.card} onPress={()=>setAnnouncement(row)}>
      <View style={announcementStyles.header}>
        <View style={announcementStyles.icon}><Info size={20} color="#176b45"/></View>
        <View style={announcementStyles.copy}>
          <Text style={announcementStyles.category}>{[row.category,dateLabel(row.publishedAt)].filter(Boolean).join(' · ')}</Text>
          <Text style={announcementStyles.title}>{row.title}</Text>
          <Text style={announcementStyles.description} numberOfLines={3}>{row.description}</Text>
        </View>
      </View>
      {row.imageUrl && <Image accessibilityLabel={`Photo for ${row.title}`} source={{uri:imageUrl(row.imageUrl)}}
        style={announcementStyles.image} resizeMode="contain"/>}
    </Pressable>):<>
      <Text accessibilityRole="header" style={u.heading}>Upcoming CESD events</Text>
      {events.upcoming.length?events.upcoming.map(row=><EventCard key={row.id} event={row} onPress={()=>setEvent(row)}/>):
        <Text style={u.body}>No upcoming CESD events.</Text>}
      {events.past.length>0 && <><Text accessibilityRole="header" style={u.heading}>Past CESD events</Text>
        {events.past.map(row=><EventCard key={row.id} event={row} onPress={()=>setEvent(row)}/>)}</>}
    </>)}
    {announcement && <Detail title={announcement.title} onClose={()=>setAnnouncement(undefined)}>
      {announcement.publishedAt && <Text style={u.small}>{dateLabel(announcement.publishedAt)}</Text>}
      <UpdatePhoto path={announcement.imageUrl} label={`Photo for ${announcement.title}`}/>
      <Text style={u.body}>{announcement.description}</Text>
    </Detail>}
    {event && <Detail title={event.title} onClose={()=>setEvent(undefined)}>
      <Text style={u.body}>{eventWhen(event)}</Text><Text style={u.body}>{event.location}</Text>
      <UpdatePhoto path={event.image_url} label={`Photo for ${event.title}`}/>
      <Text style={u.body}>{event.description}</Text>
      {event.participation_instructions && <><Text style={u.heading}>How to participate</Text><Text style={u.body}>{event.participation_instructions}</Text></>}
      {event.rewarded_count>0 && <Action title="View Rewarded Projects" variant="primary" onPress={()=>{setEvent(undefined);onViewResults(event.id);}}/>}
    </Detail>}
  </View>;
}

function RewardedProjects({initialEventId,refreshRevision,onLoadFinished}:{initialEventId?:number;refreshRevision:number;onLoadFinished:()=>void}){
  const {revision,refresh}=useContentRefresh();
  const [eventId,setEventId]=useState(initialEventId);
  const [events,setEvents]=useState<CesdEvent[]>([]);
  const [event,setEvent]=useState<CesdEvent>();
  const [projects,setProjects]=useState<CesdRecognition[]>([]);
  const [project,setProject]=useState<CesdRecognition>();
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    setBusy(true);setError('');
    const request=eventId===undefined?async()=>{const result=await getRewardedEvents();if(active)setEvents(result.events);}:
      async()=>{const result=await getEventResults(eventId);if(active){setEvent(result.event);setProjects(result.projects);}};
    request().catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Unable to load CESD recognition.');})
      .finally(()=>{if(active){setBusy(false);onLoadFinished();}});
    return ()=>{active=false;};
  },[eventId,revision,refreshRevision,onLoadFinished]);
  return <View style={busy?loadingStyles.fill:undefined}>
    {eventId!==undefined && <Action title="Browse rewarded events" variant="ghost" onPress={()=>setEventId(undefined)}/>}
    {busy?<LoadingState label="Loading results…" fill/>:<LoadMessage error={error?`${error}\nPull down to try again.`:''} retry={refresh}
      empty={eventId===undefined && !events.length?'No CESD recognition has been published yet.':undefined}/>}
    {!busy && !error && (eventId===undefined?
      events.map(row=><EventCard key={row.id} event={row} onPress={()=>setEventId(row.id)}/>):
      <><Text accessibilityRole="header" style={u.heading}>{event?.title}</Text>
        <Text style={u.body}>Official CESD recognition</Text>
        {!projects.length && <Text style={u.body}>No rewarded projects have been posted for this event.</Text>}
        {projects.map(row=><Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`View ${row.title}`}
          style={u.card} onPress={()=>setProject(row)}>
          <UpdatePhoto path={row.image_url} label={`Finished output for ${row.title}`}/>
          <Text style={u.heading}>{row.title}</Text><Text style={u.body}>By {row.creator}</Text>
          <Text style={u.small}>{row.description}</Text><Text style={u.small}>Recognized {dateLabel(row.recognition_date)}</Text>
        </Pressable>)}</>)}
    {project && <Detail title={project.title} onClose={()=>setProject(undefined)}>
      <Text style={u.heading}>Official CESD recognition</Text>
      <UpdatePhoto path={project.image_url} label={`Finished output for ${project.title}`}/>
      <Text style={u.body}>Created by {project.creator}</Text><Text style={u.body}>{project.event_name}</Text>
      <Text style={u.small}>Recognized {dateLabel(project.recognition_date)}</Text><Text style={u.body}>{project.description}</Text>
      {project.instructions.length>0 && <><Text style={u.heading}>Project instructions</Text>
        {project.instructions.map((step,index)=><Text key={index} style={u.body}>{index+1}. {step}</Text>)}</>}
    </Detail>}
  </View>;
}

export function ResidentCommunity({initialEventId,onShareProject,header,contentContainerStyle}:{
  initialEventId?:number;onShareProject:()=>void;header:React.ReactNode;contentContainerStyle:StyleProp<ViewStyle>;
}){
  const [rewarded,setRewarded]=useState(initialEventId!==undefined);
  const [rewardRevision,setRewardRevision]=useState(0);
  const [refreshing,setRefreshing]=useState(false);
  const feed=useRef<CommunityFeedHandle>(null);
  const finishRefresh=useCallback(()=>setRefreshing(false),[]);
  const selectTab=(next:boolean)=>{
    if(next===rewarded)return;
    finishRefresh();
    setRewarded(next);
  };
  const refreshCommunity=()=>{
    if(refreshing)return;
    if(rewarded){
      setRefreshing(true);
      setRewardRevision(value=>value+1);
      return;
    }
    const currentFeed=feed.current;
    if(!currentFeed)return;
    setRefreshing(true);
    void currentFeed.refresh().finally(()=>{if(feed.current===currentFeed)finishRefresh();});
  };
  return <ScrollView contentContainerStyle={[contentContainerStyle,loadingStyles.fill]} showsVerticalScrollIndicator={false}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshCommunity} colors={['#176b45']} tintColor="#176b45"/>}>
    {header}
    <Text accessibilityRole="header" style={[u.title,tabStyles.title]}>Community</Text>
    <View accessibilityRole="tablist" style={[u.row,tabStyles.row]}>
      <Chip title="Community Projects" icon={MessageCircle} style={tabStyles.button} selected={!rewarded} onPress={()=>selectTab(false)}/>
      <Chip title="Rewarded Projects" icon={Award} style={tabStyles.button} selected={rewarded} onPress={()=>selectTab(true)}/>
    </View>
    {!rewarded && <Pressable accessibilityRole="button" accessibilityLabel="Share a completed project"
      onPress={onShareProject} style={({pressed})=>[tabStyles.share,pressed && {opacity:.75}]}>
      <Text style={u.link}>Share project</Text>
    </Pressable>}
    {rewarded?<RewardedProjects initialEventId={initialEventId} refreshRevision={rewardRevision} onLoadFinished={finishRefresh}/>:
      <CommunityFeed ref={feed} showHeading={false} showRefreshButton={false}/>}
  </ScrollView>;
}

const loadingStyles=StyleSheet.create({
  fill:{flexGrow:1},
});

const tabStyles=StyleSheet.create({
  title:{marginBottom:0},
  share:{alignSelf:'flex-start',minHeight:48,justifyContent:'center',paddingHorizontal:8},
  row:{flexWrap:'nowrap',alignItems:'stretch'},
  button:{flex:1,minWidth:0,paddingHorizontal:6},
});

const announcementStyles=StyleSheet.create({
  card:{backgroundColor:'#fff',borderColor:'#dce9df',borderWidth:1,borderRadius:18,padding:14,marginBottom:10},
  header:{flexDirection:'row',alignItems:'flex-start'},
  icon:{width:38,height:38,borderRadius:12,backgroundColor:'#fff3df',alignItems:'center',justifyContent:'center'},
  copy:{flex:1,marginLeft:12},
  category:{color:'#176b45',fontSize:10,fontWeight:'800'},
  title:{color:'#1c3027',fontSize:13,fontWeight:'900',marginTop:4},
  description:{color:'#4e6559',fontSize:13,lineHeight:19,marginTop:4},
  image:{width:'100%',aspectRatio:4/3,marginTop:12,borderRadius:12,backgroundColor:'#dce9df'},
});
