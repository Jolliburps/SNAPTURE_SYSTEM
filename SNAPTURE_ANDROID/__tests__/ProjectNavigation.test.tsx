import React, { useState } from 'react';
import Renderer from 'react-test-renderer';
import { MainExperience, type MainRoute } from '../src/MainExperience';
import ProjectPanels from '../src/ProjectPanels';

jest.mock('../src/ProjectPanels', () => jest.fn(() => null));
jest.mock('../src/localUpdates', () => ({ getLocalUpdates: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/upcyclingApi', () => ({ upcyclingRequest: jest.fn().mockResolvedValue({posts: [], next_before: null}) }));
jest.mock('../src/api', () => ({
  getMaterials: jest.fn().mockResolvedValue({ materials: [] }),
  getLearningInformation: jest.fn().mockResolvedValue({entries: []}),
  getPredictionOverview: jest.fn().mockResolvedValue({ predictions: [], total_count: 0 }),
  listSavedPredictions: jest.fn().mockResolvedValue([]),
  listProjects: jest.fn().mockResolvedValue([]),
}));

function Harness({ initial }: { initial: MainRoute }) {
  const [screen, navigate] = useState(initial);
  return <MainExperience screen={screen} navigate={navigate} user={null} onUserChange={jest.fn()} onCategory={jest.fn()} onLogout={jest.fn()} />;
}

test.each([['projects-completed','completed'],['saved','saved']] as const)('the %s route opens the %s filter immediately',async(initial,filter)=>{
  let tree!:Renderer.ReactTestRenderer;
  await Renderer.act(async()=>{tree=Renderer.create(<Harness initial={initial}/>);});
  expect(tree.root.findByType(ProjectPanels).props.section).toBe('projects');
  expect(tree.root.findByType(ProjectPanels).props.initialFilter).toBe(filter);
  await Renderer.act(()=>tree.unmount());
});

test('Waste has no separate photo history shortcut and Profile opens the unified scan history', async () => {
  const navigate = jest.fn();
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(async () => { tree = Renderer.create(<MainExperience screen="waste" navigate={navigate} user={null} onUserChange={jest.fn()} onCategory={jest.fn()} onLogout={jest.fn()} />); });
  expect(JSON.stringify(tree.toJSON())).not.toContain('Photo scan history');
  await Renderer.act(async () => { tree.update(<MainExperience screen="profile" navigate={navigate} user={null} onUserChange={jest.fn()} onCategory={jest.fn()} onLogout={jest.fn()} />); });
  const label = tree.root.findAll(node => node.props.children === 'Scan history')[0];
  let parent = label.parent;
  let action: Renderer.ReactTestInstance | null = null;
  while (parent) {
    if (typeof parent.props.onPress === 'function') action = parent;
    parent = parent.parent;
  }
  expect(action).not.toBeNull();
  await Renderer.act(async () => { action!.props.onPress(); });
  expect(navigate).toHaveBeenCalledWith('history');
  await Renderer.act(async () => { tree.unmount(); });
});

test.each([['home', 'HomePage'],['profile', 'ProfilePage']] as const)('the Projects destination opens the project collection from %s', async (initial, page) => {
  let tree!: Renderer.ReactTestRenderer;
  await Renderer.act(async () => { tree = Renderer.create(<Harness initial={initial} />); });
  const findPage = (name: string) => tree.root.findAll(node => typeof node.type === 'function' && node.type.name === name);
  const projectsTab=tree.root.findAllByProps({accessibilityRole:'tab',accessibilityLabel:'Projects'}).find(node=>node.props.onPress)!;
  await Renderer.act(async () => { projectsTab.props.onPress(); });
  expect(findPage(page)).toHaveLength(0);
  const panel=tree.root.findByType(ProjectPanels);
  expect(panel.props.initialFilter).toBe('completed');
  expect(panel.props.collectionHeader).toBeDefined();
  await Renderer.act(()=>tree.unmount());
});

test('Home shows updates, Community shows the feed and both views, and Learn opens the library',async()=>{
  let tree!:Renderer.ReactTestRenderer;
  const props={navigate:jest.fn(),user:null,onUserChange:jest.fn(),onCategory:jest.fn(),onLogout:jest.fn()};
  await Renderer.act(async()=>{tree=Renderer.create(<MainExperience {...props} screen="home"/>);});
  const text=(label:string)=>tree.root.findAll(node=>node.props.children===label);
  expect(text('Announcements').length).toBeGreaterThan(0);
  expect(text('Community Feed')).toHaveLength(0);
  expect(text('My scans')).toHaveLength(0);
  expect(text('My projects')).toHaveLength(0);
  await Renderer.act(async()=>tree.update(<MainExperience {...props} screen="community"/>));
  expect(text('Community Projects').length).toBeGreaterThan(0);
  expect(text('Rewarded Projects').length).toBeGreaterThan(0);
  expect(text('Community Feed')).toHaveLength(0);
  expect(text('Share project').length).toBeGreaterThan(0);
  await Renderer.act(async()=>tree.update(<MainExperience {...props} screen="profile"/>));
  const json=JSON.stringify(tree.toJSON());expect(json).toContain('My scans');expect(json).toContain('My projects');expect(json).toContain('Barangay Residence');
  await Renderer.act(async()=>tree.update(<MainExperience {...props} screen="learn"/>));
  expect(JSON.stringify(tree.toJSON())).toContain('CESD reference library');
  await Renderer.act(()=>tree.unmount());
});
