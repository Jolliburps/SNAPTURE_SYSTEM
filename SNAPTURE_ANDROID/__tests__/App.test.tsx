/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';
import { BottomNavigation } from '../src/MainExperience';

test('renders correctly', async () => {
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<App />);
  });
});

test('uses the four approved destinations in the existing bottom navigation', async () => {
  const navigate = jest.fn();
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<BottomNavigation active="home" navigate={navigate} />);
  });
  const tabs = renderer.root.findAllByProps({ accessibilityRole: 'tab' });
  const labels=['Home','Learn','Community','Projects'];
  expect([...new Set(tabs.map((tab) => tab.props.accessibilityLabel))]).toEqual(labels);
  const scan=renderer.root.findAllByProps({accessibilityRole:'button',accessibilityLabel:'Camera'}).find(node=>node.props.onPress);
  expect(scan).toBeDefined();
  await ReactTestRenderer.act(() => {
    for(const label of labels)tabs.find(tab=>tab.props.accessibilityLabel===label && tab.props.onPress)!.props.onPress();
    scan!.props.onPress();
  });
  expect(navigate.mock.calls).toEqual([...labels.map(label=>[label.toLowerCase()]),['camera']]);
});
