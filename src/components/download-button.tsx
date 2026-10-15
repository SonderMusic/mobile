import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { CheckCircle2, Download } from 'lucide-react-native';
import { useAppTheme } from '../contexts/theme-context';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import { downloadManager } from '../services/download-manager';
import type { SubsonicSong } from '../types/subsonic';
import type { DownloadListType } from '../types/offline-downloads';
import TouchableScale from './touchable-scale';
import { Alert } from './custom-alert-api';

interface DownloadButtonProps {
  listId: string;
  listType: DownloadListType;
  listName: string;
  artistOrOwner?: string;
  coverArtId?: string;
  songs: SubsonicSong[];
  size?: number;
  style?: ViewStyle;
}

export const DownloadButton: React.FC<DownloadButtonProps> = ({
  listId,
  listType,
  listName,
  artistOrOwner,
  coverArtId,
  songs,
  size = 20,
  style,
}) => {
  const {
    theme: { colors },
  } = useAppTheme();

  const list = useOfflineDownloadStore(state => state.lists[listId]);
  const status = list?.status ?? 'idle';
  const isDownloaded = status === 'completed';
  const isDownloading = status === 'downloading' || status === 'pending';

  const handlePress = useCallback(async () => {
    if (isDownloaded) {
      Alert.alert(
        'Remove Download',
        `Do you want to remove "${listName}" from offline downloads?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => {
              downloadManager.removeList(listId);
            },
          },
        ],
      );
      return;
    }

    if (isDownloading) {
      Alert.alert(
        'Download in Progress',
        `"${listName}" is currently downloading (${list?.downloadedCount ?? 0}/${list?.totalCount ?? songs.length} tracks). Do you want to cancel?`,
        [
          { text: 'Keep Downloading', style: 'cancel' },
          {
            text: 'Cancel Download',
            style: 'destructive',
            onPress: () => {
              downloadManager.removeList(listId);
            },
          },
        ],
      );
      return;
    }

    if (!songs.length) {
      Alert.alert('Cannot Download', 'No tracks found in this collection to download.');
      return;
    }

    try {
      await downloadManager.downloadList(
        {
          id: listId,
          type: listType,
          name: listName,
          artistOrOwner,
          coverArtId,
        },
        songs,
      );
    } catch (error) {
      Alert.alert(
        'Download Failed',
        error instanceof Error ? error.message : 'Please check your connection and try again.',
      );
    }
  }, [
    isDownloaded,
    isDownloading,
    listName,
    listId,
    list?.downloadedCount,
    list?.totalCount,
    songs,
    listType,
    artistOrOwner,
    coverArtId,
  ]);

  return (
    <TouchableScale
      onPress={handlePress}
      style={[styles.button, { backgroundColor: colors.secondLayerThin, borderColor: colors.faint }, style || {}]}
      hitSlop={8}
    >
      {isDownloading ? (
        <ActivityIndicator size={size - 2} color={colors.primary} />
      ) : isDownloaded ? (
        <CheckCircle2 size={size} color={colors.primary} />
      ) : (
        <Download size={size} color={colors.text} />
      )}
    </TouchableScale>
  );
};

const styles = StyleSheet.create({
  button: {
    padding: 12,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});
