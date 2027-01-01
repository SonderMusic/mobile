import React, { useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Text from '../../components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../contexts/theme-context';
import {
  ArrowDownCircle,
  ChevronLeft,
  Disc3,
  Heart,
  ListMusic,
  Trash2,
} from 'lucide-react-native';
import { useOfflineDownloadStore } from '../../stores/offline-downloads-store';
import { downloadManager } from '../../services/download-manager';
import type { DownloadedList } from '../../types/offline-downloads';
import { formatStorageBytes } from '../../services/storage-service';
import { formatCount } from '../../utils/format';
import subsonicService from '../../utils/subsonic';
import { toLocalImageUri } from '../../utils/offline-paths';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LibraryStackParamList } from '../../types';
import { Alert } from '../../components/custom-alert-api';
import { getFontFamily } from '../../utils/fonts';

function DownloadsScreen({ navigation }: NativeStackScreenProps<LibraryStackParamList>) {
  const insets = useSafeAreaInsets();
  const {
    theme: { colors },
  } = useAppTheme();

  const currentAccountKey = useOfflineDownloadStore(state => state.currentAccountKey);
  const lists = useOfflineDownloadStore(state => state.lists);
  const songs = useOfflineDownloadStore(state => state.songs);

  const listsArray = useMemo(() => Object.values(lists), [lists]);
  const activeLists = useMemo(
    () => listsArray.filter(l => l.status === 'downloading' || l.status === 'pending'),
    [listsArray],
  );
  const completedLists = useMemo(
    () => listsArray.filter(l => l.status === 'completed'),
    [listsArray],
  );

  const activeSongs = useMemo(() => {
    return Object.values(songs).filter(
      s => s.status === 'downloading' || s.status === 'pending',
    );
  }, [songs]);

  const totalUsage = useMemo(() => {
    let bytes = 0;
    let completedCount = 0;
    for (const song of Object.values(songs)) {
      if (song.status === 'completed') {
        bytes += song.fileSize;
        completedCount++;
      }
    }
    return { bytes, completedCount };
  }, [songs]);

  const handleOpenList = useCallback(
    async (list: DownloadedList) => {
      if (list.type === 'liked-songs') {
        navigation.navigate('Tracks');
        return;
      }

      if (list.type === 'album') {
        // Fetch detailed album or fallback to reconstructed object
        const result = await subsonicService.getAlbum(list.id).catch(() => null);
        const albumData =
          result?.data ??
          ({
            id: list.id,
            name: list.name,
            artist: list.artistOrOwner || '',
            artistId: '',
            coverArt: list.coverArtId || '',
            songCount: list.totalCount,
            duration: 0,
            playCount: 0,
            created: '',
            year: 0,
            played: '',
            userRating: 0,
            genres: [],
            musicBrainzId: '',
            isCompilation: false,
            sortName: list.name,
            discTitles: [],
            originalReleaseDate: {},
            releaseDate: {},
            releaseTypes: [],
            recordLabels: [],
            moods: [],
            artists: [],
            displayArtist: list.artistOrOwner || '',
            explicitStatus: 'clean',
            version: '',
            song: list.songIds
              .map(id => songs[id]?.originalSong)
              .filter(Boolean),
          } as any);

        navigation.navigate('Album', { album: albumData, pageTitle: list.name });
        return;
      }

      if (list.type === 'playlist') {
        const result = await subsonicService.getPlaylist(list.id).catch(() => null);
        const playlistData =
          result?.data ??
          ({
            id: list.id,
            name: list.name,
            comment: '',
            owner: list.artistOrOwner || '',
            public: false,
            songCount: list.totalCount,
            duration: 0,
            created: '',
            changed: '',
            coverArt: list.coverArtId || '',
            entry: list.songIds
              .map(id => songs[id]?.originalSong)
              .filter(Boolean),
          } as any);

        navigation.navigate(
          ...(['Playlist', { playlist: playlistData, pageTitle: list.name }] as never),
        );
      }
    },
    [navigation, songs],
  );

  const handleRemoveList = useCallback(
    (list: DownloadedList) => {
      Alert.alert(
        'Remove Download',
        `Remove "${list.name}" from offline downloads?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => {
              downloadManager.removeList(list.id);
            },
          },
        ],
      );
    },
    [],
  );

  const handleClearAll = useCallback(() => {
    if (!currentAccountKey) return;
    Alert.alert(
      'Clear All Downloads',
      'Are you sure you want to remove all offline music from this device?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove All',
          style: 'destructive',
          onPress: async () => {
            await downloadManager.clearAccount(currentAccountKey);
          },
        },
      ],
    );
  }, [currentAccountKey]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: colors.background,
          paddingTop: insets.top + 4,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 16,
          marginBottom: 16,
        },
        headerLeft: {
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        },
        backButton: {
          padding: 10,
          borderRadius: 64,
          borderColor: colors.line,
          borderWidth: 1,
        },
        title: {
          flex: 1,
          minWidth: 0,
          fontSize: 32,
          color: colors.text,
          fontFamily: getFontFamily(700, 'normal', 'instrumentSans'),
        },
        clearButton: {
          paddingHorizontal: 12,
          paddingVertical: 6,
          borderRadius: 999,
          borderColor: colors.line,
          borderWidth: 1,
        },
        clearText: {
          color: colors.notification,
          fontSize: 13,
          fontWeight: '600',
        },
        content: {
          paddingHorizontal: 16,
          paddingBottom: insets.bottom + 120,
          gap: 20,
        },
        card: {
          gap: 8,
        },
        cardHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        cardTitle: {
          fontSize: 16,
          fontWeight: '700',
          color: colors.text,
        },
        cardSubtitle: {
          fontSize: 13,
          color: colors.textMuted,
        },
        progressBarTrack: {
          height: 6,
          borderRadius: 3,
          backgroundColor: colors.faint,
          overflow: 'hidden',
          marginTop: 6,
        },
        progressBarFill: {
          height: '100%',
          backgroundColor: colors.primary,
          borderRadius: 3,
        },
        sectionTitle: {
          fontSize: 18,
          fontWeight: '700',
          color: colors.text,
          marginBottom: 8,
        },
        listRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.secondLayerThin,
        },
        artwork: {
          width: 52,
          height: 52,
          borderRadius: 8,
          backgroundColor: colors.secondLayerThin,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        },
        artworkImage: {
          width: '100%',
          height: '100%',
        },
        likedArtwork: {
          backgroundColor: colors.primary,
        },
        rowTextWrap: {
          flex: 1,
          minWidth: 0,
          gap: 3,
        },
        rowTitle: {
          fontSize: 15,
          fontWeight: '600',
          color: colors.text,
        },
        rowSubtitle: {
          fontSize: 12,
          color: colors.textMuted,
        },
        actionButton: {
          padding: 8,
          borderRadius: 64,
        },
        emptyContainer: {
          alignItems: 'center',
          justifyContent: 'center',
          paddingVertical: 64,
          gap: 12,
          paddingHorizontal: 32,
        },
        emptyTitle: {
          fontSize: 18,
          fontWeight: '700',
          color: colors.text,
          textAlign: 'center',
        },
        emptyText: {
          fontSize: 14,
          color: colors.textMuted,
          textAlign: 'center',
          lineHeight: 20,
        },
        activeTrackRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: 6,
        },
      }),
    [colors, insets],
  );

  const renderArtwork = useCallback(
    (item: DownloadedList) => {
      if (item.type === 'liked-songs') {
        return (
          <View style={[styles.artwork, styles.likedArtwork]}>
            <Heart size={24} color="#FFFFFF" fill="#FFFFFF" />
          </View>
        );
      }

      const artworkPath =
        item.artworkPath ||
        item.songIds.map(id => songs[id]?.artworkPath).find(Boolean);

      if (artworkPath) {
        const uri = toLocalImageUri(artworkPath);
        return (
          <View style={styles.artwork}>
            {uri ? (
              <Image source={{ uri }} style={styles.artworkImage} />
            ) : (
              <Disc3 size={24} color={colors.textMuted} />
            )}
          </View>
        );
      }

      if (item.type === 'playlist') {
        return (
          <View style={styles.artwork}>
            <ListMusic size={24} color={colors.textMuted} />
          </View>
        );
      }

      return (
        <View style={styles.artwork}>
          <Disc3 size={24} color={colors.textMuted} />
        </View>
      );
    },
    [styles, colors.textMuted],
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => navigation.goBack()}
            style={styles.backButton}
          >
            <ChevronLeft size={18} color={colors.text} />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>
            downloads
          </Text>
        </View>
        {totalUsage.completedCount > 0 && (
          <Pressable onPress={handleClearAll} style={styles.clearButton}>
            <Text style={styles.clearText}>Clear All</Text>
          </Pressable>
        )}
      </View>

      <FlatList
        data={completedLists}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <>
            {/* Storage Summary */}
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View>
                  <Text style={styles.cardTitle}>Offline Storage</Text>
                  <Text style={styles.cardSubtitle}>
                    {formatStorageBytes(totalUsage.bytes)} used •{' '}
                    {formatCount(totalUsage.completedCount, 'track')} offline
                  </Text>
                </View>
              </View>
            </View>

            {/* In-Progress Section */}
            {activeLists.length > 0 && (
              <View style={[styles.card, { marginTop: 12 }]}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.cardTitle}>Downloading</Text>
                    <Text style={styles.cardSubtitle}>
                      {activeSongs.length} tracks remaining
                    </Text>
                  </View>
                  <ActivityIndicator size="small" color={colors.primary} />
                </View>

                {activeLists.map(activeList => {
                  const progressRatio =
                    activeList.totalCount > 0
                      ? activeList.downloadedCount / activeList.totalCount
                      : 0;
                  return (
                    <View key={activeList.id} style={{ marginTop: 8 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 14,
                            fontWeight: '600',
                            color: colors.text,
                            flex: 1,
                          }}
                        >
                          {activeList.name}
                        </Text>
                        <Text
                          style={{
                            fontSize: 12,
                            color: colors.textMuted,
                            marginLeft: 8,
                          }}
                        >
                          {activeList.downloadedCount}/{activeList.totalCount}
                        </Text>
                      </View>
                      <View style={styles.progressBarTrack}>
                        <View
                          style={[
                            styles.progressBarFill,
                            { width: `${Math.round(progressRatio * 100)}%` },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {completedLists.length > 0 && (
              <Text style={[styles.sectionTitle, { marginTop: 16 }]}>
                Downloaded Collections
              </Text>
            )}
          </>
        }
        renderItem={({ item }) => (
          <Pressable
            android_ripple={{ color: colors.secondLayerThin }}
            onPress={() => handleOpenList(item)}
            style={styles.listRow}
          >
            {renderArtwork(item)}
            <View style={styles.rowTextWrap}>
              <Text numberOfLines={1} style={styles.rowTitle}>
                {item.name}
              </Text>
              <Text numberOfLines={1} style={styles.rowSubtitle}>
                {item.type === 'album'
                  ? `Album • ${item.artistOrOwner || ''} • `
                  : item.type === 'playlist'
                  ? `Playlist • ${item.artistOrOwner || ''} • `
                  : 'Liked Songs • '}
                {formatCount(item.totalCount, 'track')}
                {item.totalBytes > 0 ? ` • ${formatStorageBytes(item.totalBytes)}` : ''}
              </Text>
            </View>
            <Pressable
              hitSlop={8}
              onPress={() => handleRemoveList(item)}
              style={styles.actionButton}
            >
              <Trash2 size={18} color={colors.textMuted} />
            </Pressable>
          </Pressable>
        )}
        ListEmptyComponent={
          activeLists.length === 0 ? (
            <View style={styles.emptyContainer}>
              <ArrowDownCircle size={48} color={colors.textMuted} />
              <Text style={styles.emptyTitle}>No Offline Downloads</Text>
              <Text style={styles.emptyText}>
                Download albums, playlists, or your Liked Songs to listen offline
                anytime without using mobile data.
              </Text>
            </View>
          ) : undefined
        }
      />
    </View>
  );
}

export default DownloadsScreen;
