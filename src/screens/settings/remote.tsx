import { useMemo, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, QrCode, Monitor } from 'lucide-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SettingsStackParamList } from '../../types';
import Text from '../../components/text';
import { useAppTheme } from '../../contexts/theme-context';
import { useRemote, forget, pair } from '../../stores/sonder-remote';
import { getFontFamily } from '../../utils/fonts';
import TouchableScale from '../../components/touchable-scale';

function Scanner({ read }: { read: (value: string) => void }) {
  const { Camera, useCameraDevice, useCodeScanner } =
    require('react-native-vision-camera') as typeof import('react-native-vision-camera');
  const device = useCameraDevice('back');
  const codeScanner = useCodeScanner({
    codeTypes: ['qr'],
    onCodeScanned: codes => {
      if (codes[0]?.value) read(codes[0].value);
    },
  });
  return device ? (
    <Camera
      style={{ height: 260, borderRadius: 18, overflow: 'hidden' }}
      device={device}
      isActive
      codeScanner={codeScanner}
    />
  ) : (
    <Text>Waiting for the rear camera…</Text>
  );
}

export default function RemoteSettings({
  navigation,
}: NativeStackScreenProps<SettingsStackParamList, 'Remote'>) {
  const {
    theme: { colors },
  } = useAppTheme();
  const insets = useSafeAreaInsets();
  const desktops = useRemote(s => s.desktops);
  const [name, setName] = useState('');
  const [scanning, setScanning] = useState(false);
  const [denied, setDenied] = useState(false);
  const [status, setStatus] = useState('');
  const busy = useRef(false);
  const ink = { color: colors.text };
  const muted = { color: colors.textMuted };
  async function scan() {
    if (scanning) {
      setScanning(false);
      return;
    }
    const { Camera } =
      require('react-native-vision-camera') as typeof import('react-native-vision-camera');
    const allowed = (await Camera.requestCameraPermission()) === 'granted';
    setDenied(!allowed);
    setScanning(allowed);
    setStatus('');
  }
  async function read(value: string) {
    if (busy.current) return;
    busy.current = true;
    setScanning(false);
    setStatus('Pairing…');
    try {
      await pair(value, name);
      setName('');
      setStatus('Paired. Choose this desktop from Connect to on Home.');
    } catch (error) {
      setStatus(
        error instanceof Error && error.name === 'Error'
          ? error.message
          : 'Check your Wi-Fi and scan a fresh code.',
      );
    } finally {
      busy.current = false;
    }
  }

  const styles = useMemo(() => StyleSheet.create({
    page: { paddingHorizontal: 20, gap: 20 },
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
    heading: { fontSize: 20, fontWeight: '600', marginTop: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 8,
    },
    field: { borderWidth: 1, borderRadius: 14, padding: 14 },
    button: { justifyContent: 'center', padding: 14, borderRadius: 30 },
    camera: { height: 260, borderRadius: 18, overflow: 'hidden' },
    detail: { flex: 1 },
  }), [colors]);

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 140 },
      ]}
    >
      <View style={styles.header}>
        <TouchableScale
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <ChevronLeft size={18} color={colors.text} />
        </TouchableScale>
        <Text style={[styles.title, ink]}>sonder remote</Text>
      </View>
      <Text style={muted}>
        On the same Wi-Fi, open Remote in Sonder Desktop and generate a control
        QR code. Scan it within two minutes. Guest codes give view-only access
        here.
      </Text>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="Desktop name (optional)"
        placeholderTextColor={colors.textMuted}
        maxLength={40}
        style={[styles.field, ink, { borderColor: colors.line }]}
      />
      {scanning && <Scanner read={read} />}
      <Pressable
        style={[styles.row, styles.button, { backgroundColor: colors.text }]}
        onPress={scan}
        disabled={busy.current}
      >
        <QrCode color={colors.background} />
        <Text style={{ color: colors.background }}>
          {scanning ? 'Cancel' : 'Scan pairing code'}
        </Text>
      </Pressable>
      {denied && (
        <Pressable onPress={() => Linking.openSettings()}>
          <Text style={ink}>Allow camera access in system settings</Text>
        </Pressable>
      )}
      {!!status && (
        <Text accessibilityLiveRegion="polite" style={ink}>
          {status}
        </Text>
      )}
      <Text style={[styles.heading, ink]}>Paired desktops</Text>
      {!desktops.length && <Text style={muted}>No paired desktops yet</Text>}
      {desktops.map(d => (
        <View key={d.origin} style={styles.row}>
          <Monitor color={colors.text} />
          <View style={styles.detail}>
            <Text style={ink}>{d.name}</Text>
            <Text style={muted}>
              {d.origin.slice(7)} · {d.guest ? 'Guest' : 'Control'}
            </Text>
          </View>
          <Pressable hitSlop={8} onPress={() => forget(d)}>
            <Text style={ink}>Forget</Text>
          </Pressable>
        </View>
      ))}
      <Text style={muted}>
        Desktop sessions last up to four hours. Scan a new code when the session
        ends.
      </Text>
    </ScrollView>
  );
}
