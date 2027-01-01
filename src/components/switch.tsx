import { Pressable, StyleSheet, type PressableProps } from 'react-native';
import Animated from 'react-native-reanimated';
import { useAppTheme } from '../contexts/theme-context';

interface SwitchProps
  extends Pick<
    PressableProps,
    'accessibilityLabel' | 'accessible' | 'style' | 'testID'
  > {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}

export function Switch({
  value,
  onValueChange,
  disabled = false,
  ...props
}: SwitchProps) {
  const { theme, resolvedTheme } = useAppTheme();
  const offTrack = resolvedTheme === 'dark' ? '#3F3F46' : '#D4D4D8';

  return (
    <Pressable
      {...props}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      hitSlop={12}
      onPress={() => onValueChange(!value)}
    >
      <Animated.View
        style={[
          styles.track,
          {
            backgroundColor: value ? theme.colors.primary : offTrack,
            opacity: disabled ? 0.5 : 1,
            transitionProperty: 'backgroundColor',
            transitionDuration: 160,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.thumb,
            {
              backgroundColor:
                value && resolvedTheme === 'dark' ? '#000000' : '#FFFFFF',
              transform: [{ translateX: value ? 24 : 0 }],
              transitionProperty: ['transform', 'backgroundColor'],
              transitionDuration: 160,
            },
          ]}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: 48,
    height: 24,
    padding: 4,
    borderRadius: 12,
    direction: 'ltr',
  },
  thumb: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
});
