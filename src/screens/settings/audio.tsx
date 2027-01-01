import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  RefreshCw,
} from 'lucide-react-native';
import { isAudioEnhancementAvailable } from '@dablulite/rn-audio-stream';
import { enhancementModes } from '../../utils/audioEnhancement';
import { useFlyout } from '../../components/flyout-menu';
import { Switch } from '../../components/switch';
import Text from '../../components/text';
import { useAppTheme } from '../../contexts/theme-context';
import { useAudioPlayer } from '../../contexts/audio-player-context';
import subsonicService from '../../utils/subsonic';
import {
  createTranscodingProfileId,
  LOW_TRANSCODING_BITRATES,
  ORIGINAL_TRANSCODING_PROFILE_ID,
  type TranscodingDiscovery,
  isLowTranscodingBitrate,
  type TranscodingProfile,
} from '../../types/transcoding';
import TouchableScale from '../../components/touchable-scale';
import { getFontFamily } from '../../utils/fonts';

function formatLabel(format: TranscodingProfile['format']): string {
  if (format === 'flac16') return 'Lossless';
  return format.toUpperCase() === 'AAC'
    ? 'AAC'
    : format[0].toUpperCase() + format.slice(1);
}

function AudioSettingsScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const {
    theme: { colors },
    resolvedTheme,
  } = useAppTheme();
  const { openFlyout } = useFlyout();
  const {
    updateSettings,
    gaplessEnabled,
    autoplayEnabled,
    exclusiveEnabled,
    bitPerfectEnabled,
    enhancementEnabled,
    enhancementMode,
    isCasting,
    dataSaverEnabled,
    audioDevice,
    getAudioDevices,
  } = useAudioPlayer();
  const available = isAudioEnhancementAvailable();
  const mode = enhancementModes.find(item => item.id === enhancementMode) ?? enhancementModes[0];
  const [usbDevices, setUsbDevices] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [transcoding, setTranscoding] = useState<TranscodingDiscovery>(() =>
    subsonicService.getTranscodingInfo(),
  );
  const [selectedProfileId, setSelectedProfileId] = useState(() =>
    subsonicService.getSelectedTranscodingProfileId(),
  );
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    getAudioDevices()
      .then(setUsbDevices)
      .catch(() => undefined);
  }, [getAudioDevices]);

  useEffect(() => {
    const unsubscribeTranscoding = subsonicService.onTranscodingChanged(
      info => {
        setTranscoding(info);
        setSelectedProfileId(subsonicService.getSelectedTranscodingProfileId());
      },
    );
    const unsubscribeCredentials = subsonicService.onCredentialsChanged(
      status => {
        if (status.configured) {
          subsonicService.discoverTranscoding().catch(() => undefined);
        } else {
          setTranscoding({
            status: 'unavailable',
            profiles: [],
            reason: 'request-failed',
          });
          setSelectedProfileId(ORIGINAL_TRANSCODING_PROFILE_ID);
        }
      },
    );
    if (subsonicService.hasCredentials()) {
      subsonicService.discoverTranscoding().catch(() => undefined);
    }

    return () => {
      unsubscribeTranscoding();
      unsubscribeCredentials();
    };
  }, []);

  const refreshTranscoding = useCallback(async () => {
    if (!subsonicService.hasCredentials()) return;
    setRefreshing(true);
    try {
      const info = await subsonicService.discoverTranscoding(true);
      setTranscoding(info);
      setSelectedProfileId(subsonicService.getSelectedTranscodingProfileId());
    } finally {
      setRefreshing(false);
    }
  }, []);

  const selectProfile = useCallback((profileId: string) => {
    if (subsonicService.setSelectedTranscodingProfile(profileId)) {
      setSelectedProfileId(profileId);
    }
  }, []);

  const profiles = transcoding.profiles;
  const { lowServerDefault, lowProfile } = useMemo(() => {
    const availableLowProfiles = profiles.filter(
      profile => profile.format !== 'flac16',
    );
    const selectedDiscoveredProfile = availableLowProfiles.find(
      profile => profile.id === selectedProfileId,
    );
    const [storedFormat, storedRate] = selectedProfileId.split(':');
    const parsedRate = Number(storedRate);
    const selectedVariant =
      ['opus', 'mp3', 'aac', 'ogg'].includes(storedFormat) &&
      isLowTranscodingBitrate(parsedRate)
        ? {
            format: storedFormat as Exclude<
              TranscodingProfile['format'],
              'flac16'
            >,
            rateKbps: parsedRate,
          }
        : undefined;
    const selectedFormat =
      selectedDiscoveredProfile?.format ?? selectedVariant?.format;
    const selectedRate =
      selectedDiscoveredProfile?.rateKbps ?? selectedVariant?.rateKbps;
    const lowFormatProfile =
      availableLowProfiles.find(profile => profile.format === selectedFormat) ??
      availableLowProfiles.find(profile => profile.format === 'opus') ??
      availableLowProfiles.find(profile => profile.serverDefault) ??
      availableLowProfiles[0];
    const serverDefault = availableLowProfiles.find(
      profile =>
        profile.format === lowFormatProfile?.format && profile.serverDefault,
    );
    const selectedLowRate =
      selectedFormat === lowFormatProfile?.format &&
      selectedRate &&
      isLowTranscodingBitrate(selectedRate)
        ? selectedRate
        : serverDefault?.rateKbps &&
          isLowTranscodingBitrate(serverDefault.rateKbps)
        ? serverDefault.rateKbps
        : 96;
    const qualityProfile: TranscodingProfile | undefined = lowFormatProfile
      ? {
          id: createTranscodingProfileId(
            lowFormatProfile.format,
            selectedLowRate,
          ),
          format: lowFormatProfile.format,
          rateKbps: selectedLowRate,
          serverDefault: serverDefault?.rateKbps === selectedLowRate,
        }
      : undefined;
    return { lowServerDefault: serverDefault, lowProfile: qualityProfile };
  }, [profiles, selectedProfileId]);
  const hasCredentials = subsonicService.hasCredentials();

  const openLowBitrateFlyout = useCallback(() => {
    if (!lowProfile) return;
    const serverDefaultRate = lowServerDefault?.rateKbps;
    openFlyout({
      title: 'Low bitrate',
      subtitle: `${formatLabel(lowProfile.format)} · maximum bitrate`,
      actions: LOW_TRANSCODING_BITRATES.map(rateKbps => {
        const id = createTranscodingProfileId(lowProfile.format, rateKbps);
        const selected = selectedProfileId === id;
        return {
          id,
          label: `${rateKbps} kbps${
            rateKbps === serverDefaultRate ? ' · Server default' : ''
          }`,
          icon: selected ? Check : undefined,
          onPress: () => selectProfile(id),
        };
      }),
    });
  }, [
    lowProfile,
    lowServerDefault,
    openFlyout,
    selectProfile,
    selectedProfileId,
  ]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: colors.background,
        },
        content: {
          paddingTop: insets.top + 4,
          paddingBottom: insets.bottom + 32,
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
        sectionHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: 22,
          marginBottom: 4,
          marginHorizontal: 16,
        },
        sectionTitle: {
          color: colors.text,
          fontSize: 18,
          fontWeight: '600',
        },
        sectionDescription: {
          color: colors.textMuted,
          fontSize: 13,
          lineHeight: 19,
          marginHorizontal: 16,
          marginBottom: 10,
        },
        refreshButton: {
          width: 44,
          height: 44,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 22,
        },
        statusRow: {
          minHeight: 50,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          marginHorizontal: 16,
          paddingVertical: 10,
        },
        statusText: {
          flex: 1,
          color: colors.textMuted,
          fontSize: 13,
          lineHeight: 19,
        },
        qualityOptions: {
          marginHorizontal: 16,
          borderWidth: 1,
          borderColor: colors.line,
        },
        qualityOption: {
          minHeight: 76,
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 10,
          paddingVertical: 10,
          backgroundColor: colors.background,
        },
        qualityOptionDivider: {
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        },
        qualityCopy: {
          flex: 1,
          minWidth: 0,
        },
        qualityTitleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 7,
        },
        qualityTitle: {
          color: colors.text,
          fontSize: 15,
          fontWeight: '600',
        },
        qualityDescription: {
          color: colors.textMuted,
          fontSize: 12,
          marginTop: 4,
        },
        badge: {
          paddingHorizontal: 7,
          paddingVertical: 3,
          borderRadius: 5,
          backgroundColor: colors.secondLayer,
        },
        badgeText: {
          color: colors.textMuted,
          fontSize: 10,
          fontWeight: '600',
        },
        lowMainButton: {
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
        },
        lowMenuButton: {
          width: 24,
          height: 42,
          alignItems: 'center',
          justifyContent: 'center',
        },

        selectedIcon: {
          color: colors.primary,
        },
      }),
    [colors, insets],
  );

  const renderQualityOption = (
    id: string,
    title: string,
    description: string,
    options?: {
      server?: boolean;
      recommended?: boolean;
      divider?: boolean;
      selectedBackground?: string;
      selectedForeground?: string;
    },
  ) => {
    const selected = selectedProfileId === id;
    return (
      <Pressable
        key={id}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        onPress={() => selectProfile(id)}
        style={[
          styles.qualityOption,
          options?.divider && styles.qualityOptionDivider,
          selected &&
            options?.selectedBackground && {
              backgroundColor: options.selectedBackground,
            },
        ]}
      >
        <View style={styles.qualityCopy}>
          <View style={styles.qualityTitleRow}>
            <Text
              style={[
                styles.qualityTitle,
                selected &&
                  options?.selectedForeground && {
                    color: options.selectedForeground,
                  },
              ]}
            >
              {title}
            </Text>
            {options?.server && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>Server</Text>
              </View>
            )}
            {options?.recommended && (
              <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                <Text style={[styles.badgeText, { color: colors.background }]}>
                  Recommended
                </Text>
              </View>
            )}
          </View>
          <Text
            style={[
              styles.qualityDescription,
              selected &&
                options?.selectedForeground && {
                  color: options.selectedForeground,
                  opacity: 0.78,
                },
            ]}
          >
            {description}
          </Text>
        </View>
        {selected ? (
          <Check
            size={19}
            color={options?.selectedForeground ?? colors.primary}
          />
        ) : (
          <View style={{ width: 19 }} />
        )}
      </Pressable>
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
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
        <Text style={styles.title}>playback</Text>
      </View>

      <Pressable
        onPress={() => updateSettings({ gaplessEnabled: !gaplessEnabled })}
        android_ripple={{ color: colors.secondLayer }}
        style={styles.settingRow}
      >
        <View style={styles.textWrap}>
          <Text style={styles.settingTitle}>Gapless Playback</Text>
          <Text style={styles.settingSubtitle}>
            Remove silence between tracks
          </Text>
        </View>
        <Switch
          accessibilityLabel="Gapless Playback"
          value={gaplessEnabled}
          onValueChange={value => updateSettings({ gaplessEnabled: value })}
        />
      </Pressable>

      <Pressable
        onPress={() => updateSettings({ autoplayEnabled: !autoplayEnabled })}
        android_ripple={{ color: colors.secondLayer }}
        style={styles.settingRow}
      >
        <View style={styles.textWrap}>
          <Text style={styles.settingTitle}>Autoplay</Text>
          <Text style={styles.settingSubtitle}>
            Fill the queue with similar songs when playback ends
          </Text>
        </View>
        <Switch
          accessibilityLabel="Autoplay"
          value={autoplayEnabled}
          onValueChange={value => updateSettings({ autoplayEnabled: value })}
        />
      </Pressable>

      <Pressable
        onPress={() => updateSettings({ enhancementEnabled: !enhancementEnabled })}
        disabled={!available}
        android_ripple={{ color: colors.secondLayer }}
        style={styles.settingRow}
      >
        <View style={styles.textWrap}>
          <Text style={styles.settingTitle}>Lossy Audio Enhancer</Text>
          <Text style={styles.settingSubtitle}>
            {!available
              ? 'Unavailable in this build'
              : enhancementEnabled && bitPerfectEnabled
              ? 'Paused while Bit-Perfect Playback is on'
              : enhancementEnabled && isCasting
              ? 'Resumes when playback returns to this device'
              : 'Reduce compression artifacts and control peaks on lossy tracks. Lossless audio stays unchanged.'}
          </Text>
        </View>
        <Switch
          accessibilityLabel="Lossy Audio Enhancer"
          value={available && enhancementEnabled}
          disabled={!available}
          onValueChange={value => updateSettings({ enhancementEnabled: value })}
        />
      </Pressable>

      {available && enhancementEnabled && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Enhancement mode, ${mode.label}`}
          onPress={() =>
            openFlyout({
              title: 'Enhancement mode',
              subtitle: 'Applies to supported lossy audio on this device',
              actions: enhancementModes.map(item => ({
                id: item.id,
                label: item.label,
                icon: mode.id === item.id ? Check : undefined,
                onPress: () => updateSettings({ enhancementMode: item.id }),
              })),
            })
          }
          android_ripple={{ color: colors.secondLayer }}
          style={styles.settingRow}
        >
          <View style={styles.textWrap}>
            <Text style={styles.settingTitle}>Enhancement mode</Text>
            <Text style={styles.settingSubtitle}>{mode.detail}</Text>
          </View>
          <Text style={{ color: colors.primary }}>{mode.label}</Text>
          <ChevronDown size={16} color={colors.textMuted} />
        </Pressable>
      )}

      <Pressable
        onPress={() => updateSettings({ exclusiveEnabled: !exclusiveEnabled })}
        android_ripple={{ color: colors.secondLayer }}
        style={styles.settingRow}
      >
        <View style={styles.textWrap}>
          <Text style={styles.settingTitle}>USB Exclusive Mode</Text>
          <Text style={styles.settingSubtitle}>
            Request exclusive access to USB DAC (bypass Android mixer/EQ)
          </Text>
        </View>
        <Switch
          accessibilityLabel="USB Exclusive Mode"
          value={exclusiveEnabled}
          onValueChange={value => updateSettings({ exclusiveEnabled: value })}
        />
      </Pressable>

      <Pressable
        onPress={() =>
          updateSettings({ bitPerfectEnabled: !bitPerfectEnabled })
        }
        android_ripple={{ color: colors.secondLayer }}
        style={[styles.settingRow, !exclusiveEnabled && !bitPerfectEnabled && { opacity: 0.5 }]}
        disabled={!exclusiveEnabled && !bitPerfectEnabled}
      >
        <View style={styles.textWrap}>
          <Text style={styles.settingTitle}>Bit-Perfect Playback</Text>
          <Text style={styles.settingSubtitle}>
            Match sample rate & bit depth to current track (best effort)
          </Text>
        </View>
        <Switch
          accessibilityLabel="Bit-Perfect Playback"
          value={bitPerfectEnabled}
          onValueChange={value => updateSettings({ bitPerfectEnabled: value })}
          disabled={!exclusiveEnabled && !bitPerfectEnabled}
        />
      </Pressable>

      {exclusiveEnabled && usbDevices.length > 0 && (
        <View style={{ padding: 16 }}>
          <Text style={styles.settingTitle}>USB Device</Text>
          {usbDevices.map(device => (
            <Pressable
              key={device.id}
              onPress={() => updateSettings({ audioDevice: device.id })}
              style={{
                paddingVertical: 8,
                flexDirection: 'row',
                justifyContent: 'space-between',
              }}
            >
              <Text
                style={{
                  color:
                    audioDevice === device.id ? colors.primary : colors.text,
                }}
              >
                {device.name}
              </Text>
              {audioDevice === device.id && (
                <Text style={{ color: colors.primary }}>●</Text>
              )}
            </Pressable>
          ))}
        </View>
      )}

      <Pressable
        onPress={() => updateSettings({ dataSaverEnabled: !dataSaverEnabled })}
        android_ripple={{ color: colors.secondLayer }}
        style={styles.settingRow}
      >
        <View style={styles.textWrap}>
          <Text style={styles.settingTitle}>Data Saver</Text>
          <Text style={styles.settingSubtitle}>
            Use Low while streaming on cellular or metered connections. Keeps
            your selected Low bitrate; defaults to 96 kbps.
          </Text>
        </View>
        <Switch
          accessibilityLabel="Data Saver"
          value={dataSaverEnabled}
          onValueChange={value => updateSettings({ dataSaverEnabled: value })}
        />
      </Pressable>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Server audio</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh transcoding profiles"
          disabled={!hasCredentials || refreshing}
          onPress={refreshTranscoding}
          style={styles.refreshButton}
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <RefreshCw
              size={18}
              color={hasCredentials ? colors.text : colors.textMuted}
            />
          )}
        </Pressable>
      </View>
      <Text style={styles.sectionDescription}>
        Streaming quality is limited to formats reported by your server.
        Original playback is always available.
      </Text>

      {transcoding.status === 'checking' && (
        <View style={styles.statusRow}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.statusText}>
            Checking server transcoding profiles…
          </Text>
        </View>
      )}
      {transcoding.status === 'none' && (
        <View style={styles.statusRow}>
          <Text style={styles.statusText}>
            No compatible transcoding profiles were found. Original playback is
            still available.
          </Text>
        </View>
      )}
      {transcoding.status === 'unavailable' && (
        <View style={styles.statusRow}>
          <Text style={styles.statusText}>
            {transcoding.reason === 'unsupported'
              ? 'This server does not advertise OpenSubsonic transcoding support. Original playback is still available.'
              : hasCredentials
              ? 'Transcoding discovery is unavailable right now. You can retry, or keep using Original.'
              : 'Connect to a Subsonic server to discover its available audio profiles.'}
          </Text>
        </View>
      )}

      <View style={styles.qualityOptions}>
        {renderQualityOption(
          ORIGINAL_TRANSCODING_PROFILE_ID,
          'Original',
          'Source as stored; may be lossy.',
          {
            recommended: true,
            divider: Boolean(
              lowProfile ||
                profiles.some(profile => profile.format === 'flac16'),
            ),
            selectedBackground: '#FFD166',
            selectedForeground: '#171717',
          },
        )}

        {profiles.some(profile => profile.format === 'flac16') &&
          renderQualityOption(
            profiles.find(profile => profile.format === 'flac16')!.id,
            'Lossless',
            'Stereo 16-bit, 44.1 kHz FLAC.',
            {
              server: profiles.find(profile => profile.format === 'flac16')!
                .serverDefault,
              divider: Boolean(lowProfile),
              selectedBackground: '#7DD3FC',
              selectedForeground: '#101820',
            },
          )}

        {lowProfile &&
          (() => {
            const selected = selectedProfileId === lowProfile.id;
            const selectedBackground =
              resolvedTheme === 'dark' ? '#FFFFFF' : '#000000';
            const selectedForeground =
              resolvedTheme === 'dark' ? '#111111' : '#FFFFFF';
            return (
              <View
                style={[
                  styles.qualityOption,
                  selected && { backgroundColor: selectedBackground },
                ]}
              >
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => selectProfile(lowProfile.id)}
                  style={styles.lowMainButton}
                >
                  <View style={styles.qualityCopy}>
                    <View style={styles.qualityTitleRow}>
                      <Text
                        style={[
                          styles.qualityTitle,
                          selected && { color: selectedForeground },
                        ]}
                      >
                        Low
                      </Text>
                      {lowProfile.serverDefault && (
                        <View
                          style={[
                            styles.badge,
                            selected && { backgroundColor: selectedForeground },
                          ]}
                        >
                          <Text
                            style={[
                              styles.badgeText,
                              selected && { color: selectedBackground },
                            ]}
                          >
                            Server
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text
                      style={[
                        styles.qualityDescription,
                        selected && {
                          color: selectedForeground,
                          opacity: 0.78,
                        },
                      ]}
                    >
                      {formatLabel(lowProfile.format).toUpperCase()} ·{' '}
                      {lowProfile.rateKbps
                        ? `${lowProfile.rateKbps} kbps`
                        : 'Server bitrate'}
                    </Text>
                  </View>
                  {selected && <Check size={19} color={selectedForeground} />}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Choose Low bitrate"
                  onPress={openLowBitrateFlyout}
                  style={styles.lowMenuButton}
                >
                  <ChevronDown
                    size={18}
                    color={selected ? selectedForeground : colors.text}
                  />
                </Pressable>
              </View>
            );
          })()}
      </View>
    </ScrollView>
  );
}

export default AudioSettingsScreen;
