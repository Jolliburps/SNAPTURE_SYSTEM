import React from 'react';
import {AccessibilityInfo,RefreshControl, ScrollView} from 'react-native';
import Renderer from 'react-test-renderer';
import {MainExperience} from '../src/MainExperience';
import {getLocalUpdates,type LocalUpdate} from '../src/localUpdates';
import {MotionProvider} from '../src/motion';

jest.mock('../src/localUpdates', () => ({getLocalUpdates: jest.fn()}));

function announcements(title: string):LocalUpdate[] {
  return [{id:'update-1',title,category:'Announcement',description:'Store dry cardboard away from rain.',
    publishedAt:'2026-11-23T00:00:00Z',imageUrl:'/api/cesd/files/announcements/1/'}];
}

afterEach(() => jest.restoreAllMocks());

test.each([false,true])('Home refresh and scroll work with reduced motion set to %s', async reducedMotion => {
  jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(reducedMotion);
  const request = getLocalUpdates as jest.Mock;
  let finishRefresh!: (page: LocalUpdate[]) => void;
  request.mockReset()
    .mockResolvedValueOnce(announcements('Keep cardboard dry'))
    .mockImplementationOnce(() => new Promise(resolve => {finishRefresh = resolve;}))
    .mockResolvedValueOnce(announcements('New collection notice'));
  const navigate = jest.fn();
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(async () => {
    tree = Renderer.create(<MotionProvider><MainExperience screen="home" navigate={navigate} user={null}
      onUserChange={jest.fn()} onCategory={jest.fn()} onLogout={jest.fn()}/></MotionProvider>);
  });

  const home = tree.root.findAllByProps({accessibilityRole: 'tab', accessibilityLabel: 'Home'})
    .find(node => typeof node.props.onPress === 'function')!;
  const scroll = tree.root.findByType(ScrollView).instance;
  const refreshControl = () => tree.root.findByType(RefreshControl);
  const updateAction = (title: string) => tree.root.findAllByProps({accessibilityLabel: `View ${title}`})
    .find(node => typeof node.props.onPress === 'function');
  expect(request).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByProps({accessibilityLabel: 'Photo for Keep cardboard dry'})
    .some(node => node.props.source?.uri.endsWith('/api/cesd/files/announcements/1/'))).toBe(true);
  expect(tree.root.findAllByProps({accessibilityLabel: 'Refresh community feed'})).toHaveLength(0);

  await Renderer.act(async () => { home.props.onPress(); });
  expect(scroll.scrollTo).toHaveBeenCalledWith({y: 0, animated: !reducedMotion});
  expect(navigate).not.toHaveBeenCalled();
  expect(refreshControl().props.refreshing).toBe(true);
  expect(tree.root.findAllByProps({children:'Loading updates…'}).length).toBeGreaterThan(0);
  expect(request).toHaveBeenCalledTimes(2);
  await Renderer.act(async () => { finishRefresh(announcements('Updated notice')); });
  expect(refreshControl().props.refreshing).toBe(false);
  expect(tree.root.findAllByProps({children:'Loading updates…'})).toHaveLength(0);
  expect(updateAction('Updated notice')).toBeDefined();

  await Renderer.act(async () => { refreshControl().props.onRefresh(); });
  expect(request).toHaveBeenCalledTimes(3);
  expect(updateAction('New collection notice')).toBeDefined();
  await Renderer.act(() => tree.unmount());
});
