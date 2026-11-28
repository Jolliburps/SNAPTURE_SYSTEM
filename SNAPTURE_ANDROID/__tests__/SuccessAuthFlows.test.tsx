import React from 'react';
import Renderer from 'react-test-renderer';
import { Modal, TextInput } from 'react-native';
import App from '../App';
import SuccessAlertDialog from '../src/SuccessAlertDialog';
import { confirmPasswordReset, getCurrentUser, loginUser, registerUser, requestPasswordReset, selectRecommendation, updatePrediction } from '../src/api';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children, SafeAreaView: jest.requireActual('react-native').View }));
jest.mock('../src/MainExperience', () => ({ MainExperience: () => null, BottomNavigation: () => null }));
jest.mock('../src/api', () => ({ getCurrentUser: jest.fn(), loginUser: jest.fn(), registerUser: jest.fn(), confirmPasswordReset: jest.fn(), requestPasswordReset: jest.fn(), selectRecommendation: jest.fn(), updatePrediction: jest.fn() }));
const findComponent = (tree: Renderer.ReactTestRenderer, name: string) => tree.root.find(node => typeof node.type === 'function' && node.type.name === name);
const press = async (tree: Renderer.ReactTestRenderer, label: string) => {
  const button = tree.root.findAllByProps({ label }).find(node => typeof node.props.onPress === 'function')!;
  expect(button).toBeDefined();
  await Renderer.act(async () => { await button.props.onPress(); });
};
beforeEach(() => { jest.clearAllMocks(); (getCurrentUser as jest.Mock).mockResolvedValue(null); });

test.each(['home','login','offline'])('loading waits for the account check before opening %s',async destination=>{
  let finish!:()=>void;
  (getCurrentUser as jest.Mock).mockImplementationOnce(()=>new Promise((resolve,reject)=>{
    finish=()=>{
      if(destination==='offline') reject(new Error('Offline'));
      else resolve(destination==='home'?{id:1,role:'regular'}:null);
    };
  }));
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<App/>);});
  expect(JSON.stringify(tree.toJSON())).toContain('Loading your account…');
  expect(tree.root.findAll(node=>typeof node.type==='function' && node.type.name==='AuthScreen')).toHaveLength(0);
  await Renderer.act(async()=>finish());
  expect(JSON.stringify(tree.toJSON())).not.toContain('Loading your account…');
  expect(findComponent(tree,destination==='home'?'MainShell':'AuthScreen')).toBeDefined();
  await Renderer.act(()=>tree.unmount());
});

test('resident policies open on both auth screens without resetting the form', async () => {
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(async () => { tree = Renderer.create(<App />); });
  const action = (label: string) => tree.root.findAllByProps({accessibilityLabel:label}).find(node => node.props.onPress)!;
  await Renderer.act(async () => action('Terms of Use').props.onPress());
  expect(JSON.stringify(tree.toJSON())).toContain('Using SNAPTURE');
  await Renderer.act(async () => tree.root.findByType(Modal).props.onRequestClose());
  await Renderer.act(async () => findComponent(tree, 'AuthScreen').props.onSwitch());
  await Renderer.act(async () => findComponent(tree, 'AuthScreen').props.setEmail('resident@example.com'));
  await Renderer.act(async () => action('Privacy Policy').props.onPress());
  expect(JSON.stringify(tree.toJSON())).toContain('Optional research sharing');
  await Renderer.act(async () => action('Close Privacy Policy').props.onPress());
  expect(findComponent(tree, 'AuthScreen').props.email).toBe('resident@example.com');
  await Renderer.act(async () => tree.unmount());
});

test('legacy recommendation navigation shows screening and cannot select an inline project',async()=>{
  (getCurrentUser as jest.Mock).mockResolvedValue({id:1,role:'regular'});
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(()=>{tree=Renderer.create(<App/>);});
  const navigate=findComponent(tree,'MainShell').props.navigate;
  await Renderer.act(()=>navigate('assessment'));
  await Renderer.act(()=>findComponent(tree,'AssessmentScreen').props.onChange({id:8,title:'Paper',decision:'paper',recommendation_choices:[{id:'wrap',title:'Old project'}],screening:{status:'needs_information',eligible:false,reasons:['Review required'],missing_information:['condition']}}));
  await Renderer.act(()=>navigate('recommendations'));
  expect(JSON.stringify(tree.toJSON())).toContain('Item screening');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Old project');
  expect(tree.root.findAllByProps({accessibilityLabel:'Proceed to Upcycling Recommendation'})).toHaveLength(0);
  expect(selectRecommendation).not.toHaveBeenCalled();expect(tree.root.findAllByType(SuccessAlertDialog)).toHaveLength(0);
  await Renderer.act(()=>tree.unmount());
});

test.each([true, false])('account creation success=%s confirms before navigating; errors remain on form', async success => {
  if (success) (registerUser as jest.Mock).mockResolvedValue({ user: { id: 1 } });
  else (registerUser as jest.Mock).mockRejectedValue(new Error('Account could not be created'));
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(() => { tree = Renderer.create(<App />); });
  await Renderer.act(async () => { findComponent(tree, 'AuthScreen').props.onSwitch(); });
  await Renderer.act(async () => { const auth = findComponent(tree, 'AuthScreen'); auth.props.setEmail('test@example.com'); auth.props.setPassword('securepass'); auth.props.setConfirmPassword('securepass'); });
  await Renderer.act(async () => { await findComponent(tree, 'AuthScreen').props.onSubmit(); });
  expect(findComponent(tree, 'AuthScreen').props.mode).toBe('register');
  expect(tree.root.findAllByType(SuccessAlertDialog)).toHaveLength(success ? 1 : 0);
  if (success) {
    await Renderer.act(async () => { tree.root.findByType(SuccessAlertDialog).props.onConfirm(); });
    expect(tree.root.findAll(node => typeof node.type === 'function' && node.type.name === 'AuthScreen')).toHaveLength(0);
  } else expect(findComponent(tree, 'AuthScreen').props.error).toBe('Account could not be created');
  await Renderer.act(async () => { tree.unmount(); });
});

test('ordinary login succeeds without a success popup', async () => {
  (loginUser as jest.Mock).mockResolvedValue({ user: { id: 1 } });
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(() => { tree = Renderer.create(<App />); });
  await Renderer.act(async () => { const auth = findComponent(tree, 'AuthScreen'); auth.props.setEmail('test@example.com'); auth.props.setPassword('securepass'); });
  await Renderer.act(async () => { await findComponent(tree, 'AuthScreen').props.onSubmit(); });
  expect(loginUser).toHaveBeenCalled();
  expect(tree.root.findAllByType(SuccessAlertDialog)).toHaveLength(0);
  await Renderer.act(async () => { tree.unmount(); });
});

test.each([true, false])('password reset success=%s confirms only the completed reset, then returns to login', async success => {
  (requestPasswordReset as jest.Mock).mockResolvedValue({ reset_token: 'test-token', detail: 'Recovery requested' });
  if (success) (confirmPasswordReset as jest.Mock).mockResolvedValue({ detail: 'Password updated' });
  else (confirmPasswordReset as jest.Mock).mockRejectedValue(new Error('Reset failed'));
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(() => { tree = Renderer.create(<App />); });
  await Renderer.act(async () => { findComponent(tree, 'AuthScreen').props.setEmail('test@example.com'); });
  await Renderer.act(async () => { findComponent(tree, 'AuthScreen').props.onForgot(); });
  await press(tree, 'Send reset code');
  expect(tree.root.findAllByType(SuccessAlertDialog)).toHaveLength(0);
  await Renderer.act(async () => { tree.root.findAllByType(TextInput).filter(node => node.props.secureTextEntry).forEach(node => node.props.onChangeText('newpassword')); });
  await press(tree, 'Reset password');
  expect(tree.root.findAllByType(SuccessAlertDialog)).toHaveLength(success ? 1 : 0);
  if (success) {
    await Renderer.act(async () => { tree.root.findByType(SuccessAlertDialog).props.onConfirm(); });
    expect(findComponent(tree, 'AuthScreen').props.mode).toBe('login');
  } else { expect(JSON.stringify(tree.toJSON())).toContain('Reset failed'); expect(tree.root.findAllByType(TextInput).find(node => node.props.secureTextEntry)?.props.value).toBe('newpassword'); }
  await Renderer.act(async () => { tree.unmount(); });
});
