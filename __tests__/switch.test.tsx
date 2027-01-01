import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Switch } from '../src/components/switch';
import { useAppTheme } from '../src/contexts/theme-context';

jest.mock('../src/contexts/theme-context', () => ({ useAppTheme: jest.fn() }));
jest.mock('react-native-reanimated', () => ({ View: 'AnimatedView' }));
jest.mock('react-native', () => ({
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles },
}));

it.each([
  ['light', false, '#D4D4D8', '#FFFFFF'],
  ['light', true, '#000000', '#FFFFFF'],
  ['dark', false, '#3F3F46', '#FFFFFF'],
  ['dark', true, '#FFFFFF', '#000000'],
] as const)(
  'renders the %s switch when checked is %s',
  (resolvedTheme, value, track, thumb) => {
    (useAppTheme as jest.Mock).mockReturnValue({
      resolvedTheme,
      theme: {
        colors: { primary: resolvedTheme === 'dark' ? '#FFFFFF' : '#000000' },
      },
    });
    const onValueChange = jest.fn();
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<Switch value={value} onValueChange={onValueChange} />);
    });
    const control = renderer.root.findByProps({ accessibilityRole: 'switch' });
    expect(control.props.accessibilityState.checked).toBe(value);
    const views = control.findAllByType('AnimatedView' as React.ElementType);
    expect(Object.assign({}, ...views[0].props.style)).toMatchObject({
      width: 48,
      height: 24,
      padding: 4,
      backgroundColor: track,
    });
    expect(Object.assign({}, ...views[1].props.style)).toMatchObject({
      width: 16,
      height: 16,
      backgroundColor: thumb,
      transform: [{ translateX: value ? 24 : 0 }],
    });
    act(() => control.props.onPress());
    expect(onValueChange).toHaveBeenCalledWith(!value);
    act(() => renderer.unmount());
  },
);
