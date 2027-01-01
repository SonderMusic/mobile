import { useMemo } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import Text from '../../components/text';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Trash2 } from 'lucide-react-native';
import { useAppTheme } from '../../contexts/theme-context';
import { RadioButton } from 'react-native-paper';
import { Switch } from '../../components/switch';
import { useCanvasPreferences } from '../../stores/canvas-store';
import type { CanvasSource } from '../../services/canvas/types';
import { clearCanvasCaches } from '../../services/canvas/cache';
import { getFontFamily } from '../../utils/fonts';

const SOURCE_OPTIONS: Array<{
  value: CanvasSource;
  title: string;
  description: string;
}> = [
  {
    value: 'auto',
    title: 'Automatic',
    description: 'Try Apple Music first, then Tidal.',
  },
  {
    value: 'apple-music',
    title: 'Apple Music',
    description: 'Motion artwork from Apple Music albums and music videos.',
  },
  {
    value: 'tidal',
    title: 'Tidal',
    description: 'Video covers from Tidal tracks and albums.',
  },
];

function CanvasSettingsScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const {
    theme: { colors },
  } = useAppTheme();
  const { enabled, source, setEnabled, setSource } = useCanvasPreferences();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          paddingTop: insets.top + 4,
          backgroundColor: colors.background,
        },
        headerRow: {
          alignItems: 'center',
          flexDirection: 'row',
          gap: 8,
          marginBottom: 16,
          marginHorizontal: 16,
        },
        backButton: {
          padding: 10,
          borderRadius: 64,
          marginRight: 8,
          borderColor: colors.line,
          borderWidth: 1,
        },
        title: {
          fontSize: 32,
          color: colors.text,
          fontFamily: getFontFamily(700, 'normal', 'instrumentSans'),
        },
        settingRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          paddingVertical: 16,
          paddingHorizontal: 16,
        },
        textWrap: {
          flex: 1,
          minWidth: 0,
        },
        settingTitle: {
          color: colors.text,
          fontSize: 15,
          fontWeight: '600',
        },
        settingSubtitle: {
          color: colors.textMuted,
          fontSize: 12,
          marginTop: 3,
        },
        groupTitle: {
          color: colors.textMuted,
          fontSize: 12,
          fontWeight: '600',
          textTransform: 'uppercase',
          letterSpacing: 0.6,
          marginTop: 12,
          marginBottom: 4,
          marginHorizontal: 16,
        },
        optionRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingVertical: 12,
          paddingRight: 16,
          paddingLeft: 8,
        },
        disabled: {
          opacity: 0.45,
        },
        footnote: {
          color: colors.textMuted,
          fontSize: 12,
          lineHeight: 17,
          marginTop: 16,
          marginHorizontal: 16,
        },
        clearRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 16,
          paddingHorizontal: 16,
          marginTop: 12,
        },
        clearText: {
          color: colors.notification,
          fontSize: 15,
          fontWeight: '600',
        },
      }),
    [colors, insets],
  );

  const clearCache = () => {
    clearCanvasCaches();
    Alert.alert(
      'Canvas cache cleared',
      'The next track will look up fresh artwork.',
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <ChevronLeft size={18} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>canvas</Text>
      </View>

      <Pressable
        onPress={() => setEnabled(!enabled)}
        android_ripple={{ color: colors.secondLayer }}
        style={styles.settingRow}
      >
        <View style={styles.textWrap}>
          <Text style={styles.settingTitle}>Animated artwork</Text>
          <Text style={styles.settingSubtitle}>
            Play looping artwork from Apple Music or Tidal on Now Playing
          </Text>
        </View>
        <Switch
          accessibilityLabel="Animated artwork"
          value={enabled}
          onValueChange={setEnabled}
        />
      </Pressable>

      <Text style={styles.groupTitle}>Source</Text>
      {SOURCE_OPTIONS.map(option => (
        <Pressable
          key={option.value}
          onPress={() => setSource(option.value)}
          disabled={!enabled}
          android_ripple={{ color: colors.secondLayer }}
          style={[styles.optionRow, !enabled && styles.disabled]}
        >
          <RadioButton
            value={option.value}
            status={source === option.value ? 'checked' : 'unchecked'}
            onPress={() => setSource(option.value)}
            disabled={!enabled}
            color={colors.primary}
          />
          <View style={styles.textWrap}>
            <Text style={styles.settingTitle}>{option.title}</Text>
            <Text style={styles.settingSubtitle}>{option.description}</Text>
          </View>
        </Pressable>
      ))}

      <Text style={styles.footnote}>
        Canvas sends the current song's title, artist and album to the selected
        provider. No account, listening history or playback position is sent.
        Artwork is cached on this device for 24 hours.
      </Text>

      <Pressable
        onPress={clearCache}
        android_ripple={{ color: colors.secondLayer }}
        style={styles.clearRow}
      >
        <Trash2 size={20} color={colors.notification} />
        <Text style={styles.clearText}>Clear cached canvases</Text>
      </Pressable>
    </View>
  );
}

export default CanvasSettingsScreen;
