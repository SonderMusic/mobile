import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Text from '../../components/text';
import { pick } from '@react-native-documents/picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  CloudUpload,
  FileAudio,
  FolderInput,
  FolderTree,
  Trash2,
} from 'lucide-react-native';
import { useAppTheme } from '../../contexts/theme-context';
import { getItem, STORES } from '../../utils/storage';
import {
  uploadOneFile,
  PickedFile,
  FolderMode,
} from '../../utils/naviload';
import {
  DEFAULT_UPLOAD_PATTERN,
  UPLOAD_PATTERN_TOKENS,
  sanitizeUploadSubdir,
} from '../../utils/upload-patterns';
import { LibraryStackParamList } from '../../types';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getFontFamily } from '../../utils/fonts';
import TouchableScale from '../../components/touchable-scale';

type UploadProgress = {
  current: number;
  total: number;
};

function UploadSongsScreen({
  navigation,
}: NativeStackScreenProps<LibraryStackParamList, 'UploadSongs'>) {
  const insets = useSafeAreaInsets();
  const {
    theme: { colors },
  } = useAppTheme();

  const [files, setFiles] = useState<PickedFile[]>([]);
  const [subdir, setSubdir] = useState('');
  const [folderMode, setFolderMode] = useState<FolderMode>('pattern');
  const [pattern, setPattern] = useState(DEFAULT_UPLOAD_PATTERN);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failureDetails, setFailureDetails] = useState<string[]>([]);

  const haveCredentials = useMemo(
    () =>
      !!getItem<string>(STORES.NAVILOAD_CREDENTIALS, 'url') &&
      !!getItem<string>(STORES.NAVILOAD_CREDENTIALS, 'password'),
    [],
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          paddingTop: insets.top + 4,
          backgroundColor: colors.background,
        },
        headerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          marginBottom: 16,
          marginHorizontal: 16,
        },
        backButton: {
          padding: 8,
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
          paddingHorizontal: 16,
          paddingBottom: insets.bottom + 120,
        },
        label: {
          color: colors.textMuted,
          fontSize: 13,
          fontWeight: '600',
          marginBottom: 6,
          marginTop: 16,
          fontFamily: getFontFamily(600, 'normal', 'jetBrainsMono'),
        },
        inputWrap: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          borderWidth: 2,
          borderColor: colors.line,
        },
        input: {
          flex: 1,
          color: colors.text,
          fontSize: 15,
          paddingVertical: 12,
        },
        hint: {
          color: colors.notification,
          fontSize: 13,
          marginTop: 8,
        },
        modeRow: {
          flexDirection: 'row',
          gap: 10,
        },
        modeOption: {
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingVertical: 12,
          paddingHorizontal: 12,
          borderTopRightRadius: 20,
          borderWidth: 2,
          borderColor: colors.text,
        },
        modeOptionActive: {
          backgroundColor: colors.text,
        },
        modeTextWrap: {
          flex: 1,
          minWidth: 0,
        },
        modeTitle: {
          color: colors.text,
          fontSize: 14,
          fontWeight: '600',
        },
        modeTitleActive: {
          color: colors.background,
        },
        modeHint: {
          color: colors.textMuted,
          fontSize: 11,
          marginTop: 2,
          lineHeight: 15,
        },
        modeHintActive: {
          color: colors.secondLayer,
        },
        patternHint: {
          color: colors.textMuted,
          fontSize: 12,
          marginTop: 8,
          lineHeight: 18,
        },
        pickerButton: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          paddingVertical: 14,
          borderRadius: 50,
          backgroundColor: colors.secondLayer,
          marginTop: 16,
        },
        pickerButtonText: {
          color: colors.text,
          fontSize: 15,
          fontWeight: '600',
        },
        fileRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: colors.secondLayerThin,
        },
        fileIcon: {},
        fileTextWrap: {
          flex: 1,
          minWidth: 0,
        },
        fileTitle: {
          color: colors.text,
          fontSize: 14,
          fontWeight: '500',
        },
        fileSubtitle: {
          color: colors.textMuted,
          fontSize: 12,
          marginTop: 2,
        },
        fileRemove: {
          padding: 6,
        },
        uploadButton: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          paddingVertical: 14,
          borderRadius: 60,
          backgroundColor: colors.text,
          marginTop: 20,
          marginBottom: 8,
        },
        uploadButtonDisabled: {
          opacity: 0.4,
        },
        uploadButtonText: {
          color: colors.background,
          fontSize: 15,
          fontWeight: '700',
        },
        message: {
          fontSize: 13,
          marginTop: 8,
          textAlign: 'center',
        },
        messageError: {
          color: colors.notification,
        },
        messageSuccess: {
          color: colors.primary,
        },
        detailsList: {
          marginTop: 6,
          paddingHorizontal: 8,
        },
        detailItem: {
          color: colors.notification,
          fontSize: 12,
          marginTop: 4,
        },
      }),
    [colors, insets],
  );

  const handlePick = async () => {
    if (!haveCredentials) {
      setError(
        'Naviload credentials are not configured. Add your URL and password in Settings → Naviload first.',
      );
      setResult(null);
      setFailureDetails([]);
      return;
    }

    try {
      const picked = await pick({
        allowMultiSelection: true,
        copyTo: 'cachesDirectory',
      });
      const mapped = picked
        .filter(f => f.uri)
        .map(f => ({
          uri: f.uri,
          name: f.name || 'file',
          type: f.type || 'audio/mpeg',
          size: f.size,
        }));
      if (mapped.length > 0) {
        setFiles(prev => [...prev, ...mapped]);
        setError(null);
        setResult(null);
        setFailureDetails([]);
      }
    } catch (e) {
      if ((e as { code?: string })?.code === 'DOCUMENT_PICKER_CANCELED') return;
      setError('Failed to pick files.');
      setResult(null);
      setFailureDetails([]);
    }
  };

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleUpload = async () => {
    if (files.length === 0 || uploading) return;

    setUploading(true);
    setError(null);
    setResult(null);
    setFailureDetails([]);

    try {
      const trimmedSubdir = sanitizeUploadSubdir(subdir);
      const trimmedPattern = pattern.trim() || DEFAULT_UPLOAD_PATTERN;

      const failures: string[] = [];
      let uploadedCount = 0;

      for (const [index, currentFile] of files.entries()) {
        setProgress({ current: index + 1, total: files.length });

        try {
          await uploadOneFile(currentFile, {
            folderMode,
            ...(folderMode === 'pattern'
              ? { folderPattern: trimmedPattern }
              : trimmedSubdir
                ? { subdir: trimmedSubdir }
                : {}),
          });
          uploadedCount += 1;
        } catch (err) {
          failures.push(
            `${currentFile.name}: ${
              err instanceof Error ? err.message : 'Upload failed.'
            }`,
          );
        }
      }

      if (failures.length === 0) {
        setResult(
          `Uploaded ${uploadedCount} ${
            uploadedCount === 1 ? 'file' : 'files'
          }.`,
        );
        setSubdir('');
        setFiles([]);
      } else {
        setFailureDetails(failures);
        setError(
          uploadedCount > 0
            ? `Uploaded ${uploadedCount} of ${files.length} files.`
            : 'Upload failed.',
        );
      }
    } catch {
      setError('Upload failed. Check the server logs.');
    } finally {
      setUploading(false);
      setProgress(null);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableScale
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <ChevronLeft size={24} color={colors.text} />
        </TouchableScale>
        <Text style={styles.title}>upload songs</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {!haveCredentials ? (
          <Text style={styles.hint}>
            Naviload credentials are not configured. Add your URL and password
            in Settings → Naviload before uploading.
          </Text>
        ) : null}

        <TouchableScale
          onPress={handlePick}
          disabled={uploading}
          style={[
            styles.pickerButton,
            uploading ? styles.uploadButtonDisabled : {},
          ]}
        >
          <FileAudio size={16} color={colors.text} />
          <Text style={styles.pickerButtonText}>choose files</Text>
        </TouchableScale>

        <Text style={styles.label}>Organize uploads</Text>
        <View
          style={[styles.modeRow, uploading ? styles.uploadButtonDisabled : {}]}
        >
          <TouchableScale
            onPress={() => setFolderMode('fixed')}
            disabled={uploading}
            accessibilityRole="button"
            accessibilityState={{ selected: folderMode === 'fixed' }}
            style={[
              styles.modeOption,
              folderMode === 'fixed' ? styles.modeOptionActive : {},
            ]}
          >
            <FolderInput
              size={20}
              color={
                folderMode === 'fixed' ? colors.background : colors.textMuted
              }
            />
            <View style={styles.modeTextWrap}>
              <Text
                style={[
                  styles.modeTitle,
                  folderMode === 'fixed' && styles.modeTitleActive,
                ]}
              >
                One folder
              </Text>
              <Text
                style={[
                  styles.modeHint,
                  folderMode === 'fixed' && styles.modeHintActive,
                ]}
              >
                All songs together
              </Text>
            </View>
          </TouchableScale>

          <TouchableScale
            onPress={() => setFolderMode('pattern')}
            disabled={uploading}
            accessibilityRole="button"
            accessibilityState={{ selected: folderMode === 'pattern' }}
            style={[
              styles.modeOption,
              folderMode === 'pattern' ? styles.modeOptionActive : {},
            ]}
          >
            <FolderTree
              size={20}
              color={
                folderMode === 'pattern' ? colors.background : colors.textMuted
              }
            />
            <View style={styles.modeTextWrap}>
              <Text
                style={[
                  styles.modeTitle,
                  folderMode === 'pattern' && styles.modeTitleActive,
                ]}
              >
                By metadata
              </Text>
              <Text
                style={[
                  styles.modeHint,
                  folderMode === 'pattern' && styles.modeHintActive,
                ]}
              >
                Server resolves folders
              </Text>
            </View>
          </TouchableScale>
        </View>

        <Text style={styles.label}>
          {folderMode === 'fixed' ? 'Folder (optional)' : 'Folder pattern'}
        </Text>
        <View
          style={[styles.inputWrap, uploading && styles.uploadButtonDisabled]}
        >
          {folderMode === 'fixed' ? (
            <FolderInput size={18} color={colors.textMuted} />
          ) : (
            <FolderTree size={18} color={colors.textMuted} />
          )}
          {folderMode === 'fixed' ? (
            <TextInput
              cursorColor={colors.text}
              value={subdir}
              onChangeText={setSubdir}
              editable={!uploading}
              placeholder="e.g. albums/MyAlbum"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
            />
          ) : (
            <TextInput
              value={pattern}
              cursorColor={colors.text}
              onChangeText={setPattern}
              editable={!uploading}
              placeholder={DEFAULT_UPLOAD_PATTERN}
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
            />
          )}
        </View>
        {folderMode === 'pattern' ? (
          <Text style={styles.patternHint}>
            Tags: {UPLOAD_PATTERN_TOKENS.join(', ')}. Use / between folders;
            empty uses {DEFAULT_UPLOAD_PATTERN}.
          </Text>
        ) : (
          <Text style={styles.patternHint}>
            Leave empty to upload to the root.
          </Text>
        )}

        {files.map((file, index) => (
          <View key={`${file.name}-${file.uri}`} style={styles.fileRow}>
            <View style={styles.fileIcon}>
              <FileAudio size={18} color={colors.text} />
            </View>
            <View style={styles.fileTextWrap}>
              <Text numberOfLines={1} style={styles.fileTitle}>
                {file.name}
              </Text>
            </View>
            <Pressable
              onPress={() => removeFile(index)}
              disabled={uploading}
              hitSlop={8}
              style={[
                styles.fileRemove,
                uploading && styles.uploadButtonDisabled,
              ]}
            >
              <Trash2 size={18} color={colors.notification} />
            </Pressable>
          </View>
        ))}

        {files.length > 0 ? (
          <Pressable
            onPress={handleUpload}
            disabled={uploading}
            android_ripple={{ color: colors.secondLayer }}
            style={[
              styles.uploadButton,
              uploading && styles.uploadButtonDisabled,
            ]}
          >
            {uploading ? (
              <ActivityIndicator color={colors.background} />
            ) : null}
            <Text style={styles.uploadButtonText}>
              {uploading
                ? progress
                  ? `uploading ${progress.current} of ${progress.total}…`
                  : 'uploading…'
                : `upload ${files.length} file${files.length > 1 ? 's' : ''}`}
            </Text>
          </Pressable>
        ) : (
          <View
            style={{
              alignItems: 'center',
              marginTop: 40,
              paddingHorizontal: 16,
            }}
          >
            <CloudUpload size={24} color={colors.textMuted} />
            <Text
              style={{ color: colors.textMuted, fontSize: 13, marginTop: 8 }}
            >
              No files selected yet.
            </Text>
          </View>
        )}

        {error ? (
          <Text style={[styles.message, styles.messageError]}>{error}</Text>
        ) : null}
        {failureDetails.length > 0 ? (
          <View style={styles.detailsList}>
            {failureDetails.slice(0, 5).map((detail, index) => (
              <Text key={`${detail}-${index}`} style={styles.detailItem}>
                • {detail}
              </Text>
            ))}
            {failureDetails.length > 5 ? (
              <Text style={styles.detailItem}>
                …and {failureDetails.length - 5} more.
              </Text>
            ) : null}
          </View>
        ) : null}
        {result ? (
          <Text style={[styles.message, styles.messageSuccess]}>{result}</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

export default UploadSongsScreen;
