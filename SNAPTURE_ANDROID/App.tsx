import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Linking,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Camera, type CameraRef, useCameraDevice, useCameraPermission, usePhotoOutput } from 'react-native-vision-camera';
import { launchImageLibrary } from 'react-native-image-picker';
import Leaf from 'lucide-react-native/icons/leaf';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import CameraIcon from 'lucide-react-native/icons/camera';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';

import { confirmPasswordReset, deleteAllPredictions, deletePrediction, getAdminOverview, getAdminPredictionDetail, getCurrentUser, getMaterials, listPredictions, loginUser, logoutUser, registerUser, requestPasswordReset, updatePrediction, type AdminOverview, type AdminPredictionDetail, type ApiUser, type MaterialGuide, type Prediction, type PredictionSummary } from './src/api';
import { BottomNavigation, MainExperience, type MainRoute } from './src/MainExperience';
import AssessmentScreen from './src/AssessmentScreen';
import ScanSession from './src/ScanSession';
import ResidentPolicies from './src/ResidentPolicies';
import {ResidentDraftAccount} from './src/residentDraft';
import AppOverview from './src/AppOverview';
import {MotionProvider,ScreenTransition} from './src/motion';
import { ScreenHeader } from './src/UpcyclingUI';
import GalleryThumbnail from './src/GalleryThumbnail';
import LoadingState from './src/LoadingState';
import {SnaptureDialogProvider,useSnaptureDialog} from './src/SnaptureDialog';
import ScreeningOutcome from './src/ScreeningOutcome';
import UpcyclingRecommendations from './src/UpcyclingRecommendations';
import SceneResults, { QualityFeedback } from './src/SceneResults';
import {MATERIAL_NAMES,SCAN_MATERIAL_NAMES,materialReview} from './src/detectionPresentation';
import { finishAppOverview } from './src/api';
import ScanPhoto from './src/ScanPhoto';
import SavedScanReview from './src/SavedScanReview';
import PasswordField from './src/PasswordField';
import BarangayPickerModal from './src/BarangayPickerModal';
import MaterialIdeaReferences from './src/MaterialIdeaReferences';
import MaterialConditionGuide from './src/MaterialConditionGuide';
import {neutralPublicText} from './src/PublicText';
import ProjectGuide from './src/ProjectGuide';
import ProjectIdeaPicker from './src/ProjectIdeaPicker';
import ProjectFlowPage from './src/ProjectFlowPage';
import { ProjectFlowContext } from './src/ProjectFlowContext';
import AdminScorecards from './src/AdminScorecards';
import { useSuccessAlert } from './src/SuccessAlertDialog';
import SwitchCamera from 'lucide-react-native/icons/switch-camera';
import Zap from 'lucide-react-native/icons/zap';
import ZapOff from 'lucide-react-native/icons/zap-off';
import CaptureGuide, {cameraGuideFrame,FramedPhotoPreview,GALLERY_FRAME} from './src/CaptureGuide';
import { createScene, deleteScene, startProject, setProjectStep, restartProject, type UserProject, type CaptureFrame, type ScanScene } from './src/api';

type Screen =
  | 'loading'
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'admin-login'
  | 'admin-dashboard'
  | 'app-overview'
  | 'home'
  | 'community'
  | 'learn'
  | 'waste'
  | 'profile'
  | 'calendar'
  | 'ideas'
  | 'material-detail'
  | 'camera'
  | 'project-guide'
  | 'project-ideas'
  | 'scene-result'
  | 'upcycling-recommendations'
  | 'scan-review'
  | 'quality'
  | 'result'
  | 'assessment'
  | 'questions'
  | 'safety'
  | 'recommendations'
  | 'history'
  | 'projects'
  | 'projects-active'
  | 'projects-completed'
  | 'saved'
  | 'settings';

const CATEGORY_LABELS: Record<string, string> = {
  [MATERIAL_NAMES.pete_bottles]: 'pete_bottles',
  [MATERIAL_NAMES.hdpe_containers]: 'hdpe_containers',
  Cardboard: 'cardboard',
  Paper: 'paper',
  'Fabric scraps': 'fabric_scraps',
  'Coconut shells': 'coconut_shells',
  'Dry wood scraps': 'dry_untreated_wood_scraps',
};

// The app follows the same strict scope as the backend.  A raw model label
// such as glass, plastic, metal, or trash is never a user-facing
// identification; the app shows the material review status instead.
const SUPPORTED_DECISIONS = new Set(Object.values(CATEGORY_LABELS));

function isSupportedPrediction(prediction: Prediction | null): boolean {
  return Boolean(
    prediction
      && SUPPORTED_DECISIONS.has(prediction.decision)
      && (
        prediction.answers?.user_confirmed_material === prediction.decision
        || (!prediction.needs_verification && prediction.confidence >= prediction.threshold)
      ),
  );
}

function displayPredictionTitle(prediction: Prediction | null): string {
  if (prediction?.waste_identifier && prediction.waste_identifier.category !== 'UNIDENTIFIED') {
    if (prediction.waste_identifier.category === 'C') return 'Hazardous Waste';
    if (!SUPPORTED_DECISIONS.has(prediction.decision)) return prediction.waste_identifier.category_label;
  }
  return isSupportedPrediction(prediction)
    ? neutralPublicText(prediction?.title || 'Supported material')
    : materialReview(prediction).title;
}

const COLORS = {
  primary: '#1b5e20', secondary: '#43a047', background: '#f7f9f5', surface: '#ffffff',
  text: '#263238', muted: '#6b7b72', border: '#d9e5dc',
};

type FollowUpPrompt = {
  title: string;
  description: string;
  options: string[];
  kind: 'resin_code' | 'wood_safety';
};

function followUpPromptFor(prediction: Prediction | null): FollowUpPrompt | null {
  if (!prediction) return null;
  const modelClass = (prediction.raw_model_class || prediction.model_class).toLowerCase();
  if (['pete_bottles', 'hdpe_containers', 'plastic'].includes(modelClass)
    && !prediction.answers?.user_confirmed_material) {
    return {
      title: 'Check the recycling code',
      description: 'Look for the recycling triangle on the bottle base or label. Choose code 1 or 2 only if you can read it. The photo alone cannot confirm the plastic type.',
      options: ['PET/PETE code 1', 'HDPE code 2', 'Not sure'],
      kind: 'resin_code',
    };
  }

  if (!isSupportedPrediction(prediction)) return null;

  if (prediction.decision === 'dry_untreated_wood_scraps') {
    return {
      title: 'One safety check',
      description: 'Wood projects depend on the surface being safe to handle. Which statement best matches the pieces?',
      options: ['No visible hazards', 'Paint, treatment, nails, or mold', 'Not sure'],
      kind: 'wood_safety',
    };
  }

  return null;
}

function App() {
  const [screen, setScreen] = useState<Screen>('loading');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [barangay, setBarangay] = useState('');
  const [adminIdentifier, setAdminIdentifier] = useState('admin');
  const [adminPassword, setAdminPassword] = useState('');
  // Keep the fast path useful without asking the user for a number. They can
  // optionally change this on the recommendations screen for a larger batch.
  const [quantity, setQuantity] = useState('1');
  const [condition, setCondition] = useState('Clean and dry');
  const [previousContents, setPreviousContents] = useState('Other / unknown');
  const [availableMaterials, setAvailableMaterials] = useState('');
  const [followUpAnswer, setFollowUpAnswer] = useState('');
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [scene, setScene] = useState<ScanScene | null>(null);
  const [savedScanId,setSavedScanId]=useState<number|null>(null);
  const [scanReviewOrigin,setScanReviewOrigin]=useState<'history'|'saved'|'projects-active'>('history');
  const [guideProject, setGuideProject] = useState<UserProject | null>(null);
  const [guideReturnScreen,setGuideReturnScreen]=useState<Screen>('home');
  const [projectFlowBusy,setProjectFlowBusy]=useState(false);
  const [recommendationTarget,setRecommendationTarget]=useState<{prediction:Prediction;returnScreen:Screen;intent:number;historyId:number|null}|null>(null);
  const recommendationIntent=useRef(Date.now());
  const openRecommendations=(value:Prediction)=>{
    const result=value.screening || value.assessment?.screening;
    if(result?.status!=='eligible' || !result.eligible)return;
    setRecommendationTarget({prediction:value,returnScreen:screen,historyId:savedScanId,intent:++recommendationIntent.current});
    setScreen('upcycling-recommendations');
  };
  const [captureFrame, setCaptureFrame] = useState<CaptureFrame | undefined>();
  const requestIdRef = useRef('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [categoryReturn, setCategoryReturn] = useState<'home' | 'waste'>('waste');
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [currentUser, setCurrentUser] = useState<ApiUser | null>(null);
  const [authError, setAuthError] = useState('');
  const { showSuccess, successDialog } = useSuccessAlert();
  const [authBusy, setAuthBusy] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [cameraReturn, setCameraReturn] = useState<Screen>('home');
  const [historyReturn,setHistoryReturn]=useState<'home'|'camera'|'profile'>('home');
  const [profileReturn,setProfileReturn]=useState<Screen>('home');
  const [rewardedEventId,setRewardedEventId]=useState<number>();
  const [personalProjectId,setPersonalProjectId]=useState<number>();
  const navigate = (next: Screen) => {
    if (next === 'assessment') setPrediction(null);
    if (next === 'camera' && screen !== 'camera' && !(screen==='history' && historyReturn==='camera')) setCameraReturn(screen);
    if(next==='history' && (screen==='home' || screen==='camera' || screen==='profile'))setHistoryReturn(screen);
    if(next==='profile' && screen!=='profile' && screen!=='settings' && !(screen==='history' && historyReturn==='profile'))setProfileReturn(screen);
    if(next==='community')setRewardedEventId(undefined);
    if(['projects','projects-active','projects-completed','saved'].includes(next))setPersonalProjectId(undefined);
    setScreen(next);
  };
  const showPersonalProject=(project:UserProject)=>{
    setPersonalProjectId(project.id);
    setScreen(project.status==='completed'?'projects-completed':'projects-active');
  };
  useEffect(() => {
    console.log('[SNAPTURE] screen:view', screen);
  }, [screen]);
  const openCategory = (label: string) => {
    setCategoryReturn(screen === 'home' || screen === 'ideas' ? 'home' : 'waste');
    setSelectedCategory(label);
    setScreen('material-detail');
  };

  useEffect(() => {
    let active = true;
    getCurrentUser().then((user) => {
      if (!active) return;
      setCurrentUser(user);
      setScreen(!user ? 'login' : user.role === 'admin' ? 'admin-dashboard' : user.overview_pending ? 'app-overview' : 'home');
    }).catch(() => {
      if (active) setScreen('login');
    });
    return () => { active = false; };
  }, []);

  const submitAuth = async (mode: 'login' | 'register') => {
    if (mode === 'login' && email.trim().toLowerCase() === 'admin') {
      setAdminIdentifier('admin');
      setAdminPassword('');
      setAuthError('');
      setAdminError('');
      setScreen('admin-login');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setAuthError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setAuthError('Enter your password.');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setAuthError('Use at least 8 characters for your password.');
      return;
    }
    if (mode === 'register' && password !== confirmPassword) {
      setAuthError('Passwords do not match. Please enter the same password twice.');
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    try {
      const payload = mode === 'login'
        ? await loginUser(email.trim(), password)
        : await registerUser(email.trim(), password, displayName.trim(), barangay.trim());
      setCurrentUser(payload.user);
      const destination=payload.user.overview_pending?'app-overview':'home';
      if (mode === 'register') showSuccess('Your SNAPTURE account has been created.', () => setScreen(destination));
      else setScreen(destination);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to complete authentication.');
    } finally {
      setAuthBusy(false);
    }
  };

  const submitAdminAuth = async () => {
    setAdminBusy(true);
    setAdminError('');
    try {
      const payload = await loginUser(adminIdentifier.trim(), adminPassword);
      if (payload.user.role !== 'admin') {
        await logoutUser();
        throw new Error('This account does not have administrator access.');
      }
      setCurrentUser(payload.user);
      setScreen('admin-dashboard');
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : 'Unable to sign in as administrator.');
    } finally {
      setAdminBusy(false);
    }
  };

  const signOut = async () => {
    await logoutUser();
    setCurrentUser(null);
    setRecommendationTarget(null);
    setPrediction(null);
    setCapturedUri(null);
    setFollowUpAnswer('');
    setQuantity('1');
    setScreen('login');
  };

  const analyzeCapturedPhoto = async () => {
    if (!capturedUri) {
      setAnalysisError('Capture a photo before analyzing.');
      return false;
    }
    setAnalysisBusy(true);
    setAnalysisError('');
    try {
      const response = await createScene(capturedUri, requestIdRef.current, captureFrame,true);
      setScene(response.scene);
      return true;
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : 'Unable to analyze this photo.');
      return false;
    } finally {
      setAnalysisBusy(false);
    }
  };

  const saveQuestionnaire = async () => {
    if (!prediction) {
      setAnalysisError('Analyze the image before answering the questions.');
      return false;
    }
    setAnalysisBusy(true);
    setAnalysisError('');
    try {
      const followUp = followUpPromptFor(prediction);
      const effectiveCondition = followUp?.kind === 'wood_safety' && followUpAnswer
        ? followUpAnswer
        : condition;
      const response = await updatePrediction(prediction.id, {
        quantity: quantity || '1',
        condition: effectiveCondition,
        previous_contents: previousContents,
        available_materials: availableMaterials,
        answers: {
          quantity: quantity || '1',
          condition: effectiveCondition,
          previous_contents: previousContents,
          available_materials: availableMaterials,
          follow_up: followUpAnswer || null,
        },
      });
      setPrediction(response.prediction);
      return true;
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : 'Unable to save the item details.');
      return false;
    } finally {
      setAnalysisBusy(false);
    }
  };

  const startAnotherScan = () => {
    setRecommendationTarget(null);
    setCapturedUri(null);
    setFollowUpAnswer('');
    setAnalysisError('');
    navigate('camera');
  };

  const continueFromResult = async () => {
    if (!prediction) return;
    setScreen('assessment');
  };
  const mainScreen=['home', 'community', 'learn', 'waste', 'profile', 'calendar', 'ideas', 'history', 'projects', 'projects-active', 'projects-completed', 'saved', 'settings'].includes(screen);
  const openSavedScan=(id:number,origin:typeof scanReviewOrigin)=>{
    setRecommendationTarget(null);
    setSavedScanId(id);
    setScanReviewOrigin(origin);
    setScreen('scan-review');
  };

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView style={styles.safeArea}>
        <MotionProvider>
        <SnaptureDialogProvider>
        <ResidentDraftAccount.Provider value={currentUser?.id}>
        <ProjectFlowContext.Provider value={project=>{setGuideReturnScreen(screen);setGuideProject(project);setScreen('project-guide');}}>
        <ScreenTransition screen={mainScreen && screen!=='history'?'resident-tabs':screen}
          enabled={screen!=='loading' && screen!=='camera' && screen!=='admin-login' && screen!=='admin-dashboard'} style={styles.screenContent}>
        {screen === 'loading' && <View style={styles.sessionLoading}>
          <Text style={styles.authBrandName}>SNAPTURE</Text>
          <LoadingState label="Loading your account…"/>
        </View>}
        {screen === 'login' && <AuthScreen mode="login" email={email} password={password} confirmPassword={confirmPassword} displayName={displayName} barangay={barangay} setEmail={value=>{setEmail(value);setAuthError('');}} setPassword={value=>{setPassword(value);setAuthError('');}} setConfirmPassword={value=>{setConfirmPassword(value);setAuthError('');}} setDisplayName={setDisplayName} setBarangay={setBarangay} onSubmit={() => submitAuth('login')} onSwitch={() => { setAuthError(''); setPassword(''); setConfirmPassword(''); navigate('register'); }} onForgot={() => { setAuthError(''); navigate('forgot-password'); }} onBack={() => { setAuthError(''); setPassword(''); setConfirmPassword(''); navigate('login'); }} error={authError} busy={authBusy} />}
        {screen === 'register' && <AuthScreen mode="register" email={email} password={password} confirmPassword={confirmPassword} displayName={displayName} barangay={barangay} setEmail={value=>{setEmail(value);setAuthError('');}} setPassword={value=>{setPassword(value);setAuthError('');}} setConfirmPassword={value=>{setConfirmPassword(value);setAuthError('');}} setDisplayName={setDisplayName} setBarangay={setBarangay} onSubmit={() => submitAuth('register')} onSwitch={() => { setAuthError(''); setPassword(''); setConfirmPassword(''); navigate('login'); }} onForgot={() => { setAuthError(''); navigate('forgot-password'); }} onBack={() => { setAuthError(''); setPassword(''); setConfirmPassword(''); navigate('login'); }} error={authError} busy={authBusy} />}
        {screen === 'forgot-password' && <ForgotPasswordScreen email={email} setEmail={setEmail} onBack={() => navigate('login')} />}
        {screen === 'admin-login' && <AdminLoginScreen identifier={adminIdentifier} password={adminPassword} setIdentifier={setAdminIdentifier} setPassword={setAdminPassword} onSubmit={submitAdminAuth} onBack={() => navigate('login')} error={adminError} busy={adminBusy} />}
        {screen === 'admin-dashboard' && <AdminDashboardScreen user={currentUser} onLogout={signOut} />}
        {screen === 'app-overview' && <AppOverview onFinish={async()=>{
          await finishAppOverview();
          setCurrentUser(user=>user?{...user,overview_pending:false}:user);
          setScreen('home');
        }}/>}
        {mainScreen && <MainShell screen={screen} navigate={navigate} historyReturn={historyReturn} user={currentUser} onUserChange={setCurrentUser} onLogout={signOut} onCategory={openCategory} onOpenScan={id=>openSavedScan(id,'history')} onOpenSavedRecommendation={id=>openSavedScan(id,screen==='projects-active'?'projects-active':'saved')}
          eventId={rewardedEventId} projectId={personalProjectId} onViewCompleted={showPersonalProject} onProfileBack={()=>setScreen(profileReturn)}
          onViewEvent={id=>{setRewardedEventId(id);setScreen('community');}} />}
        {screen==='upcycling-recommendations' && recommendationTarget && <UpcyclingRecommendations prediction={recommendationTarget.prediction} intent={recommendationTarget.intent} onBack={()=>setScreen(recommendationTarget.returnScreen)}/>}
        {screen==='scan-review' && savedScanId!==null && <SavedScanReview onOpenProject={showPersonalProject} onProceed={openRecommendations} resumeReview={recommendationTarget?.returnScreen==='scan-review' && recommendationTarget.historyId===savedScanId?recommendationTarget.prediction:undefined} key={savedScanId} id={savedScanId} openSavedMatches={scanReviewOrigin!=='history'} onBack={()=>navigate(scanReviewOrigin)} onRetry={startAnotherScan} onOpenGuide={async(value,ideaId)=>{const response=await startProject(value.id,ideaId);setGuideReturnScreen('scan-review');setGuideProject(response.project);setScreen('project-guide');}}/>}
        {screen === 'material-detail' && selectedCategory && <MaterialDetailScreen label={selectedCategory} navigate={navigate} onBack={() => navigate(categoryReturn)} />}
        {screen === 'camera' && <ScanSession onHistory={()=>navigate('history')} onBack={()=>navigate(cameraReturn)} onCancel={()=>navigate('home')} onManual={()=>{setPrediction(null);setScene(null);navigate('assessment');}} onComplete={value=>{setScene(value);setRecommendationTarget(null);setPrediction(null);setScreen('scene-result');}} renderCamera={(capture,back,hint)=><NativeCameraScreen hint={hint} onBack={back} onCaptured={capture} onManual={()=>{setPrediction(null);setScene(null);navigate('assessment');}}/>}/>}
        {screen === 'quality' && <LiveQualityScreen key={capturedUri || 'empty'} photoUri={capturedUri} frame={captureFrame} error={analysisError} analyzing={analysisBusy} onBack={() => { if (!analysisBusy) navigate('camera'); }} onContinue={async () => { if (await analyzeCapturedPhoto()) navigate('scene-result'); }} />}
        {screen === 'scene-result' && scene && <SceneResults selectedPredictionId={recommendationTarget?.returnScreen==='scene-result'?recommendationTarget.prediction.id:undefined} onProceed={openRecommendations} key={scene.id} initial={scene} onSceneChange={setScene} onBack={() => navigate('history')} onReview={(value) => { setRecommendationTarget(null); setPrediction(value); setScreen('assessment'); }} onRetry={startAnotherScan} onSaveRecommendations={()=>navigate('projects-active')} onOpenGuide={async (value, ideaId) => { const response = await startProject(value.id,ideaId); setGuideReturnScreen('scene-result');setGuideProject(response.project); setScreen('project-guide'); }} />}
        {screen === 'project-ideas' && guideProject && <ProjectFlowPage title="Upcycling ideas" scroll disabled={projectFlowBusy} backLabel="Back to current idea" onBack={()=>setScreen('project-guide')} onClose={()=>setScreen(guideReturnScreen)}><ProjectIdeaPicker project={guideProject} onBusyChange={setProjectFlowBusy} onCancel={()=>setScreen('project-guide')} onChanged={updated=>{setGuideProject(updated);setScreen('project-guide');}}/></ProjectFlowPage>}
        {screen === 'project-guide' && guideProject && <ProjectFlowPage title="Step-by-Step Guide" disabled={projectFlowBusy} backLabel="Back to recommendations" onBack={()=>setScreen(guideReturnScreen)} onClose={()=>setScreen(guideReturnScreen)}><ProjectGuide directCompletion onViewCompleted={showPersonalProject} key={guideProject.id} project={guideProject} onPhotoChange={setGuideProject} onBusyChange={setProjectFlowBusy} onChangeIdea={()=>setScreen('project-ideas')} onDone={() => navigate(guideProject.status==='completed'?'projects-completed':'projects')} onStep={async (id, index, completed) => { const response = await setProjectStep(id, index, completed); setGuideProject(response.project); return response.project; }} onRestart={async id => { const response = await restartProject(id); setGuideProject(response.project); return response.project; }} /></ProjectFlowPage>}
        {screen === 'result' && <LiveResultScreen photoUri={prediction?.image_url || null} prediction={prediction} error={analysisError} onBack={() => navigate('quality')} onContinue={continueFromResult} />}
        {screen === 'assessment' && <AssessmentScreen onProceed={openRecommendations} prediction={prediction} onChange={value=>{setRecommendationTarget(null);setPrediction(value);setScene(old=>old?{...old,items:old.items.map(item=>item.prediction.id===value.id?{...item,prediction:value}:item)}:old);}} onBack={() => navigate(scene ? 'scene-result' : prediction?.input_method === 'camera' ? 'result' : 'home')} onSaved={() => navigate('saved')} onRetry={startAnotherScan} onManualReset={() => { setRecommendationTarget(null); setPrediction(null); setScene(null); }} />}
        {screen === 'questions' && <LiveQuestionsScreen quantity={quantity} setQuantity={setQuantity} condition={condition} setCondition={setCondition} previousContents={previousContents} setPreviousContents={setPreviousContents} availableMaterials={availableMaterials} setAvailableMaterials={setAvailableMaterials} prompt={followUpPromptFor(prediction)} answer={followUpAnswer} setAnswer={setFollowUpAnswer} error={analysisError} busy={analysisBusy} onBack={() => navigate('result')} onContinue={async () => { if (await saveQuestionnaire()) navigate('safety'); }} />}
        {screen === 'safety' && <LiveSafetyScreen prediction={prediction} error={analysisError} onBack={() => navigate('questions')} onContinue={() => {if(prediction)openRecommendations(prediction);}} onRetry={startAnotherScan} />}
        {screen === 'recommendations' && prediction && <SimplePage title="Item screening" onBack={()=>navigate('assessment')}><ScreeningOutcome prediction={prediction} onProceed={openRecommendations}/></SimplePage>}
        </ScreenTransition>
        {successDialog}
        </ProjectFlowContext.Provider>
        </ResidentDraftAccount.Provider>
        </SnaptureDialogProvider>
        </MotionProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function AuthDecoratedPage({ children, contentStyle }: { children: React.ReactNode; contentStyle?: React.ComponentProps<typeof ScrollView>['contentContainerStyle'] }) {
  return <View style={styles.authDecoratedScreen}>
    <View pointerEvents="none" style={styles.authDecorationTop} />
    <View pointerEvents="none" style={styles.authDecorationBottom} />
    <ScrollView style={styles.authScroll} contentContainerStyle={contentStyle ?? styles.authPage} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  </View>;
}

function AuthScreen({ mode, email, password, confirmPassword, displayName, barangay, setEmail, setPassword, setConfirmPassword, setDisplayName, setBarangay, onSubmit, onSwitch, onForgot, onBack, error, busy }: { mode: 'login' | 'register'; email: string; password: string; confirmPassword: string; displayName: string; barangay: string; setEmail: (value: string) => void; setPassword: (value: string) => void; setConfirmPassword: (value: string) => void; setDisplayName: (value: string) => void; setBarangay: (value: string) => void; onSubmit: () => void; onSwitch: () => void; onForgot: () => void; onBack: () => void; error: string; busy: boolean }) {
  const isLogin = mode === 'login';
  const [barangayPickerOpen, setBarangayPickerOpen] = useState(false);
  const [editedNickname, setEditedNickname] = useState(false);
  const [profileDetailsOpen, setProfileDetailsOpen] = useState(false);
  const [focusedField, setFocusedField] = useState('');
  const passwordInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const confirmInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const nicknameTaken = !isLogin && error === 'Nickname already taken.';
  const showProfileDetails = profileDetailsOpen || (nicknameTaken && !editedNickname);
  const passwordsDiffer = !isLogin && confirmPassword.length > 0 && password !== confirmPassword;
  const fieldFocus = (name: string) => ({
    onFocus: () => setFocusedField(name),
    onBlur: () => setFocusedField(previous => previous === name ? '' : previous),
  });
  const fieldStyle = (name: string) => [styles.input, styles.residentAuthInput, focusedField === name && styles.residentAuthFocus];
  const submit = () => {
    if (busy) return;
    setEditedNickname(false);
    Keyboard.dismiss();
    onSubmit();
  };
  return <AuthDecoratedPage contentStyle={[styles.residentAuthContent,isLogin && styles.residentAuthCentered]}>
    <View style={styles.residentAuthLayout}>
    {!isLogin ? <Pressable accessibilityRole="button" accessibilityLabel="Back to log in" disabled={busy} onPress={onBack} style={[styles.backButton, styles.residentAuthBack]}><Text style={styles.backText}>‹</Text></Pressable> : null}
    <View style={styles.authBrandBlock}>
      <View style={styles.authBrandLogo}><Leaf size={isLogin ? 38 : 30} color="#176b45" strokeWidth={1.9} /></View>
      <Text style={styles.authBrandName}>SNAPTURE</Text>
      <Text accessibilityRole="header" style={styles.residentAuthTitle}>{isLogin ? 'Resident log in' : 'Create your account'}</Text>
      {!isLogin && <Text style={styles.residentAuthIntro}>Save your scans and projects in one place.</Text>}
    </View>
    <View>
      <Text style={styles.inputLabel}>Email address</Text>
      <TextInput accessibilityLabel="Email address" autoComplete="email" value={email} onChangeText={setEmail} editable={!busy} placeholder="you@example.com" placeholderTextColor="#63756a" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" returnKeyType="next" submitBehavior="submit" onSubmitEditing={()=>passwordInput.current?.focus()} {...fieldFocus('email')} style={fieldStyle('email')} />
      <Text style={styles.inputLabel}>Password</Text>
      <PasswordField key={`${mode}-password`} inputRef={passwordInput} label="Password" value={password} onChangeText={setPassword} editable={!busy} placeholder="Enter your password" newPassword={!isLogin} style={fieldStyle('password')}
        keyboardProps={{...fieldFocus('password'),returnKeyType:isLogin?'go':'next',submitBehavior:'submit',onSubmitEditing:isLogin?submit:()=>confirmInput.current?.focus()}} />
      {isLogin ? <Pressable accessibilityRole="button" disabled={busy} onPress={onForgot} style={styles.residentAuthLink}><Text style={styles.residentAuthLinkText}>Forgot password?</Text></Pressable> : <>
        <Text style={styles.residentAuthHint}>At least 8 characters.</Text>
        <Text style={styles.inputLabel}>Confirm password</Text>
        <PasswordField inputRef={confirmInput} label="Confirm password" value={confirmPassword} onChangeText={setConfirmPassword} editable={!busy} placeholder="Re-enter your password" newPassword style={[fieldStyle('confirm'), passwordsDiffer && styles.residentAuthInvalid]} keyboardProps={{...fieldFocus('confirm'),returnKeyType:'done'}} />
        {passwordsDiffer && <Text accessibilityLiveRegion="polite" style={styles.authError}>Passwords do not match.</Text>}
      </>}
      {!isLogin ? <>
        <Pressable accessibilityRole="button" accessibilityState={{expanded:showProfileDetails}} disabled={busy}
          onPress={() => { setEditedNickname(true); setProfileDetailsOpen(!showProfileDetails); }} style={styles.residentAuthDisclosure}>
          <Text style={styles.residentAuthSection}>Profile details (optional)</Text>
          <ChevronDown size={19} color={COLORS.primary} style={showProfileDetails && {transform:[{rotate:'180deg'}]}} />
        </Pressable>
        {showProfileDetails && <>
        <Text style={styles.inputLabel}>Nickname (optional)</Text>
        <TextInput accessibilityLabel="Nickname (optional)" value={displayName} onChangeText={value => { setDisplayName(value); setEditedNickname(true); setProfileDetailsOpen(true); }} editable={!busy} placeholder="Your nickname" placeholderTextColor="#63756a" {...fieldFocus('nickname')} style={fieldStyle('nickname')} maxLength={120} />
        {nicknameTaken && !editedNickname && <Text accessibilityRole="alert" style={styles.authError}>{error}</Text>}
        <Text style={styles.inputLabel}>Barangay (optional)</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={barangay ? `Barangay: ${barangay}` : 'Select barangay'} disabled={busy}
          onPress={() => { Keyboard.dismiss(); setBarangayPickerOpen(true); }} style={[styles.input, styles.residentAuthInput, styles.barangaySelect]}>
          <Text style={{color: barangay ? COLORS.text : COLORS.muted}}>{barangay || 'Select your barangay'}</Text>
          <ChevronDown size={19} color={COLORS.muted} />
        </Pressable>
        {barangay ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => setBarangay('')} style={styles.residentAuthLink}><Text style={styles.residentAuthLinkText}>Clear barangay</Text></Pressable> : null}
        <BarangayPickerModal visible={barangayPickerOpen} selected={barangay} onClose={() => setBarangayPickerOpen(false)} onSelect={value => { setBarangay(value); setBarangayPickerOpen(false); }} />
        </>}
      </> : null}
      {error && !nicknameTaken && !(passwordsDiffer && error.startsWith('Passwords do not match')) ? <Text accessibilityRole="alert" style={styles.authError}>{error}</Text> : null}
      <PrimaryButton label={busy ? (isLogin ? 'Logging in…' : 'Creating account…') : isLogin ? 'Log in' : 'Create account'} onPress={submit} disabled={busy} />
    </View>
    <Pressable accessibilityRole="button" disabled={busy} onPress={onSwitch} style={[styles.textButton, styles.residentAuthSwitch]}><Text style={styles.textButtonLabel}>{isLogin ? 'New to SNAPTURE? ' : 'Already have an account? '}<Text style={styles.textButtonStrong}>{isLogin ? 'Create an account' : 'Log in'}</Text></Text></Pressable>
    <ResidentPolicies registering={!isLogin} disabled={busy}/>
    </View>
  </AuthDecoratedPage>;
}

function ForgotPasswordScreen({ email, setEmail, onBack }: { email: string; setEmail: (value: string) => void; onBack: () => void }) {
  const { showSuccess, successDialog } = useSuccessAlert();
  const [step, setStep] = useState<'request' | 'confirm' | 'success'>('request');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const requestReset = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setError('Enter the email address used for your SNAPTURE account.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await requestPasswordReset(normalizedEmail);
      setToken(response.reset_token || '');
      setMessage(response.reset_token
        ? 'A local reset code was generated. It is filled in below for this development build.'
        : response.detail);
      setStep('confirm');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to start password reset.');
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async () => {
    if (!token.trim()) {
      setError('Enter the reset code sent to your email.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Your new password must contain at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await confirmPasswordReset(email.trim().toLowerCase(), token.trim(), newPassword);
      setMessage(response.detail);
      setStep('success');
      showSuccess('Your password has been updated. You can now log in with your new password.', onBack);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to reset your password.');
    } finally {
      setBusy(false);
    }
  };

  return <AuthDecoratedPage>
    <Pressable onPress={onBack} style={styles.backButton}><Text style={styles.backText}>‹</Text></Pressable>
    {successDialog}
    <Text style={styles.authTitle}>{step === 'request' ? 'Forgot password?' : step === 'confirm' ? 'Create a new password' : 'Password updated'}</Text>
    <Text style={styles.authSubtitle}>{step === 'request' ? 'Enter your email address to request account recovery.' : step === 'confirm' ? 'Use the reset code and choose a new password.' : 'Your SNAPTURE account is ready to use again.'}</Text>
    <View style={styles.formCard}>
      {step === 'request' ? <>
        <Text style={styles.inputLabel}>Email address</Text>
        <TextInput value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor="#9aa9a0" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" style={styles.input} />
        {error ? <Text style={styles.authError}>{error}</Text> : null}
        <PrimaryButton label={busy ? 'Requesting...' : 'Send reset code'} onPress={requestReset} disabled={busy || !email.trim()} />
      </> : step === 'confirm' ? <>
        {message ? <View style={styles.resetInfo}><Text style={styles.resetInfoText}>{message}</Text></View> : null}
        <Text style={styles.inputLabel}>Reset code</Text>
        <TextInput value={token} onChangeText={setToken} placeholder="Paste your reset code" placeholderTextColor="#9aa9a0" autoCapitalize="none" autoCorrect={false} style={styles.input} />
        <Text style={styles.inputLabel}>New password</Text>
        <TextInput value={newPassword} onChangeText={setNewPassword} placeholder="At least 8 characters" placeholderTextColor="#9aa9a0" secureTextEntry style={styles.input} />
        <Text style={styles.inputLabel}>Confirm new password</Text>
        <TextInput value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Re-enter your new password" placeholderTextColor="#9aa9a0" secureTextEntry style={styles.input} />
        {error ? <Text style={styles.authError}>{error}</Text> : null}
        <PrimaryButton label={busy ? 'Updating...' : 'Reset password'} onPress={confirmReset} disabled={busy || !token.trim() || !newPassword || !confirmPassword} />
        <SecondaryButton label="Use a different email" onPress={() => { setStep('request'); setToken(''); setError(''); setMessage(''); }} disabled={busy} />
      </> : <>
        <View style={styles.resetSuccess}><Text style={styles.resetSuccessTitle}>Reset complete</Text><Text style={styles.resetSuccessText}>{message || 'Your password has been updated.'}</Text></View>
        <PrimaryButton label="Back to login" onPress={onBack} />
      </>}
    </View>
  </AuthDecoratedPage>;
}

function AdminLoginScreen({ identifier, password, setIdentifier, setPassword, onSubmit, onBack, error, busy }: { identifier: string; password: string; setIdentifier: (value: string) => void; setPassword: (value: string) => void; onSubmit: () => void; onBack: () => void; error: string; busy: boolean }) {
  return <ScrollView contentContainerStyle={styles.authPage} keyboardShouldPersistTaps="handled">
    <Pressable onPress={onBack} style={styles.backButton}><Text style={styles.backText}>‹</Text></Pressable>
    <View style={styles.adminBadge}><Text style={styles.adminBadgeText}>ADMIN</Text></View>
    <Text style={styles.authTitle}>Administrator sign in</Text>
    <Text style={styles.authSubtitle}>Use your SNAPTURE administrator account to manage the system.</Text>
    <View style={styles.formCard}>
      <Text style={styles.inputLabel}>Username or email</Text>
      <TextInput accessibilityLabel="Username or email" autoComplete="username" value={identifier} onChangeText={setIdentifier} placeholder="admin" placeholderTextColor="#9aa9a0" autoCapitalize="none" style={styles.input} />
      <Text style={styles.inputLabel}>Administrator password</Text>
      <PasswordField label="Administrator password" value={password} onChangeText={setPassword} placeholder="Enter your password" style={styles.input} />
      {error ? <Text accessibilityRole="alert" style={styles.authError}>{error}</Text> : null}
      <PrimaryButton label={busy ? 'Signing in...' : 'Sign in as administrator'} onPress={onSubmit} disabled={busy || !identifier.trim() || !password} />
      <SecondaryButton label="Back to user login" onPress={onBack} disabled={busy} />
    </View>
    <Text style={styles.adminSecurityNote}>Administrator access is checked by the Django API. Regular accounts cannot open this dashboard.</Text>
  </ScrollView>;
}

function AdminDashboardScreen({ user, onLogout }: { user: ApiUser | null; onLogout: () => void }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<AdminPredictionDetail | null>(null);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadOverview = () => {
    setLoading(true);
    setError('');
    getAdminOverview().then(setOverview).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load the admin dashboard.')).finally(() => setLoading(false));
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const openRecord = async (id: number) => {
    setDetailError('');
    try {
      setSelectedRecord(await getAdminPredictionDetail(id));
    } catch (reason) {
      setDetailError(reason instanceof Error ? reason.message : 'Unable to open this record.');
    }
  };

  return <View style={styles.appPage}><ScrollView contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}>
    <View style={styles.adminHeader}><View><Text style={styles.adminEyebrow}>SNAPTURE CONTROL CENTER</Text><Text style={styles.pageTitle}>Administrator dashboard</Text><Text style={styles.pageSubtitle}>Signed in as {user?.email || 'administrator'}.</Text></View><Pressable onPress={onLogout} style={styles.adminLogout}><Text style={styles.adminLogoutText}>Log out</Text></Pressable></View>
    <View style={styles.privacyNotice}><Text style={styles.privacyNoticeTitle}>Privacy-first view</Text><Text style={styles.privacyNoticeText}>Activity is anonymized here. Open a record only when you need to evaluate a model result.</Text></View>
    <AdminScorecards />
    {error ? <View style={styles.adminErrorCard}><Text style={styles.authError}>{error}</Text><SecondaryButton label="Try again" onPress={loadOverview} disabled={loading} /></View> : null}
    {loading && !overview ? <LoadingState label="Loading dashboard…"/> : null}
    {overview ? <>
      <View style={styles.adminMetricGrid}>
        <View style={styles.adminMetricCard}><Text style={styles.adminMetricValue}>{overview.users_count}</Text><Text style={styles.adminMetricLabel}>Registered users</Text></View>
        <View style={styles.adminMetricCard}><Text style={styles.adminMetricValue}>{overview.predictions_count}</Text><Text style={styles.adminMetricLabel}>Identification results</Text></View>
        <View style={styles.adminMetricCard}><Text style={styles.adminMetricValue}>{overview.admin_count}</Text><Text style={styles.adminMetricLabel}>Administrators</Text></View>
      </View>
      <View style={styles.adminSectionHeader}><Text style={styles.sectionTitle}>Category totals</Text><Text style={styles.viewAll}>No personal data</Text></View>
      <View style={styles.categoryTotals}>{Object.entries(overview.category_counts).map(([category, count]) => <View style={styles.categoryTotalRow} key={category}><Text style={styles.categoryTotalName}>{category.replace(/_/g, ' ')}</Text><Text style={styles.categoryTotalValue}>{count}</Text></View>)}</View>
      <View style={styles.adminSectionHeader}><Text style={styles.sectionTitle}>Recent anonymized activity</Text><Pressable onPress={loadOverview}><Text style={styles.viewAll}>{loading ? 'Updating...' : 'Refresh'}</Text></Pressable></View>
      {overview.recent_predictions.length ? overview.recent_predictions.map((record) => <Pressable style={styles.adminRecord} key={record.id} onPress={() => openRecord(record.id)}><View style={styles.adminRecordIcon}><Text style={styles.adminRecordIconText}>AI</Text></View><View style={styles.historyCopy}><Text style={styles.historyTitle}>{record.title}</Text><Text style={styles.historyMeta}>{record.reference} - {new Date(record.created_at).toLocaleString()}</Text><Text style={styles.historyMeta}>{Math.round(record.confidence * 100)}% model confidence</Text></View><Text style={styles.adminRecordAction}>View</Text></Pressable>) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>No identification results yet</Text><Text style={styles.emptyText}>User analyses will appear here without personal details.</Text></View>}
      {detailError ? <Text style={styles.authError}>{detailError}</Text> : null}
      {selectedRecord ? <View style={styles.adminDetailCard}><View style={styles.adminDetailHeader}><Text style={styles.infoTitle}>Record {selectedRecord.reference}</Text><Pressable onPress={() => setSelectedRecord(null)}><Text style={styles.viewAll}>Close</Text></Pressable></View><Text style={styles.infoText}>Material: {selectedRecord.title}</Text><Text style={styles.infoText}>Model class: {selectedRecord.model_class}</Text><Text style={styles.infoText}>Confidence: {Math.round(selectedRecord.confidence * 100)}%</Text><Text style={styles.infoText}>Quantity: {selectedRecord.quantity || 'Not provided'}</Text><Text style={styles.infoText}>Condition: {selectedRecord.condition || 'Not provided'}</Text><Text style={styles.infoText}>Previous contents: {selectedRecord.previous_contents || 'Not provided'}</Text><Text style={styles.adminDetailNote}>Personal email and image are intentionally not displayed in the mobile dashboard.</Text></View> : null}
    </> : null}
  </ScrollView></View>;
}

function MainShell({ screen, navigate, onOpenScan, historyReturn, ...experience }: Omit<React.ComponentProps<typeof MainExperience>, 'screen' | 'navigate'> & {
  screen:Screen;navigate:(next:Screen)=>void;onOpenScan:(id:number)=>void;historyReturn:'home'|'camera'|'profile';
}) {
  if (screen === 'history') return <HistoryScreen navigate={navigate} onOpenScan={onOpenScan} historyReturn={historyReturn} />;
  return <MainExperience screen={screen as MainRoute} navigate={navigate} {...experience}/>;
}

function MaterialDetailScreen({ label, navigate, onBack }: { label: string; navigate: (next: Screen) => void; onBack: () => void }) {
  const [guide, setGuide] = useState<MaterialGuide | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadGuide = useCallback(() => {
    setLoading(true);
    setError('');
    getMaterials().then((response) => setGuide(response.materials.find((item) => item.label === label) || null)).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load this material guide.')).finally(() => setLoading(false));
  }, [label]);

  useEffect(() => {
    loadGuide();
  }, [loadGuide]);

  return <SimplePage title={SCAN_MATERIAL_NAMES[label] || guide?.short_title || guide?.title || 'Material guide'} onBack={onBack}>
    {guide ? <>
      <MaterialConditionGuide guide={guide}/>
      <MaterialIdeaReferences heading="Reuse & upcycling ideas" showThumbnails compactDetails
        ideas={guide.home_tutorials || []} material={guide.title} label={guide.label}/>
      <PrimaryButton label="Scan this material" onPress={() => navigate('camera')} />
    </> : loading ? <LoadingState label="Loading guide…"/> : <View style={styles.emptyState}><Text style={styles.emptyTitle}>Guide unavailable</Text>{error ? <Text style={styles.emptyText}>{error}</Text> : null}<SecondaryButton label="Try again" onPress={loadGuide} /></View>}
  </SimplePage>;
}

function toImageUri(uri: string) {
  return uri.startsWith('file://') || uri.startsWith('content://') || uri.startsWith('http://') || uri.startsWith('https://')
    ? uri
    : `file://${uri}`;
}

function NativeCameraScreen({ onBack, onCaptured, onManual, hint }: { hint?:string; onBack: () => void; onCaptured: (uri: string, frame?: CaptureFrame) => void; onManual: () => void }) {
  const [cameraPosition, setCameraPosition] = useState<'back' | 'front'>('back');
  const [flashMode, setFlashMode] = useState<'off' | 'on' | 'auto'>('off');
  const [flashStatusVisible, setFlashStatusVisible] = useState(false);
  const flashStatusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideFlashStatus = useCallback(() => {
    if (flashStatusTimer.current) clearTimeout(flashStatusTimer.current);
    flashStatusTimer.current = null;
    setFlashStatusVisible(false);
  }, []);
  useEffect(() => () => { if (flashStatusTimer.current) clearTimeout(flashStatusTimer.current); }, []);
  const device = useCameraDevice(cameraPosition);
  const cameraRef = useRef<CameraRef>(null);
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const photoOutput = usePhotoOutput({ quality: 0.85 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [guideFrame,setGuideFrame]=useState<CaptureFrame|undefined>();
  const pickingPhoto = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const torchModeRef = useRef<'on' | 'off' | null>('off');
  const flashSupported = cameraPosition === 'back' && Boolean(device?.hasFlash || device?.hasTorch);
  const torchSupported = cameraPosition === 'back' && Boolean(device?.hasTorch);

  // Keep the physical torch in sync with the selected flash mode. Auto uses
  // the capture flash only; it must not enable the continuous torch. We use
  // one controller path here so CameraX does not cancel a duplicate torch
  // request when the mode changes on Xiaomi devices.
  useEffect(() => {
    if (!cameraReady || !torchSupported) return;
    const controller = cameraRef.current?.controller;
    if (!controller) return;
    const targetTorchMode = flashMode === 'on' ? 'on' : 'off';
    if (torchModeRef.current === targetTorchMode) return;
    torchModeRef.current = targetTorchMode;
    controller.setTorchMode(targetTorchMode).catch((reason) => {
      torchModeRef.current = null;
      const message = reason instanceof Error ? reason.message : String(reason || '');
      // CameraX cancels a superseded torch request while applying a newer
      // state. That is expected during a fast mode change, not a user error.
      if (/operation.?canceled|cancelled|canceled/i.test(message)) return;
      setError(message ? `Flash could not be changed: ${message}` : 'Flash could not be changed on this device.');
    });
  }, [cameraReady, flashMode, torchSupported]);

  const capture = async () => {
    if (!device || !cameraReady || pickingPhoto.current || !guideFrame) return;
    const frameAtCapture={...guideFrame};
    pickingPhoto.current = true;
    setBusy(true);
    setError('');
    console.log('[SNAPTURE] camera:capture:start', { cameraPosition, flashMode });
    try {
      // The capture setting controls the flash at the instant the photo is taken.
      const photo = await photoOutput.capturePhotoToFile(
        { flashMode: device?.hasFlash ? flashMode : 'off' },
        {},
      );
      console.log('[SNAPTURE] camera:capture:success');
      if (active.current) onCaptured(photo.filePath,frameAtCapture);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Unable to capture a photo.';
      console.error('[SNAPTURE] camera:capture:error', message);
      setError(message);
    } finally {
      pickingPhoto.current = false;
      if (active.current) setBusy(false);
    }
  };

  const selectFromGallery = () => {
    if (pickingPhoto.current) return;
    pickingPhoto.current = true;
    setError('');
    console.log('[SNAPTURE] gallery:open');
    launchImageLibrary(
      { mediaType: 'photo', selectionLimit: 1, includeBase64: false },
      (response) => {
        pickingPhoto.current = false;
        if (!active.current) return;
        if (response.didCancel) return;
        if (response.errorCode) {
          setError(response.errorMessage || 'Unable to open the photo gallery.');
          return;
        }
        const uri = response.assets?.[0]?.uri;
        if (uri) {
          console.log('[SNAPTURE] gallery:selected');
          onCaptured(uri,{...GALLERY_FRAME});
        } else {
          setError('No photo was selected.');
        }
      },
    );
  };

  const toggleCamera = () => {
    if (pickingPhoto.current) return;
    setCameraReady(false);
    hideFlashStatus();
    if (cameraPosition === 'back') {
      cameraRef.current?.controller?.setTorchMode('off').catch(() => undefined);
      torchModeRef.current = 'off';
    }
    setCameraPosition((current) => {
      const next = current === 'back' ? 'front' : 'back';
      console.log('[SNAPTURE] camera:switch', next);
      if (next === 'front') setFlashMode('off');
      return next;
    });
  };

  const cycleFlashMode = () => {
    if (!flashSupported) {
      setError('Flash is not available on this camera. Switch to the rear camera.');
      return;
    }
    setError('');
    setFlashMode((current) => {
      const next = current === 'off' ? 'on' : current === 'on' ? 'auto' : 'off';
      console.log('[SNAPTURE] flash:mode', next);
      return next;
    });
    if (flashStatusTimer.current) clearTimeout(flashStatusTimer.current);
    setFlashStatusVisible(true);
    flashStatusTimer.current = setTimeout(() => {
      flashStatusTimer.current = null;
      setFlashStatusVisible(false);
    }, 2500);
  };

  const handleSessionError = (reason: Error) => {
    const message = reason?.message || '';
    if (/torch|flash/i.test(message)) {
      setError(`Flash could not be enabled: ${message}`);
      return;
    }
    setCameraReady(false);
    setSessionError(message || 'Camera failed to start');
    setError('The camera could not start on this device. Check Android camera privacy or device-policy settings, then try again.');
  };

  if (!hasPermission) {
    return <View style={styles.cameraPermissionPage}><Pressable onPress={onBack}><Text style={styles.cameraHeaderIcon}>Back</Text></Pressable><Text style={styles.cameraPermissionTitle}>Camera access is required</Text><Text style={styles.cameraPermissionText}>SNAPTURE needs camera access to identify a household material. Allow it in Android permissions, then try again.</Text><PrimaryButton label={canRequestPermission ? 'Allow camera' : 'Open camera settings'} onPress={() => { if (canRequestPermission) requestPermission(); else Linking.openSettings(); }} /></View>;
  }

  if (!device) {
    return <View style={styles.cameraPermissionPage}><Pressable onPress={onBack}><Text style={styles.cameraHeaderIcon}>Back</Text></Pressable><Text style={styles.cameraPermissionTitle}>Camera unavailable</Text><Text style={styles.cameraPermissionText}>{`No ${cameraPosition === 'back' ? 'rear' : 'front'} camera was detected on this device or emulator.`}</Text></View>;
  }

  if (sessionError) {
    return <View style={styles.cameraPermissionPage}><Pressable onPress={onBack}><Text style={styles.cameraHeaderIcon}>Back</Text></Pressable><Text style={styles.cameraPermissionTitle}>Camera is unavailable</Text><Text style={styles.cameraPermissionText}>Android reported that the camera is disabled by a privacy control or device policy. SNAPTURE will not continue with a broken preview. Enable camera access in Android settings, then try again.</Text>{error ? <Text style={styles.cameraError}>{error}</Text> : null}<PrimaryButton label="Try camera again" onPress={() => { setSessionError(''); setError(''); }} /><SecondaryButton label="Open camera settings" onPress={() => Linking.openSettings()} /></View>;
  }

  const flashModeLabel = flashMode === 'on' ? 'On' : flashMode === 'auto' ? 'Auto' : 'Off';
  return <View style={styles.cameraPage}>
    <View style={styles.cameraHeader}>
      <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back"
        style={({pressed})=>[styles.cameraHeaderButton,pressed && styles.cameraControlPressed]}>
        <ChevronLeft color="#fff" size={26} accessible={false}/>
      </Pressable>
      <Text accessibilityRole="header" style={styles.cameraHeaderTitle}>Scan waste</Text>
      <Pressable onPress={cycleFlashMode} disabled={!flashSupported} accessibilityRole="button"
        accessibilityLabel={flashSupported ? `Flash: ${flashModeLabel}` : 'Flash unavailable'}
        style={({pressed})=>[styles.cameraHeaderButton,!flashSupported && styles.buttonDisabled,pressed && styles.cameraControlPressed]}>
        {flashMode === 'off' ? <ZapOff color="#fff" size={24} /> : <Zap color={flashMode === 'on' ? '#ffd21f' : '#fff'} size={24} />}
        {flashMode === 'auto' ? <Text style={styles.flashAutoLetter}>A</Text> : null}
      </Pressable>
    </View>
    <View style={styles.cameraPreview} accessibilityLabel="Camera framing area" onLayout={event=>{const {width,height}=event.nativeEvent.layout;setGuideFrame(cameraGuideFrame(width,height));}}>
      <Camera ref={cameraRef} key={device.id} style={StyleSheet.absoluteFill} resizeMode="cover" implementationMode="compatible" orientationSource="interface" device={device} outputs={[photoOutput]} enableNativeTapToFocusGesture isActive={!sessionError} onStarted={() => { console.log('[SNAPTURE] camera:ready'); setCameraReady(true); }} onStopped={() => { console.log('[SNAPTURE] camera:stopped'); setCameraReady(false); }} onError={(reason) => { console.error('[SNAPTURE] camera:session_error', reason.message); handleSessionError(reason); }} />
      {guideFrame?<CaptureGuide frame={guideFrame}/>:null}
      {flashStatusVisible ? <Text accessibilityLiveRegion="polite" style={styles.flashStatus} pointerEvents="none">Flash: {flashModeLabel}</Text> : null}
    </View>
    <View style={styles.cameraFooter}>
      {error ? <Text accessibilityRole="alert" style={styles.cameraError}>{error}</Text> : null}
      <Text style={styles.cameraFrameHint}>{hint || 'Keep one whole item inside the frame.'}</Text>
      <View style={styles.cameraControls}>
        <GalleryThumbnail onPress={selectFromGallery} />
        <Pressable style={({pressed})=>[styles.shutterOuter,(busy || !cameraReady || !guideFrame) && styles.buttonDisabled,pressed && styles.cameraControlPressed]}
          onPress={capture} disabled={busy || !cameraReady || !guideFrame} accessibilityRole="button" accessibilityLabel="Take photo">
          {busy ? <ActivityIndicator color="#fff"/> : <View style={styles.shutterInner} />}
        </Pressable>
        <Pressable style={({pressed})=>[styles.cameraSwitchButton,pressed && styles.cameraControlPressed]} onPress={toggleCamera}
          accessibilityRole="button" accessibilityLabel={`Switch to ${cameraPosition === 'back' ? 'front' : 'rear'} camera`}>
          <SwitchCamera color="#fff" size={27} />
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="No photo? Choose material manually" onPress={onManual}
        style={({pressed})=>[styles.cameraManual,pressed && styles.cameraManualPressed]}>
        <Text style={styles.cameraManualLabel}>No photo? Choose material manually</Text>
      </Pressable>
    </View>
  </View>;
}

export function LiveQualityScreen({ photoUri, frame, error, analyzing, onBack, onContinue }: { photoUri: string | null; frame?:CaptureFrame; error: string; analyzing: boolean; onBack: () => void; onContinue: () => void }) {
  return <SimplePage title="Review your photo" onBack={onBack}>
    {photoUri ? frame?<FramedPhotoPreview uri={toImageUri(photoUri)} frame={frame}/>:<Image accessibilityLabel="Your captured photo" source={{uri:toImageUri(photoUri)}} style={styles.captureReviewImage} resizeMode="contain" /> : null}
    <Text style={styles.questionIntro}>{frame?'Only the area inside the border will be analyzed and saved. Keep one whole item inside it.':'Use a clear photo of one item. Review the result before using any guidance.'}</Text>
    {error ? <Text style={styles.authError}>{error}</Text> : null}
    <PrimaryButton label={analyzing ? 'Analyzing… please wait' : 'Analyze image'} onPress={onContinue} disabled={analyzing || !photoUri} />
    {analyzing ? <><LoadingState compact label="Analyzing your photo…"/><Text style={styles.privacyHint}>First analysis may take longer while the local model loads. Keep the USB/backend connection active.</Text></> : <SecondaryButton label="Retake or choose another photo" onPress={onBack} />}
  </SimplePage>;
}

function LiveResultScreen({ photoUri, prediction, error, onBack, onContinue }: { photoUri: string | null; prediction: Prediction | null; error: string; onBack: () => void; onContinue: () => void }) {
  const confidence = prediction ? `${Math.round(prediction.confidence * 100)}% model confidence` : 'No identification available';
  const needsVerification = Boolean(prediction && (prediction.needs_verification || !isSupportedPrediction(prediction)));
  const resultTitle = prediction ? displayPredictionTitle(prediction) : 'Identification unavailable';
  return <SimplePage title="Identification result" onBack={onBack}>
    <QualityFeedback quality={prediction?.image_quality} />
    <View style={styles.resultCard}>{photoUri ? <ScanPhoto path={photoUri} style={styles.photoSmall} resizeMode="cover" /> : <View style={styles.photoSmall}><Text style={styles.photoBottle}>Photo</Text></View>}<View style={styles.resultCopy}><Text style={styles.resultName}>{resultTitle}</Text><Text style={styles.resultConfidence}>{confidence}</Text>{prediction ? <Text style={[styles.supportedTag, needsVerification && styles.verificationTag]}>{needsVerification ? 'Needs verification' : 'Educational result'}</Text> : null}</View></View>
    {error ? <Text style={styles.authError}>{error}</Text> : null}
    <InfoCard title="Next step" items={['Confirm the relevant item details before receiving segregation or project guidance.', 'You can select a supported material manually if the model cannot identify it. Manual selection is not AI verification.']} />
    {prediction?<ScreeningOutcome prediction={prediction}/>:null}
    {prediction ? <PrimaryButton label="Check details and assessment" onPress={onContinue} /> : <SecondaryButton label="Retake photo" onPress={onBack} />}
  </SimplePage>;
}

function LiveQuestionsScreen({ quantity, setQuantity, condition, setCondition, previousContents, setPreviousContents, availableMaterials, setAvailableMaterials, prompt, answer, setAnswer, error, busy, onBack, onContinue }: { quantity: string; setQuantity: (value: string) => void; condition: string; setCondition: (value: string) => void; previousContents: string; setPreviousContents: (value: string) => void; availableMaterials: string; setAvailableMaterials: (value: string) => void; prompt?: FollowUpPrompt | null; answer?: string; setAnswer?: (value: string) => void; error: string; busy: boolean; onBack: () => void; onContinue: () => void }) {
  if (prompt) {
    return <SimplePage title={prompt.title} onBack={onBack}>
      <Text style={styles.questionIntro}>{prompt.description}</Text>
      <View style={styles.choiceList}>{prompt.options.map((choice) => <Choice key={choice} label={choice} selected={answer === choice} onPress={() => setAnswer?.(choice)} />)}</View>
      <Text style={styles.optionalHint}>This is the only follow-up we need. You can choose “Not sure” and continue.</Text>
      {error ? <Text style={styles.authError}>{error}</Text> : null}
      <PrimaryButton label={busy ? 'Saving...' : 'Continue'} onPress={onContinue} disabled={busy || !answer} />
    </SimplePage>;
  }
  return <SimplePage title="Tell us about the item" onBack={onBack}><Text style={styles.questionIntro}>These answers support item condition and safety screening.</Text><Text style={styles.inputLabel}>How many items do you have?</Text><TextInput value={quantity} onChangeText={setQuantity} placeholder="Example: 10" placeholderTextColor="#9aa9a0" keyboardType="number-pad" style={styles.input} /><Text style={styles.inputLabel}>What is their current condition?</Text><View style={styles.choiceList}>{['Clean and dry', 'Needs cleaning', 'Damaged or cracked', 'Not sure'].map((choice) => <Choice key={choice} label={choice} selected={condition === choice} onPress={() => setCondition(choice)} />)}</View><Text style={styles.inputLabel}>What was the previous content?</Text><View style={styles.choiceList}>{['Water or beverage', 'Food or oil', 'Chemical or cleaning product', 'Other / unknown'].map((choice) => <Choice key={choice} label={choice} selected={previousContents === choice} onPress={() => setPreviousContents(choice)} />)}</View>{error ? <Text style={styles.authError}>{error}</Text> : null}<PrimaryButton label={busy ? 'Saving details...' : 'Continue to safety check'} onPress={onContinue} disabled={busy || !quantity.trim()} /></SimplePage>;
}

function LiveSafetyScreen({ prediction, error, onBack, onContinue, onRetry }: { prediction: Prediction | null; error: string; onBack: () => void; onContinue: () => void; onRetry: () => void }) {
  const supported = isSupportedPrediction(prediction);
  const title = supported ? 'Review the safety notes' : 'Needs additional review';
  const identification = prediction ? displayPredictionTitle(prediction) : 'Not available';
  if (!supported) {
    return <SimplePage title="Try another item" onBack={onBack}><View style={styles.safetyCard}><View style={styles.safetyIcon}><Text style={styles.safetyIconText}>!</Text></View><Text style={styles.safetyTitle}>This item is not supported</Text><Text style={styles.safetyDescription}>SNAPTURE cannot provide reliable reuse guidance for this result. Try one clear photo of a supported material.</Text></View><InfoCard title="Identification" items={[identification, `Confidence: ${prediction ? `${Math.round(prediction.confidence * 100)}%` : 'Not available'}`]} />{error ? <Text style={styles.authError}>{error}</Text> : null}<PrimaryButton label="Try another item" onPress={onRetry} /></SimplePage>;
  }
  return <SimplePage title="Safety check" onBack={onBack}><View style={styles.safetyCard}><View style={styles.safetyIcon}><Text style={styles.safetyIconText}>OK</Text></View><Text style={styles.safetyTitle}>{title}</Text><Text style={styles.safetyDescription}>This is educational decision support based on the image, model output, and information you provided. It is not a safety certification.</Text></View><InfoCard title="Evidence summary" items={[`Identification: ${identification}`, `Confidence: ${prediction ? `${Math.round(prediction.confidence * 100)}%` : 'Not available'}`, `Condition: ${prediction?.condition || 'User-provided'}`]} /><View style={styles.disclaimer}><Text style={styles.disclaimerText}>{error || 'Do not use this result for food-contact, chemical, structural, or medical decisions.'}</Text></View>{prediction?<ScreeningOutcome prediction={prediction} onProceed={onContinue}/>:null}</SimplePage>;
}

function HistoryScreen({ navigate, onOpenScan, historyReturn }: { navigate: (next: Screen) => void; onOpenScan:(id:number)=>void; historyReturn:'home'|'camera'|'profile' }) {
  const showDialog=useSnaptureDialog();
  const [records, setRecords] = useState<PredictionSummary[]>([]);
  const [missingPhotos,setMissingPhotos]=useState<Record<number,boolean>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading,setLoading]=useState(true);

  const loadHistory = () => {
    setError('');
    setLoading(true);
    listPredictions().then(setRecords).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load your history.')).finally(()=>setLoading(false));
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const removeRecord = (record: PredictionSummary) => {
    showDialog('Delete this scan?', record.scene_id?'This deletes the photo and all detected item results within this scan. Started projects remain.':'The saved image, result, and answers will be permanently removed from your account.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          if(record.scene_id)await deleteScene(record.scene_id);
          else await deletePrediction(record.id);
          setRecords((current) => current.filter((row) => row.id !== record.id));
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : 'Unable to delete this scan.');
        } finally {
          setBusy(false);
        }
      } },
    ]);
  };

  const clearHistory = () => {
    if (!records.length) return;
    showDialog('Clear all scans?', 'This permanently deletes your saved images, results, and answers. Other users are not affected.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear all', style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          await deleteAllPredictions();
          setRecords([]);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : 'Unable to clear your history.');
        } finally {
          setBusy(false);
        }
      } },
    ]);
  };

  const backLabel={home:'Home',camera:'Scan Material',profile:'Profile'}[historyReturn];
  return <View style={styles.appPage}><ScrollView contentContainerStyle={[styles.pageContent,{paddingTop:8}]} showsVerticalScrollIndicator={false}>
    <ScreenHeader backLabel={backLabel} backAccessibilityLabel={`Back to ${backLabel}`} onBack={() => navigate(historyReturn)} />
    <View style={styles.pageHeaderRow}><View style={{flex:1,minWidth:0}}><Text style={[styles.pageTitle,{marginTop:0}]}>Scan History</Text><Text style={[styles.pageSubtitle,{lineHeight:21,marginBottom:16}]}>Your saved photos and item assessments.</Text></View>{records.length ? <Pressable accessibilityRole="button" accessibilityLabel="Clear all saved scans" style={styles.historyClear} onPress={clearHistory} disabled={busy}><Text style={styles.deleteLink}>Clear all</Text></Pressable> : null}</View>
    {error ? <><Text style={styles.authError}>{error}</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry scan history" onPress={loadHistory}><Text style={styles.historyBackText}>Try again</Text></Pressable></> : null}
    <View style={styles.privacyNotice}><Text style={styles.privacyNoticeTitle}>Your history is private</Text><Text style={styles.privacyNoticeText}>Scans stay attached to your account until you choose to delete them.</Text></View>
    {loading?<LoadingState label="Loading saved scans…"/>:null}
    {!loading && records.length === 0 && !error ? <View style={[styles.emptyState,styles.scanEmptyState]}><View style={styles.scanEmptyIcon}><CameraIcon size={30} color={COLORS.primary}/></View><Text style={styles.emptyTitle}>Your scan history starts here</Text><Text style={styles.emptyText}>Scan a household item to identify its material and get guidance. Your results will be saved here.</Text><View style={styles.scanEmptyAction}><PrimaryButton label="Scan an object" onPress={() => navigate('camera')} /></View></View> : records.map(record => {
      const photo=record.original_image_url || record.image_url;
      const flagLabel=record.history_flag ? scanHistoryFlagLabels[record.history_flag] : undefined;
      return <View style={styles.historyRow} key={record.id}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Open saved scan: ${record.title}${flagLabel ? `. ${flagLabel}` : ''}`} accessibilityHint="View this scan's original photo and saved results" style={styles.historyOpen} onPress={()=>onOpenScan(record.id)}>
          {photo && !missingPhotos[record.id]?<ScanPhoto accessibilityLabel={`Photo preview for scan ${record.id}`} path={photo} resizeMode="contain" style={styles.historyThumbnail} onError={()=>setMissingPhotos(previous=>({...previous,[record.id]:true}))}/>:<View style={styles.historyPhotoFallback}><Text style={styles.historyMeta}>{record.input_method==='manual'?'No photo · manual assessment':'Photo unavailable · tap to view saved results'}</Text></View>}
          <View style={styles.historyScanCopy}>
            <Text style={styles.historyTitle}>{record.title}</Text>
            {flagLabel ? <View style={styles.historyFlag}><TriangleAlert size={15} color="#784717"/><Text style={styles.historyFlagText}>{flagLabel}</Text></View> : null}
            <Text style={styles.historyMeta}>{new Date(record.created_at).toLocaleString()}{(record.item_count ?? 0)>1?` · ${record.item_count} detected items`:''}</Text>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Delete saved scan ${record.id}`} style={styles.historyDelete} onPress={()=>removeRecord(record)} disabled={busy}><Text style={styles.deleteLink}>Delete</Text></Pressable>
      </View>;
    })}
  </ScrollView><BottomNavigation active="home" navigate={navigate} /></View>;
}

const scanHistoryFlagLabels = {
  special_handling: 'Needs special handling',
  out_of_scope: 'Outside the 7 upcycling categories',
  needs_review: 'Material needs review',
};

function SimplePage({ title, onBack, children }: { title: string; onBack: () => void; children: React.ReactNode }) {
  return <View style={styles.appPage}><ScrollView contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}><View style={styles.innerHeader}><Pressable onPress={onBack}><Text style={styles.innerBack}>‹</Text></Pressable><Text style={styles.innerTitle}>{title}</Text><View style={styles.headerSpacer} /></View>{children}</ScrollView></View>;
}

function InfoCard({ title, items }: { title: string; items: string[] }) {
  return <View style={styles.infoCard}><Text style={styles.infoTitle}>{title}</Text>{items.map((item) => <View style={styles.infoRow} key={item}><Text style={styles.infoBullet}>✓</Text><Text style={styles.infoText}>{item}</Text></View>)}</View>;
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable style={[styles.choice, selected && styles.choiceSelected]} onPress={onPress}><View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>{selected && <View style={styles.radioInner} />}</View><Text style={styles.choiceText}>{label}</Text></Pressable>;
}

function PrimaryButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable style={[styles.primaryButton, disabled && styles.buttonDisabled]} onPress={onPress} disabled={disabled}><Text style={styles.primaryButtonText}>{label}</Text></Pressable>;
}

function SecondaryButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable style={[styles.secondaryButton, disabled && styles.buttonDisabled]} onPress={onPress} disabled={disabled}><Text style={styles.secondaryButtonText}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  screenContent: { flex: 1 },
  sessionLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  primaryButton: { minHeight: 52, borderRadius: 16, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, marginTop: 16 },
  primaryButtonText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  buttonDisabled: { opacity: 0.45 },
  secondaryButton: { minHeight: 52, borderRadius: 16, borderWidth: 1.5, borderColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, marginTop: 12 },
  secondaryButtonText: { color: COLORS.primary, fontWeight: '800', fontSize: 15 },
  textButton: { paddingVertical: 18, zIndex: 2 },
  textButtonLabel: { color: COLORS.muted, fontSize: 13 },
  textButtonStrong: { color: COLORS.primary, fontWeight: '800' },
  authDecoratedScreen: { flex: 1, backgroundColor: COLORS.background, overflow: 'hidden' },
  authScroll: { flex: 1, zIndex: 1 },
  authPage: { padding: 24, paddingBottom: 50 },
  authDecorationTop: { position: 'absolute', top: -24, left: -18, width: 150, height: 110, borderBottomRightRadius: 120, backgroundColor: '#dcedd2', opacity: 0.9 },
  authDecorationBottom: { position: 'absolute', bottom: -40, right: -24, width: 170, height: 130, borderTopLeftRadius: 140, backgroundColor: '#dcedd2', opacity: 0.8 },
  residentAuthContent: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 18, paddingBottom: 28 },
  residentAuthCentered: { justifyContent: 'center' },
  residentAuthLayout: { alignSelf: 'center', width: '100%', maxWidth: 440 },
  residentAuthBack: { width: 44, height: 44, marginBottom: 4 },
  authBrandBlock: { alignItems: 'center', marginBottom: 8 },
  authBrandLogo: { width: 60, height: 60, borderRadius: 18, backgroundColor: '#dcefe1', alignItems: 'center', justifyContent: 'center' },
  authBrandName: { color: COLORS.primary, fontSize: 18, fontWeight: '900', letterSpacing: 1.2, marginTop: 9 },
  residentAuthTitle: { color: COLORS.text, fontSize: 28, lineHeight: 36, fontWeight: '800', textAlign: 'center', marginTop: 14 },
  residentAuthIntro: { color: '#53695e', fontSize: 14, lineHeight: 20, marginTop: 4, textAlign: 'center' },
  residentAuthHint: { color: '#53695e', fontSize: 13, lineHeight: 19, marginTop: 5 },
  residentAuthDisclosure: { minHeight: 44, marginTop: 12, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, borderColor: COLORS.border },
  residentAuthSection: { flexShrink: 1, color: COLORS.primary, fontSize: 14, fontWeight: '700' },
  residentAuthInvalid: { borderColor: '#b3261e' },
  residentAuthInput: { backgroundColor: '#fff', borderColor: '#a2b8ac', minHeight: 52 },
  residentAuthFocus: { borderColor: '#176b45', backgroundColor: '#fcfffd' },
  residentAuthLink: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 },
  residentAuthLinkText: { color: COLORS.primary, fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  residentAuthSwitch: { minHeight: 44, justifyContent: 'center', paddingVertical: 9, alignItems: 'center' },
  backButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#eaf2eb', alignItems: 'center', justifyContent: 'center', marginBottom: 28 },
  backText: { color: COLORS.primary, fontSize: 32, lineHeight: 32 },
  authTitle: { color: COLORS.text, fontSize: 30, fontWeight: '900' },
  authSubtitle: { color: COLORS.muted, fontSize: 15, marginTop: 8, marginBottom: 28 },
  authError: { color: '#b3261e', fontSize: 13, lineHeight: 19, marginTop: 12 },
  forgotButton: { alignSelf: 'flex-end', paddingVertical: 10, paddingLeft: 12 },
  forgotText: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  resetInfo: { backgroundColor: '#eef7ef', borderRadius: 11, borderWidth: 1, borderColor: '#cce2cf', padding: 11, marginTop: 8 },
  resetInfoText: { color: '#42634c', fontSize: 12, lineHeight: 17 },
  resetSuccess: { backgroundColor: '#eef7ef', borderRadius: 14, borderWidth: 1, borderColor: '#b7dcbf', padding: 16, marginTop: 8 },
  resetSuccessTitle: { color: COLORS.primary, fontSize: 16, fontWeight: '900', marginBottom: 5 },
  resetSuccessText: { color: '#42634c', fontSize: 13, lineHeight: 18 },
  formCard: { backgroundColor: COLORS.surface, padding: 18, borderRadius: 22, borderWidth: 1, borderColor: COLORS.border },
  adminBadge: { alignSelf: 'flex-start', backgroundColor: '#fff4cf', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 14 },
  adminBadgeText: { color: '#8a6912', fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  adminSecurityNote: { color: COLORS.muted, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 18, paddingHorizontal: 12 },
  inputLabel: { color: COLORS.text, fontSize: 14, fontWeight: '800', marginTop: 16, marginBottom: 8 },
  input: { minHeight: 50, borderWidth: 1, borderColor: COLORS.border, borderRadius: 13, paddingHorizontal: 14, color: COLORS.text, backgroundColor: '#fbfdfb' },
  barangaySelect: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  appPage: { flex: 1, backgroundColor: COLORS.background },
  pageContent: { padding: 20, paddingBottom: 96 },
  adminHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 },
  adminEyebrow: { color: '#8a6912', fontSize: 10, fontWeight: '900', letterSpacing: 1.1, marginBottom: 4 },
  adminLogout: { borderWidth: 1, borderColor: '#e3b8b2', borderRadius: 12, paddingHorizontal: 11, paddingVertical: 8, marginTop: 4 },
  adminLogoutText: { color: '#b3261e', fontSize: 11, fontWeight: '800' },
  adminMetricGrid: { flexDirection: 'row', gap: 10, marginBottom: 5 },
  adminMetricCard: { flex: 1, backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 14, minHeight: 92, justifyContent: 'space-between' },
  adminMetricValue: { color: COLORS.primary, fontSize: 26, fontWeight: '900' },
  adminMetricLabel: { color: COLORS.muted, fontSize: 11, lineHeight: 15 },
  adminSectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 11 },
  categoryTotals: { backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 12 },
  categoryTotalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  categoryTotalName: { color: COLORS.text, fontSize: 12, textTransform: 'capitalize' },
  categoryTotalValue: { color: COLORS.primary, fontSize: 12, fontWeight: '900' },
  adminRecord: { backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 12, flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  adminRecordIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#e6f4df', alignItems: 'center', justifyContent: 'center' },
  adminRecordIconText: { color: COLORS.primary, fontWeight: '900', fontSize: 12 },
  adminRecordAction: { color: COLORS.primary, fontSize: 11, fontWeight: '900' },
  adminDetailCard: { backgroundColor: '#eef8ef', borderRadius: 18, borderWidth: 1, borderColor: '#b7dcbf', padding: 16, marginTop: 14 },
  adminDetailHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  adminDetailNote: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginTop: 12 },
  adminErrorCard: { backgroundColor: '#fff1ef', borderRadius: 16, borderWidth: 1, borderColor: '#f1c2bd', padding: 14, marginBottom: 12 },
  privacyNotice: { backgroundColor: '#eef7ef', borderRadius: 16, borderWidth: 1, borderColor: '#cce2cf', padding: 14, marginBottom: 15 },
  privacyNoticeTitle: { color: COLORS.primary, fontSize: 13, fontWeight: '900', marginBottom: 4 },
  privacyNoticeText: { color: '#42634c', fontSize: 12, lineHeight: 18 },
  scanEmptyState: { paddingHorizontal: 22, paddingTop: 26, paddingBottom: 22, marginTop: 8, alignItems: 'flex-start' },
  scanEmptyIcon: { width: 58, height: 58, borderRadius: 18, backgroundColor: '#e4f3e8', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  scanEmptyAction: { alignSelf: 'stretch', marginTop: 20 },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '900' },
  viewAll: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  categoryIcon: { width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  categoryIconText: { color: COLORS.primary, fontSize: 25 },
  libraryNote: { color: '#77621d', backgroundColor: '#fff6d8', borderRadius: 12, padding: 11, fontSize: 12, lineHeight: 17, marginTop: 12 },
  privacyHint: { color: COLORS.muted, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 12, paddingHorizontal: 10 },
  supportedTag: { alignSelf: 'flex-start', color: COLORS.primary, backgroundColor: '#e0f1e3', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 9, fontSize: 10, fontWeight: '800', marginTop: 7 },
  verificationTag: { color: '#8a6912', backgroundColor: '#fff1c9' },
  cameraPage: { flex: 1, backgroundColor: '#08150f' },
  cameraPermissionPage: { flex: 1, backgroundColor: '#08150f', padding: 24, justifyContent: 'center' },
  cameraPermissionTitle: { color: '#fff', fontSize: 25, fontWeight: '900', marginTop: 25 },
  cameraPermissionText: { color: '#d7e6dc', fontSize: 15, lineHeight: 22, marginTop: 12 },
  cameraHeader: { paddingHorizontal: 12, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', backgroundColor: '#08150f', zIndex: 2, elevation: 2 },
  cameraHeaderButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  cameraControlPressed: { opacity: .68 },
  cameraHeaderIcon: { color: '#fff', fontSize: 28 },
  cameraHeaderTitle: { flex: 1, color: '#fff', fontSize: 16, lineHeight: 22, fontWeight: '800', textAlign: 'center' },
  flashIcon: { color: '#fff', fontSize: 36, lineHeight: 40, fontWeight: '900' },
  flashIconActive: { color: '#ffd21f' },
  flashAutoLetter: { position: 'absolute', right: 3, bottom: 4, color: '#fff', fontSize: 12, lineHeight: 16, fontWeight: '900' },
  flashStatus: { position: 'absolute', top: 22, alignSelf: 'center', color: '#fff', fontSize: 16, fontWeight: '700', zIndex: 3, backgroundColor: '#0009', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  cameraPreview: { flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  cameraFooter: { backgroundColor: '#08150f', paddingTop: 8, paddingBottom: 10, gap: 8, zIndex: 2, elevation: 2 },
  cameraFrameHint: { color: '#e2eee6', fontSize: 13, lineHeight: 18, textAlign: 'center', paddingHorizontal: 16 },
  captureReviewImage: {width:'100%',height:230,borderRadius:18},
  cameraModes: { flexDirection: 'row', justifyContent: 'center', gap: 12, paddingTop: 14 },
  cameraMode: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  cameraModeText: { color: '#c9d7ce', fontSize: 13 }, cameraModeSelected: { color: '#ffd21f', fontWeight: '800' },
  cameraManual: { alignSelf: 'center', maxWidth: '92%', minHeight: 44, paddingHorizontal: 14, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#204334', borderColor: '#8dbca2', borderWidth: 1, borderRadius: 10 },
  cameraManualPressed: { backgroundColor: '#2c5743' },
  cameraManualLabel: { color: '#f1fff6', fontSize: 12, lineHeight: 18, fontWeight: '700', textAlign: 'center' },
  cameraControls: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'flex-start' },
  cameraError: { color: '#ffd7d2', textAlign: 'center', fontSize: 12, paddingHorizontal: 24, paddingTop: 8 },
  galleryButton: { alignItems: 'center', width: 82 },
  galleryIcon: { color: '#fff', fontSize: 18 },
  photoModeLabel: { color: '#ffd21f', fontSize: 14, fontWeight: '800', marginBottom: 8 },
  shutterOuter: { width: 72, height: 72, borderRadius: 36, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff' },
  cameraSwitchButton: { alignItems: 'center', justifyContent: 'center', width: 90, minHeight: 72 },
  cameraSwitchIcon: { color: '#fff', fontSize: 38, lineHeight: 42, fontWeight: '400' },
  innerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  innerBack: { fontSize: 35, color: COLORS.primary, lineHeight: 35 },
  innerTitle: { flex: 1, color: COLORS.text, fontSize: 20, fontWeight: '900', marginLeft: 12 },
  headerSpacer: { width: 30 },
  photoPlaceholder: { height: 230, backgroundColor: '#e5eee8', borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  photoPreview: { width: '100%', height: '100%', borderRadius: 20 },
  photoBottle: { color: COLORS.primary, fontSize: 78 },
  goodBadge: { position: 'absolute', right: 12, bottom: 12, backgroundColor: '#e0f1e3', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7 },
  goodBadgeText: { color: COLORS.primary, fontWeight: '800', fontSize: 11 },
  checkList: { backgroundColor: COLORS.surface, borderRadius: 18, padding: 16, marginTop: 16, borderWidth: 1, borderColor: COLORS.border },
  checkRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 7 },
  checkCircle: { width: 21, height: 21, borderRadius: 11, backgroundColor: '#e0f1e3', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  checkMark: { color: COLORS.primary, fontSize: 13, fontWeight: '900' },
  checkText: { color: COLORS.text, fontSize: 13, flex: 1 },
  resultCard: { backgroundColor: COLORS.surface, borderRadius: 18, padding: 14, flexDirection: 'row', borderWidth: 1, borderColor: COLORS.border },
  photoSmall: { width: 85, height: 85, borderRadius: 15, backgroundColor: '#e5eee8', alignItems: 'center', justifyContent: 'center' },
  resultCopy: { flex: 1, marginLeft: 13, justifyContent: 'center' },
  resultName: { color: COLORS.text, fontSize: 18, fontWeight: '900' },
  resultConfidence: { color: COLORS.muted, fontSize: 12, marginTop: 5 },
  infoCard: { backgroundColor: COLORS.surface, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: COLORS.border, marginTop: 14 },
  infoTitle: { color: COLORS.text, fontSize: 15, fontWeight: '900', marginBottom: 7 },
  infoRow: { flexDirection: 'row', marginVertical: 5 },
  infoBullet: { color: COLORS.secondary, fontWeight: '900', marginRight: 8 },
  infoText: { color: COLORS.text, fontSize: 13, flex: 1, lineHeight: 18 },
  questionIntro: { color: COLORS.muted, lineHeight: 20, marginBottom: 3 },
  choiceList: { gap: 8 },
  choice: { minHeight: 48, borderRadius: 13, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center' },
  choiceSelected: { borderColor: COLORS.secondary, backgroundColor: '#eaf5eb' },
  radioOuter: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: '#99aaa0', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  radioOuterSelected: { borderColor: COLORS.primary },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.primary },
  choiceText: { color: COLORS.text, fontSize: 13 },
  safetyCard: { backgroundColor: '#e8f5e9', borderRadius: 21, padding: 22, alignItems: 'center', borderWidth: 1, borderColor: '#b7dcbf' },
  safetyIcon: { width: 54, height: 54, borderRadius: 27, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  safetyIconText: { color: '#fff', fontSize: 28, fontWeight: '900' },
  safetyTitle: { color: COLORS.primary, fontSize: 19, fontWeight: '900', marginTop: 12 },
  safetyDescription: { color: '#42634c', textAlign: 'center', lineHeight: 19, marginTop: 8 },
  disclaimer: { backgroundColor: '#fff6d8', borderRadius: 16, padding: 15, marginTop: 14 },
  disclaimerText: { color: '#77621d', lineHeight: 19, fontSize: 12 },
  recommendationBanner: { backgroundColor: COLORS.primary, borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  bannerIcon: { color: '#fff', fontSize: 30, marginRight: 12 },
  bannerCopy: { flex: 1 },
  bannerTitle: { color: '#fff', fontSize: 16, fontWeight: '900' },
  bannerSubtitle: { color: '#d7efdc', fontSize: 12, marginTop: 4 },
  recommendationSelected: { borderColor: COLORS.secondary, backgroundColor: '#f0f9f1' },
  projectQuantity: { color: COLORS.muted, fontSize: 10, lineHeight: 14, marginTop: 4 },
  optionalPanel: { backgroundColor: '#f4f8f4', borderRadius: 16, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: COLORS.border },
  optionalLabel: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  optionalHint: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginTop: 6 },
  quantityChoices: { flexDirection: 'row', gap: 8, marginTop: 10 },
  quantityChoice: { flex: 1, minHeight: 40, borderRadius: 11, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' },
  quantityChoiceSelected: { borderColor: COLORS.secondary, backgroundColor: '#eaf5eb' },
  quantityChoiceText: { color: COLORS.muted, fontSize: 12, fontWeight: '800' },
  quantityChoiceTextSelected: { color: COLORS.primary },
  radio: { color: COLORS.primary, fontSize: 20 },
  pageTitle: { color: COLORS.text, fontSize: 28, fontWeight: '900', marginTop: 12 },
  pageSubtitle: { color: COLORS.muted, fontSize: 14, marginTop: 6, marginBottom: 22 },
  pageHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start',gap:12 },
  historyClear: { minHeight: 44, justifyContent: 'center', paddingLeft: 10 },
  historyBackText: { color: COLORS.primary, fontSize: 13, fontWeight: '800' },
  deleteLink: { color: '#b3261e', fontSize: 12, fontWeight: '900', paddingVertical: 14, paddingLeft: 12 },
  historyRow: { backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 12, marginBottom: 14 },
  historyOpen:{minHeight:56,paddingVertical:4},
  historyThumbnail:{width:'88%',height:150,alignSelf:'center',borderRadius:12,backgroundColor:'#f0f4ed',marginVertical:12},
  historyPhotoFallback:{minHeight:80,borderRadius:12,backgroundColor:'#e5eee8',padding:16,justifyContent:'center'},
  historyScanCopy:{marginTop:12},
  historyFlag:{alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:6,marginTop:6,paddingHorizontal:8,paddingVertical:4,borderRadius:8,backgroundColor:'#fff2dd'},
  historyFlagText:{flexShrink:1,color:'#784717',fontSize:12,fontWeight:'700'},
  historyDelete:{minHeight:44,justifyContent:'center',alignSelf:'flex-end',paddingHorizontal:8},
  historyCopy: { flex: 1, marginLeft: 12 },
  historyTitle: { color: COLORS.text, fontWeight: '900', fontSize: 14 },
  historyMeta: { color: COLORS.muted, fontSize: 11, marginTop: 4 },
  emptyState: { backgroundColor: COLORS.surface, borderRadius: 20, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: COLORS.border, marginTop: 8 },
  emptyIcon: { color: COLORS.secondary, fontSize: 44 },
  emptyTitle: { color: COLORS.text, fontSize: 17, fontWeight: '900', marginTop: 12 },
  emptyText: { color: COLORS.muted, textAlign: 'center', lineHeight: 19, marginTop: 7 },
  infoTitleSpacing: { marginTop: 16 },
});

export default App;
