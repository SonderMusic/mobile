import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Text from '../../components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../contexts/theme-context';
import { useAppSetup } from '../../contexts/app-setup-context';
import {
  Check,
  ChevronLeft,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Music2,
  Trash2,
} from 'lucide-react-native';
import TouchableScale from '../../components/touchable-scale';
import BlurredSpotsBackground from '../../components/blurred-spots-background';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { SetupStackParamList } from '../../types';
import { useLocalMediaStore } from '../../stores/local-media-store';
import { deriveFolderName } from '../../utils/local-media';
import {
  errorCodes,
  isErrorWithCode,
  pickDirectory,
} from '@react-native-documents/picker';
import { Alert } from '../../components/custom-alert-api';
import { getFontFamily } from '../../utils/fonts';

type Props = NativeStackScreenProps<SetupStackParamList, 'LocalMedia'>;

function LocalMediaSetupScreen({ navigation }: Props) {
  const {
    theme: { colors },
  } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { completeSetup } = useAppSetup();

  const enabled = useLocalMediaStore(state => state.enabled);
  const folders = useLocalMediaStore(state => state.folders);
  const tracks = useLocalMediaStore(state => state.tracks);
  const scanning = useLocalMediaStore(state => state.scanning);
  const scanProgress = useLocalMediaStore(state => state.scanProgress);
  const setEnabled = useLocalMediaStore(state => state.setEnabled);
  const addFolder = useLocalMediaStore(state => state.addFolder);
  const removeFolder = useLocalMediaStore(state => state.removeFolder);

  const [choice, setChoice] = useState<'enabled' | 'skip' | null>(() =>
    enabled ? 'enabled' : null,
  );
  const [picking, setPicking] = useState(false);

  const finish = () => {
    if (choice === 'enabled') {
      // Pick up anything added since the last scan; the store keeps running in
      // the background after setup closes.
      useLocalMediaStore.getState().scan().catch(() => undefined);
    }
    completeSetup();
    const parent = navigation.getParent();
    if (parent) {
      parent.reset({ index: 0, routes: [{ name: 'Main' }] });
    }
  };

  const chooseEnable = async () => {
    setChoice('enabled');
    await setEnabled(true);
  };

  const chooseSkip = async () => {
    setChoice('skip');
    await setEnabled(false);
  };

  const handleAddFolder = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const result = await pickDirectory({ requestLongTermAccess: true });
      if (result?.uri) {
        await addFolder(result.uri, deriveFolderName(result.uri));
      }
    } catch (error) {
      if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) {
        return;
      }
      Alert.alert(
        'Could not add folder',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setPicking(false);
    }
  };

  const handleRemoveFolder = (uri: string) => {
    Alert.alert('Remove folder?', 'Its tracks will be removed from your local library.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => removeFolder(uri).catch(() => undefined),
      },
    ]);
  };

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          gap: 16,
          width: '100%',
          justifyContent: 'flex-start',
          alignItems: 'flex-start',
          paddingTop: insets.top + 16
        },
        heading: {
          color: colors.text,
          fontSize: 18,
          fontFamily: getFontFamily(900, 'normal', 'unbounded'),
        },
        subtitle: {
          marginTop: 14,
          color: colors.text,
          fontFamily: getFontFamily('regular', 'normal'),
        },
        options: {
          gap: 12,
          paddingHorizontal: 16,
          width: '100%',
        },
        option: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          padding: 18,
          borderWidth: 2,
          borderColor: colors.text,
          borderTopRightRadius: 40
        },
        optionSelected: {
          backgroundColor: colors.text,
        },
        optionIcon: {
          alignItems: 'center',
          justifyContent: 'center',
        },
        optionText: {
          flex: 1,
          minWidth: 0,
          gap: 3,
        },
        optionTitle: {
          color: colors.text,
          fontSize: 16,
          fontWeight: '600',
        },
        optionSubtitle: {
          color: "#5c5c5c",
          fontSize: 13,
          lineHeight: 18,
        },
        check: {
          width: 24,
          height: 24,
          alignItems: 'center',
          justifyContent: 'center',
        },
        foldersCard: {
          borderWidth: 1,
          borderColor: colors.line,
          padding: 14,
          gap: 10,
          width: '100%'
        },
        foldersHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        foldersTitle: {
          color: colors.text,
          fontSize: 14,
          fontWeight: '600',
        },
        foldersMeta: {
          color: colors.textMuted,
          fontSize: 12,
        },
        folderRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingVertical: 6,
        },
        folderName: {
          flex: 1,
          minWidth: 0,
          color: colors.text,
          fontSize: 14,
        },
        addButton: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          borderRadius: 64,
          backgroundColor: colors.secondLayer,
          paddingVertical: 12,
        },
        addButtonText: {
          color: colors.text,
          fontSize: 14,
          fontWeight: '600',
        },
        bottomBar: {
          position: 'absolute',
          left: 24,
          right: 24,
          bottom: insets.bottom + 24,
          gap: 10,
        },
        finishButton: {
          borderRadius: 64,
          paddingVertical: 16,
          alignItems: 'center',
          backgroundColor: colors.primary,
        },
        finishText: {
          color: '#FFFFFF',
          fontSize: 16,
          fontWeight: '600',
        },
        progressText: {
          color: colors.textMuted,
          fontSize: 12,
          textAlign: 'center',
        },
        navigationContainer: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 32,
          paddingBottom: insets.bottom + 20,
          paddingTop: 8,
        },
        nextButton: {
          flex: 1,
          padding: 12,
          backgroundColor: colors.primary,
          borderWidth: 1,
          borderColor: colors.faint,
          borderRadius: 64,
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
        },
        nextButtonText: {
          color: colors.background,
          fontSize: 16,
          textAlign: 'center',
          width: '100%',
          fontFamily: getFontFamily(700, 'normal')
        },
        backButton: {
          padding: 8,
          borderRadius: 64,
          minWidth: 0,
          zIndex: 1000,
          flex: 1,
        },
        backButtonText: {
          color: colors.text,
          fontSize: 16,
          textAlign: 'center',
          width: '100%',
          fontFamily: getFontFamily(700, 'normal')
        },
      }),
    [colors, insets],
  );

  const progressLabel = scanProgress
    ? `Scanning ${scanProgress.folderName} • ${scanProgress.processed}/${scanProgress.total}`
    : scanning
    ? 'Scanning your folders…'
    : null;

  return (
    <View style={styles.container}>
      <View style={{ gap: 8, paddingHorizontal: 16 }}>
        <Text style={styles.heading}>Music on this device</Text>
        <Text style={styles.subtitle}>
          Sonder can play audio files stored on your phone. Pick the folders you want
          to keep in your library — Sonder scans them in the background and keeps
          track details ready for instant playback.
        </Text>
      </View>

      <View style={styles.options}>
        <TouchableScale
          onPress={chooseEnable}
          style={[styles.option, choice === 'enabled' ? styles.optionSelected : {}]}
        >
          <View style={styles.optionIcon}>
            <HardDrive size={22} color={choice === 'enabled' ? colors.background : colors.text} />
          </View>
          <View style={styles.optionText}>
            <Text style={[styles.optionTitle, { color: choice === 'enabled' ? colors.background : colors.text }]}>Enable local files</Text>
            <Text style={styles.optionSubtitle}>
              Build a "Local Files" playlist from the folders you choose
            </Text>
          </View>
          {choice === 'enabled' ? (
            <View style={styles.check}>
              <Check size={18} color={colors.background} />
            </View>
          ) : null}
        </TouchableScale>

        <TouchableScale
          onPress={chooseSkip}
          style={[styles.option, choice === 'skip' ? styles.optionSelected : {}]}
        >
          <View style={styles.optionIcon}>
            <Music2 size={22} color={choice === 'skip' ? colors.background : colors.text} />
          </View>
          <View style={styles.optionText}>
            <Text style={[styles.optionTitle, { color: choice === 'skip' ? colors.background : colors.text }]}>Not right now</Text>
            <Text style={styles.optionSubtitle}>
              You can enable local files later in Settings
            </Text>
          </View>
          {choice === 'skip' ? (
            <View style={styles.check}>
              <Check size={18} color={colors.background} />
            </View>
          ) : null}
        </TouchableScale>
      </View>

      {choice === 'enabled' ? (
        <ScrollView
          style={{ flex: 1, width: '100%' }}
          contentContainerStyle={{ gap: 12, paddingBottom: 180, paddingHorizontal: 16 }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.foldersCard}>
            <View style={styles.foldersHeader}>
              <Text style={styles.foldersTitle}>Folders</Text>
              <Text style={styles.foldersMeta}>
                {folders.length} folder{folders.length === 1 ? '' : 's'} •{' '}
                {tracks.length} track{tracks.length === 1 ? '' : 's'}
              </Text>
            </View>

            {folders.map(folder => (
              <View key={folder.uri} style={styles.folderRow}>
                <FolderOpen size={18} color={colors.textMuted} />
                <Text numberOfLines={1} style={styles.folderName}>
                  {folder.name}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${folder.name}`}
                  hitSlop={8}
                  onPress={() => handleRemoveFolder(folder.uri)}
                >
                  <Trash2 size={16} color={colors.textMuted} />
                </Pressable>
              </View>
            ))}

            <TouchableScale onPress={handleAddFolder} style={styles.addButton}>
              {picking ? (
                <ActivityIndicator size="small" color={colors.text} />
              ) : (
                <FolderPlus size={16} color={colors.text} />
              )}
              <Text style={[styles.backButtonText, { flex: 0, width: 'fit-content' }]}>select folder</Text>
            </TouchableScale>
          </View>

          {progressLabel ? <Text style={styles.progressText}>{progressLabel}</Text> : null}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }} />
      )}

      <View style={styles.navigationContainer}>
        <TouchableScale style={styles.backButton} onPress={navigation.goBack}>
          <Text style={styles.backButtonText}>
            back
          </Text>
        </TouchableScale>
        <TouchableScale disabled={!choice} style={styles.nextButton} onPress={finish}>
          <Text style={styles.nextButtonText}>
            {choice === 'enabled' ? 'start scanning' : 'continue'}
          </Text>
        </TouchableScale>
      </View>
    </View>
  );
}

export default LocalMediaSetupScreen;
