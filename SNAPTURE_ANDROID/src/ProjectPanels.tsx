import React, { useEffect, useMemo, useRef, useState } from 'react';
import LoadingState from './LoadingState';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {useSnaptureDialog} from './SnaptureDialog';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import Bookmark from 'lucide-react-native/icons/bookmark';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import FolderOpen from 'lucide-react-native/icons/folder-open';
import Lightbulb from 'lucide-react-native/icons/lightbulb';
import Search from 'lucide-react-native/icons/search';
import X from 'lucide-react-native/icons/x';

import type { UserProject } from './api';
import ProjectGuide from './ProjectGuide';
import {Action,PrivatePhoto,u} from './UpcyclingUI';
import ProjectIdeaPicker from './ProjectIdeaPicker';
import { activeProjectsSorted, isSavedRecommendationDraft, type SavedEntry } from './projectData';
import {isPhotoLibraryIdea} from './recommendationOrder';

type Props = {
  section: 'projects' | 'saved';
  initialFilter?: 'all' | 'active' | 'completed' | 'saved';
  projects: UserProject[];
  projectsLoading: boolean;
  projectsError: string;
  saved: SavedEntry[];
  savedLoading: boolean;
  savedError: string;
  onClose: () => void;
  onStart: (predictionId: number) => Promise<UserProject>;
  onStep: (projectId: number, stepIndex: number, completed: boolean) => Promise<UserProject>;
  onRestart: (projectId: number) => Promise<UserProject>;
  onShowProjects: () => void;
  onProjectChange?: (project:UserProject,replacedId:number)=>void;
  onRemove?: (id:number)=>Promise<void>;
  onOpenSavedRecommendation?: (id:number)=>void;
  initialProjectId?: number;
  onViewCompleted?: (project:UserProject)=>void;
  onRetry?: () => void;
  collectionHeader?: React.ReactNode;
};

const GREEN = '#176b45';
const TEXT = '#1c3027';
const MUTED = '#708178';
const LINE = '#dce9df';

function ProgressBar({ percent }: { percent: number }) {
  return <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.max(0, Math.min(100, percent))}%` }]} /></View>;
}

function ProjectCard({ project, onPress }: { project: UserProject; onPress: () => void }) {
  const title=project.completion_title || project.title;
  return <Pressable style={styles.listCard} accessibilityRole="button" onPress={onPress} accessibilityLabel={`Open ${title}`}>
    <View style={project.completion_photo_url?{width:74,marginRight:10}:styles.art}>{project.completion_photo_url?<PrivatePhoto compact path={project.completion_photo_url} label={`${title}: finished output`}/>:<FolderOpen size={27} color={GREEN}/>}</View>
    <View style={styles.cardCopy}>
      <Text style={styles.cardTitle} numberOfLines={1}>{title}</Text>
      <Text style={styles.cardSub} numberOfLines={1}>{project.material}</Text>
      {project.status!=='completed' && <View style={styles.progressLine}><ProgressBar percent={project.progress_percent} /></View>}
      <Text style={styles.tiny}>{project.status === 'completed'
        ? `Completed${project.completed_at?` · ${new Date(project.completed_at).toLocaleDateString()}`:''}`
        : `${project.completed_count} of ${project.total_steps} ${project.total_steps===1?'step':'steps'}`}</Text>
      {project.status==='completed' && project.completion_id?<Text style={styles.smallGreen}>{project.community_post_id?'Shared':'Private'}</Text>:null}
    </View><ChevronRight size={18} color={GREEN} />
  </Pressable>;
}

function BlankState({ title, body }: { title: string; body: string }) {
  return <View style={styles.empty}><FolderOpen size={28} color={GREEN} /><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.muted}>{body}</Text></View>;
}

export default function ProjectPanels({ section, initialFilter = 'all', projects, projectsLoading, projectsError, saved, savedLoading, savedError, onClose, onStart, onStep, onRestart, onShowProjects, onProjectChange, onRemove, onOpenSavedRecommendation,initialProjectId,onViewCompleted,onRetry,collectionHeader }: Props) {
  const [detail, setDetail] = useState<SavedEntry | null>(null);
  const [guideId, setGuideId] = useState<number | null>(initialProjectId ?? null);
  const [changingProject,setChangingProject]=useState<UserProject|null>(null);
  const ideaBusy=useRef(false);
  const [ideaSaving,setIdeaSaving]=useState(false);
  const showDialog=useSnaptureDialog();
  const [filter, setFilter] = useState<'all' | 'active' | 'completed' | 'saved'>(initialFilter);
  const [search, setSearch] = useState('');
  const [materialFilter, setMaterialFilter] = useState('All');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const removalLock=useRef(false);
  const [removing,setRemoving]=useState(false);
  const confirmRemoval=(item:UserProject)=>{
    const completed=item.status==='completed';
    const label=completed?'Delete project':'Abandon project';
    showDialog(label+'?', completed
      ?`Delete “${item.title}” and its saved photos? Its Community Feed post will also be removed if shared.`
      :`Remove “${item.title}” and its saved progress photos? You can start the idea again later.`,[
      {text:'Cancel',style:'cancel'},
      {text:label,style:'destructive',onPress:async()=>{
        if(removalLock.current || !onRemove)return;
        removalLock.current=true;
        setRemoving(true);
        setActionError('');
        try{await onRemove(item.id);setGuideId(null);}
        catch(error){setActionError(error instanceof Error?error.message:'Could not remove the project.');}
        finally{removalLock.current=false;setRemoving(false);}
      }},
    ]);
  };
  useEffect(() => { setDetail(null); setGuideId(initialProjectId ?? null); setChangingProject(null); setFilter(initialFilter); setSearch(''); setMaterialFilter('All'); setActionError(''); }, [section, initialFilter, initialProjectId]);

  const active = useMemo(() => activeProjectsSorted(projects), [projects]);
  const completed = useMemo(() => projects.filter((project) => project.status === 'completed').slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at)), [projects]);
  const shown = filter === 'active' ? active : filter === 'completed' ? completed : [...active, ...completed];
  const savedScans = useMemo(() => onOpenSavedRecommendation
    ? projects.filter(isSavedRecommendationDraft).sort((a,b)=>b.updated_at.localeCompare(a.updated_at))
    : [], [projects,onOpenSavedRecommendation]);
  const savedPhotoIdeas = useMemo(() => saved.filter(({idea}) => idea && isPhotoLibraryIdea(idea)), [saved]);
  const materials = useMemo(() => ['All', ...Array.from(new Set([...savedPhotoIdeas.map((entry) => entry.record.title), ...savedScans.map(project=>project.material)]))], [savedPhotoIdeas,savedScans]);
  const visibleScans = savedScans.filter(project =>
    (materialFilter === 'All' || project.material === materialFilter)
    && `${project.title} ${project.material}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const draftCard=(project:typeof savedScans[number])=><Pressable key={`scan-${project.id}`} accessibilityRole="button" style={styles.listCard} onPress={()=>onOpenSavedRecommendation?.(project.source_prediction_id)}>
    <View style={styles.art}><Bookmark size={24} color={GREEN}/></View>
    <View style={styles.cardCopy}><Text style={styles.cardTitle}>{project.title}</Text><Text style={styles.cardSub}>View saved recommendations</Text></View>
    <ChevronRight size={18} color={GREEN}/>
  </Pressable>;
  const visibleSaved = savedPhotoIdeas.filter((entry) =>
    (materialFilter === 'All' || entry.record.title === materialFilter)
    && `${entry.idea?.title || ''} ${entry.record.title}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const project = projects.find((item) => item.id === guideId);
  const started = detail && projects.find((item) => item.source_prediction_id === detail.record.id && item.recommendation_id === detail.record.selected_recommendation);

  const openGuide = (item: UserProject) => {
    setGuideId(item.id);
    setActionError('');
  };
  const back = () => {
    if(ideaBusy.current)return;
    if(changingProject){setGuideId(changingProject.id);setChangingProject(null);return;}
    if (guideId !== null) { setGuideId(null); setActionError(''); return; }
    if (detail) { setDetail(null); setActionError(''); return; }
    onClose();
  };
  const start = async () => {
    if (!detail) return;
    setBusy(true); setActionError('');
    try { openGuide(await onStart(detail.record.id)); setDetail(null); }
    catch (error) { setActionError(error instanceof Error ? error.message : 'Unable to start project.'); }
    finally { setBusy(false); }
  };


  const title = changingProject?'Upcycling ideas':project ? 'Step-by-Step Guide' : detail ? 'Saved idea' : section === 'projects' ? filter==='completed'?'Projects completed':'My projects' : 'My projects';
  const inPage=section==='projects' && collectionHeader!==undefined;
  const viewingDetails=!!(changingProject || project || detail);
  const collection=<ScrollView style={inPage?styles.flowViewport:undefined} contentContainerStyle={[styles.body,inPage && styles.collectionPage]} showsVerticalScrollIndicator={false}>
    {collectionHeader}
    {inPage && <Text accessibilityRole="header" style={u.title}>Projects</Text>}
    <View style={[styles.filters,styles.projectFilters]}>{(['all','active','completed','saved'] as const).map((value) => {
      const label=value === 'active' ? 'In Progress' : value === 'all' ? 'All' : value === 'saved' ? 'Saved ideas' : 'Completed';
      return <Pressable key={value} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected:filter===value}}
        style={[styles.filterChip, styles.projectFilterChip, filter === value && styles.filterSelected]} onPress={() => setFilter(value)}>
        <Text style={[styles.filterText, styles.projectFilterText, filter === value && styles.filterTextSelected]}>{label}</Text>
      </Pressable>;
    })}</View>
    {filter==='saved'?<>
      <Text style={styles.muted}>Recommendations you saved after scanning.</Text>
      <View style={styles.search}><Search size={18} color={MUTED} /><TextInput value={search} onChangeText={setSearch} placeholder="Search saved ideas" placeholderTextColor={MUTED} style={styles.searchInput} /></View>
      <ScrollView horizontal style={styles.materialFilterScroll} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>{materials.map((value) => <Pressable key={value} style={[styles.filterChip, materialFilter === value && styles.filterSelected]} onPress={() => setMaterialFilter(value)}><Text style={[styles.filterText, materialFilter === value && styles.filterTextSelected]}>{value}</Text></Pressable>)}</ScrollView>
      {savedError ? <><Text accessibilityRole="alert" style={styles.error}>{savedError}</Text>{onRetry && <Action title="Try again" onPress={onRetry}/>}</> : null}
      {visibleScans.map(draftCard)}
      {visibleSaved.map((entry) => <Pressable key={entry.record.id} style={styles.listCard} onPress={() => setDetail(entry)}><View style={styles.art}><Bookmark size={24} color={GREEN} /></View><View style={styles.cardCopy}><Text style={styles.cardTitle} numberOfLines={1}>{entry.idea?.title || 'Saved recommendation'}</Text><Text style={styles.cardSub} numberOfLines={1}>From {entry.record.title}</Text><Text style={styles.smallGreen}>{projects.some((item) => item.source_prediction_id === entry.record.id && item.recommendation_id === entry.record.selected_recommendation) ? 'Started' : 'Saved for later'}</Text></View><ChevronRight size={18} color={GREEN} /></Pressable>)}
      {!visibleSaved.length && !visibleScans.length ? (savedLoading || projectsLoading ? <LoadingState label="Loading saved ideas…" fill={inPage}/> : <BlankState title="No saved projects yet" body={savedError || projectsError ? 'Reconnect to load saved recommendations.' : 'Save recommendations after scanning to find them here.'} />) : null}
    </>:<>
      {projectsError ? <><Text accessibilityRole="alert" style={styles.error}>{projectsError}</Text>{onRetry && <Action title="Try again" onPress={onRetry}/>}</> : null}
      {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
      {shown.map((item) => <ProjectCard key={item.id} project={item} onPress={() => openGuide(item)} />)}
      {filter!=='completed'?savedScans.map(draftCard):null}
      {!projectsError && !shown.length && (filter==='completed' || !savedScans.length)?(projectsLoading ? <LoadingState label="Loading projects…" fill={inPage}/> : <BlankState title={filter === 'completed' ? 'No completed projects yet.' : 'No projects in progress yet.'} body="Scan a material to start your first project." />):null}
    </>}
  </ScrollView>;
  const content=<>
        <View style={styles.handle} />
        <View style={styles.header}>
          {project || detail || changingProject ? <Pressable onPress={back} disabled={ideaSaving} accessibilityLabel="Back" hitSlop={10}><ArrowLeft size={22} color={TEXT} /></Pressable> : <View style={styles.headerSpace} />}
          <Text style={styles.title}>{title}</Text>
          <Pressable onPress={()=>{if(!ideaBusy.current){if(inPage)back();else onClose();}}} disabled={ideaSaving} accessibilityLabel="Close" hitSlop={10}><X size={22} color={TEXT} /></Pressable>
        </View>

        {changingProject?<ScrollView testID="project-panel-ideas-scroll" style={styles.flowViewport} contentContainerStyle={[styles.body,styles.flowContent]} showsVerticalScrollIndicator><ProjectIdeaPicker project={changingProject} onCancel={back} onBusyChange={value=>{ideaBusy.current=value;setIdeaSaving(value);}} onChanged={updated=>{onProjectChange?.(updated,changingProject.id);setChangingProject(null);setGuideId(updated.id);}}/></ScrollView>:project ? <ProjectGuide directCompletion onViewCompleted={onViewCompleted} key={project.id} project={project} renderFooter={onRemove?(guideBusy)=><View>{actionError?<Text accessibilityRole="alert" style={styles.error}>{actionError}</Text>:null}<Action title={project.status==='completed'?'Delete project':'Abandon project'} variant="danger" disabled={guideBusy || removing} onPress={()=>confirmRemoval(project)}/></View>:undefined} onPhotoChange={updated=>onProjectChange?.(updated,updated.id)} onStep={onStep} onRestart={onRestart} onBusyChange={value=>{ideaBusy.current=value;setIdeaSaving(value);}} onChangeIdea={onProjectChange?value=>{setChangingProject(value);setGuideId(null);}:undefined} onDone={() => { setGuideId(null); setDetail(null); setFilter(project.status==='completed'?'completed':'active'); if (section !== 'projects' && project.status==='completed') onShowProjects(); }} /> : detail ? <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={styles.detailArtwork}><Lightbulb size={45} color={GREEN} /></View>
          <Text style={styles.detailTitle}>{detail.idea?.title || 'Saved recommendation'}</Text>
          <Text style={styles.smallGreen}>From {detail.record.title}</Text>
          <Text style={styles.description}>{detail.idea?.summary || 'Details for this older saved recommendation are unavailable.'}</Text>
          {detail.idea ? <><Text style={styles.sectionTitle}>Materials needed</Text>{detail.idea.materials.map((material, index) => <View key={`${index}-${material}`} style={styles.materialRow}><Text style={styles.muted}>• {material}</Text></View>)}<Text style={styles.sectionTitle}>{detail.idea.steps.length} text steps</Text>{detail.idea.safety_note ? <View style={styles.note}><Text style={styles.noteText}>{detail.idea.safety_note}</Text></View> : null}</> : null}
          {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
          {detail.idea?.steps.length ? <Pressable style={styles.primaryButton} onPress={started ? () => { openGuide(started); setDetail(null); } : start} disabled={busy}><Text style={styles.primaryText}>{busy ? 'Starting…' : started ? 'Continue project' : 'Start project'}</Text><ChevronRight size={18} color="#fff" /></Pressable> : null}
          <Text style={styles.footnote}>A saved idea enters My Projects only when you start it.</Text>
        </ScrollView> : section === 'projects' ? collection : <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Text style={styles.muted}>Recommendations you selected after scanning. A separate favorite toggle is not available yet.</Text>
          <View style={styles.search}><Search size={18} color={MUTED} /><TextInput value={search} onChangeText={setSearch} placeholder="Search saved ideas" placeholderTextColor={MUTED} style={styles.searchInput} /></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>{materials.map((value) => <Pressable key={value} style={[styles.filterChip, materialFilter === value && styles.filterSelected]} onPress={() => setMaterialFilter(value)}><Text style={[styles.filterText, materialFilter === value && styles.filterTextSelected]}>{value}</Text></Pressable>)}</ScrollView>
          {savedError ? <Text style={styles.error}>{savedError}</Text> : null}
          {visibleSaved.length ? visibleSaved.map((entry) => <Pressable key={entry.record.id} style={styles.listCard} onPress={() => setDetail(entry)}><View style={styles.art}><Bookmark size={24} color={GREEN} /></View><View style={styles.cardCopy}><Text style={styles.cardTitle} numberOfLines={1}>{entry.idea?.title || 'Saved recommendation'}</Text><Text style={styles.cardSub} numberOfLines={1}>From {entry.record.title}</Text><Text style={styles.smallGreen}>{projects.some((item) => item.source_prediction_id === entry.record.id && item.recommendation_id === entry.record.selected_recommendation) ? 'Started' : 'Saved for later'}</Text></View><ChevronRight size={18} color={GREEN} /></Pressable>) : savedLoading ? <LoadingState label="Loading saved ideas…"/> : <BlankState title={search || materialFilter !== 'All' ? 'No matching ideas' : 'No saved projects yet'} body={savedError ? 'Reconnect to load selected recommendations.' : 'Select a recommendation after scanning to save it here.'} />}
        </ScrollView>}
  </>;
  const sheet=<Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={back}>
    <View style={styles.scrim}><View style={styles.scrimTouch}/><View style={[styles.sheet,(project || changingProject) && styles.flowSheet]}>{content}</View></View>
  </Modal>;
  return inPage?<>{collection}{viewingDetails && sheet}</>:sheet;
}

const styles = StyleSheet.create({
  flowSheet:{height:'89%'},flowViewport:{flex:1,minHeight:0},flowContent:{flexGrow:1},
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#09191299' },
  scrimTouch: { flex: 1 },
  sheet: { maxHeight: '89%', minHeight: 380, backgroundColor: '#fff', borderTopLeftRadius: 23, borderTopRightRadius: 23, paddingTop: 9 },
  handle: { width: 42, height: 4, borderRadius: 3, alignSelf: 'center', backgroundColor: '#c7ccc9', marginBottom: 13 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 13, gap: 10 },
  headerSpace: { width: 22 },
  title: { flex: 1, color: TEXT, fontWeight: '900', fontSize: 19 },
  body: { paddingHorizontal: 20, paddingBottom: 35 },
  collectionPage:{flexGrow:1,paddingTop:10,paddingBottom:116},
  materialFilterScroll:{flexGrow:0},
  muted: { color: MUTED, fontSize: 12, lineHeight: 18 },
  filters: { flexDirection: 'row', gap: 8, paddingVertical: 16, paddingRight: 15 },
  projectFilters: { flexWrap: 'wrap', gap: 6, paddingRight: 0 },
  projectFilterChip: { minHeight: 40, paddingHorizontal: 11 },
  projectFilterText: { fontSize: 12 },
  filterChip: { borderRadius: 20, backgroundColor: '#f3f6f3', minHeight: 34, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  filterSelected: { backgroundColor: GREEN },
  filterText: { color: TEXT, fontSize: 11, fontWeight: '700' },
  filterTextSelected: { color: '#fff' },
  listCard: { flexDirection: 'row', alignItems: 'center', padding: 11, borderRadius: 16, borderColor: LINE, borderWidth: 1, marginBottom: 10, minHeight: 82 },
  art: { width: 60, height: 60, borderRadius: 12, backgroundColor: '#e7f3e9', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  artLarge: { width: 68, height: 68, borderRadius: 15, backgroundColor: '#e7f3e9', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  cardCopy: { flex: 1 },
  cardTitle: { color: TEXT, fontSize: 13, fontWeight: '900' },
  cardSub: { color: MUTED, fontSize: 11, marginTop: 3 },
  tiny: { color: MUTED, fontSize: 10, marginTop: 5 },
  smallGreen: { color: GREEN, fontSize: 11, fontWeight: '800', marginTop: 6 },
  progressLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  progressTrack: { height: 7, borderRadius: 7, flex: 1, backgroundColor: '#e5ebe6', overflow: 'hidden', marginVertical: 6 },
  progressFill: { height: '100%', backgroundColor: '#219653', borderRadius: 7 },
  empty: { borderRadius: 16, borderColor: LINE, borderWidth: 1, padding: 19, alignItems: 'center', marginTop: 8 },
  emptyTitle: { color: TEXT, fontSize: 14, fontWeight: '900', marginTop: 10, marginBottom: 5 },
  search: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: LINE, borderRadius: 13, paddingHorizontal: 12, marginTop: 15 },
  searchInput: { flex: 1, minHeight: 43, color: TEXT, marginLeft: 8 },
  projectIntro: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  detailTitle: { color: TEXT, fontSize: 20, fontWeight: '900', lineHeight: 26 },
  sectionTitle: { color: TEXT, fontSize: 14, fontWeight: '900', marginTop: 17, marginBottom: 8 },
  note: { padding: 12, borderRadius: 13, backgroundColor: '#fff4df', marginTop: 15 },
  noteText: { color: '#735719', fontSize: 11, lineHeight: 17 },
  stepRow: { flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: 13, marginVertical: 3 },
  stepRowActive: { backgroundColor: '#e9f6ed' },
  stepNumber: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#e9eeea', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  stepDone: { backgroundColor: GREEN },
  stepNumberText: { color: TEXT, fontSize: 11, fontWeight: '900' },
  stepTitle: { color: TEXT, fontSize: 12, fontWeight: '800' },
  instruction: { padding: 13, borderColor: LINE, borderWidth: 1, borderRadius: 14, marginTop: 15 },
  instructionText: { color: TEXT, fontSize: 12, lineHeight: 19 },
  primaryButton: { backgroundColor: GREEN, borderRadius: 13, minHeight: 47, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 18 },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  stepActions: { flexDirection: 'row', gap: 9, marginTop: 9 },
  secondaryButton: { flex: 1, borderWidth: 1, borderColor: GREEN, borderRadius: 12, minHeight: 43, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: GREEN, fontSize: 12, fontWeight: '800' },
  footnote: { color: MUTED, fontSize: 10, lineHeight: 15, marginTop: 16 },
  detailArtwork: { height: 130, borderRadius: 16, backgroundColor: '#e7f3e9', alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  description: { color: TEXT, fontSize: 12, lineHeight: 19, marginTop: 14 },
  materialRow: { paddingVertical: 7, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: LINE },
  error: { color: '#a12622', fontSize: 12, lineHeight: 18, marginVertical: 8 },
});
