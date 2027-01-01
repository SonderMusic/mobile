import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  FolderOpen,
  FolderPlus,
  HardDrive,
  RefreshCw,
  Trash2,
} from 'lucide-react-native';
import Text from '../../components/text';
import { Alert } from '../../components/custom-alert-api';
import { useAppTheme } from '../../contexts/theme-context';
import { useLocalMediaStore } from '../../stores/local-media-store';
import { deriveFolderName } from '../../utils/local-media';
import {
  errorCodes,
  isErrorWithCode,
  pickDirectory,
} from '@react-native-documents/picker';
import { Switch } from '../../components/switch';
import { getFontFamily } from '../../utils/fonts';
import TouchableScale from '../../components/touchable-scale';

function formatScanTime(timestamp: number | null): string {
  if (!timestamp) return 'Never scanned';
  return `Last scan ${new Date(timestamp).toLocaleString()}`;
}

export default function LocalFilesSettingsScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const {
    theme: { colors },
  } = useAppTheme();

  const enabled = useLocalMediaStore(state => state.enabled);
  const folders = useLocalMediaStore(state => state.folders);
  const tracks = useLocalMediaStore(state => state.tracks);
  const scanning = useLocalMediaStore(state => state.scanning);
  const scanProgress = useLocalMediaStore(state => state.scanProgress);
  const lastScanAt = useLocalMediaStore(state => state.lastScanAt);
  const error = useLocalMediaStore(state => state.error);
  const setEnabled = useLocalMediaStore(state => state.setEnabled);
  const addFolder = useLocalMediaStore(state => state.addFolder);
  const removeFolder = useLocalMediaStore(state => state.removeFolder);
  const scan = useLocalMediaStore(state => state.scan);
  const refresh = useLocalMediaStore(state => state.refresh);
  const clearError = useLocalMediaStore(state => state.clearError);

  const [picking, setPicking] = useState(false);
  const [toggling, setToggling] = useState(false);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => undefined);
    }, [refresh]),
  );

  const handleToggle = async (next: boolean) => {
    if (toggling) return;
    setToggling(true);
    try {
      await setEnabled(next);
    } catch (err) {
      Alert.alert(
        'Could not update local files',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setToggling(false);
    }
  };

  const handleAddFolder = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const result = await pickDirectory({ requestLongTermAccess: true });
      if (result?.uri) {
        if (!enabled) {
          await handleToggle(true);
        }
        await addFolder(result.uri, deriveFolderName(result.uri));
      }
    } catch (err) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
        return;
      }
      Alert.alert(
        'Could not add folder',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setPicking(false);
    }
  };

  const handleRemoveFolder = (uri: string, name: string) => {
    Alert.alert(
      'Remove folder?',
      `Tracks from "${name}" will be removed from your local library.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            removeFolder(uri)
              .then(() => refresh())
              .catch(err => {
                Alert.alert(
                  'Could not remove folder',
                  err instanceof Error ? err.message : 'Please try again.',
                );
              });
          },
        },
      ],
    );
  };

  const handleScan = () => {
    clearError();
    scan().catch(() => undefined);
  };

  const progressLabel = scanProgress
    ? `Scanning ${scanProgress.folderName} • ${scanProgress.processed}/${scanProgress.total}`
    : scanning
    ? 'Scanning your folders…'
    : null;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: colors.background
        },
        headerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          marginBottom: 20,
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
        content: {
          paddingTop: insets.top + 4,
          paddingBottom: insets.bottom + 32,
        },
        card: {
          borderTopWidth: 1,
          borderColor: colors.faint,
          padding: 16,
          gap: 10,
        },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        },
        rowText: {
          flex: 1,
          minWidth: 0,
          gap: 4,
        },
        label: {
          color: colors.text,
          fontSize: 15,
          fontWeight: '600',
        },
        description: {
          color: colors.textMuted,
          fontSize: 13,
          lineHeight: 20,
        },
        value: {
          color: colors.text,
          fontSize: 26,
          fontWeight: '300',
        },
        folderRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingVertical: 8,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.faint,
        },
        folderName: {
          flex: 1,
          minWidth: 0,
          color: colors.text,
          fontSize: 14,
        },
        folderMeta: {
          color: colors.textMuted,
          fontSize: 11,
        },
        iconButton: {
          padding: 8,
          borderRadius: 64,
          backgroundColor: colors.secondLayer,
        },
        addButton: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          borderRadius: 64,
          borderWidth: 1,
          borderColor: colors.faint,
          backgroundColor: colors.secondLayer,
          paddingVertical: 12,
        },
        addButtonText: {
          color: colors.text,
          fontSize: 14,
          fontWeight: '600',
        },
        button: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          padding: 16,
          borderRadius: 60,
          backgroundColor: colors.primary,
        },
        buttonText: {
          color: colors.background,
          fontSize: 16,
          textAlign: 'center',
          fontFamily: getFontFamily(700, 'normal')
        },
        error: {
          color: colors.notification,
          fontSize: 14,
          lineHeight: 20,
        },
        disabled: {
          opacity: 0.5,
        },
        spinnerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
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
      }),
    [colors, insets],
  );

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={{
            alignItems: 'center',
            flexDirection: 'row',
            gap: 8,
            marginBottom: 16,
            marginHorizontal: 16,
          }}
        >
          <TouchableScale
            onPress={() => navigation.goBack()}
            style={styles.backButton}
          >
            <ChevronLeft size={18} color={colors.text} />
          </TouchableScale>
          <Text style={styles.title}>local files</Text>
        </View>
        <Pressable
          onPress={() => handleToggle(!enabled)}
          android_ripple={{ color: colors.secondLayer }}
          style={styles.settingRow}
        >
          <View style={styles.textWrap}>
            <Text style={styles.settingTitle}>Play music on this device</Text>
            <Text style={styles.settingSubtitle}>
              Scan the folders you choose and show the tracks in a Local Files
              playlist.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Play music on this device"
            value={enabled}
            disabled={toggling}
            onValueChange={handleToggle}
          />
        </Pressable>

        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.label}>Music folders</Text>
              <Text style={styles.description}>
                {folders.length} folder{folders.length === 1 ? '' : 's'} •{' '}
                {tracks.length} track{tracks.length === 1 ? '' : 's'}
              </Text>
            </View>
            <HardDrive size={20} color={colors.textMuted} />
          </View>

          {folders.map(folder => (
            <View key={folder.uri} style={styles.folderRow}>
              <FolderOpen size={18} color={colors.textMuted} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={styles.folderName}>
                  {folder.name}
                </Text>
                <Text numberOfLines={1} style={styles.folderMeta}>
                  {folder.uri}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${folder.name}`}
                hitSlop={8}
                onPress={() => handleRemoveFolder(folder.uri, folder.name)}
                style={styles.iconButton}
              >
                <Trash2 size={16} color={colors.textMuted} />
              </Pressable>
            </View>
          ))}

          <Pressable
            accessibilityRole="button"
            onPress={handleAddFolder}
            style={styles.button}
          >
            {picking ? (
              <ActivityIndicator size="small" color={colors.background} />
            ) : (
              <FolderPlus size={18} color={colors.background} />
            )}
            <Text style={styles.buttonText}>add folder</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.label}>Library index</Text>
              <Text style={styles.description}>
                {formatScanTime(lastScanAt)}
              </Text>
            </View>
            <Text style={styles.value}>{tracks.length}</Text>
          </View>

          {progressLabel ? (
            <View style={styles.spinnerRow} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={colors.text} />
              <Text style={styles.description}>{progressLabel}</Text>
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !enabled || scanning }}
            disabled={!enabled || scanning}
            onPress={handleScan}
            style={[styles.button, (!enabled || scanning) && styles.disabled]}
          >
            {scanning ? (
              <ActivityIndicator size="small" color={colors.background} />
            ) : (
              <RefreshCw size={18} color={colors.background} />
            )}
            <Text style={styles.buttonText}>
              {scanning ? 'scanning…' : 'scan now'}
            </Text>
          </Pressable>
        </View>

        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        <Text style={[styles.description, {paddingHorizontal: 16,
        paddingVertical: 8}]}>
          Sonder rescans your folders periodically while the app is open. Track
          details are stored on this device, so the Local Files playlist loads
          instantly. Removing a folder only removes it from Sonder; your files are
          not deleted.
        </Text>
      </ScrollView>
    </View>
  );
}
