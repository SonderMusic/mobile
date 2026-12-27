import { ActivityIndicator, Animated, KeyboardAvoidingView, StyleSheet, TextInput, View } from 'react-native';
import Text from '../../components/text';
import { useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import subsonicService from '../../utils/subsonic';
import { useAppTheme } from '../../contexts/theme-context';
import { useKeyboardAnimation } from 'react-native-keyboard-controller';
import { ChevronLeft } from 'lucide-react-native';
import { useSubsonic } from '../../contexts/subsonic-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList, SetupStackParamList } from '../../types';
import { CompositeScreenProps } from '@react-navigation/native';
import TouchableScale from '../../components/touchable-scale';
import { getFontFamily } from '../../utils/fonts';

type SetupSubsonicNavigationProp = CompositeScreenProps<
  NativeStackScreenProps<SetupStackParamList, 'SetupSubsonic'>,
  NativeStackScreenProps<RootStackParamList>
>;

function SetupOpenSubsonicScreen({ navigation }: SetupSubsonicNavigationProp) {
  const {
    theme: { colors },
  } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { height } = useKeyboardAnimation();
  const { setSubsonicEnabled, loggedIn } = useSubsonic();
  const handleSave = async () => {
    if (loggedIn) {
      navigation.navigate('LocalMedia');
      return;
    }
    if (!serverUrl || !username || !password) {
      setError('Please fill in server URL, username, and password');
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const status = await subsonicService.setCredentials(
        username,
        password,
        serverUrl,
      );
      if (status.success) {
        setPassword('');
        setSubsonicEnabled(true);
        navigation.navigate('LocalMedia');
      } else {
        setError(
          status.error ||
            'Failed to authenticate with the server. Please check your credentials and server URL.',
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'An unexpected error occurred',
      );
    } finally {
      setLoading(false);
    }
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
        title: {
          color: colors.text,
          fontSize: 18,
          fontFamily: getFontFamily(900, 'normal', 'unbounded'),
        },
        subtitle: {
          color: colors.textMuted,
          fontSize: 16,
          fontWeight: '300',
        },
        pageContainer: {
          flex: 1,
          width: '100%',
          overflow: 'hidden',
          paddingHorizontal: 16,
        },
        form: {
          gap: 14,
          marginTop: 22
        },
        fieldGroup: {
          gap: 8,
        },
        label: {
          color: "#5c5c5c",
          fontSize: 12,
          textTransform: 'uppercase',
          fontFamily: getFontFamily('regular', 'normal', 'jetBrainsMono'),
        },
        input: {
          borderWidth: 2,
          borderColor: '#5C5C5C',
          color: colors.text,
          paddingHorizontal: 12,
          paddingVertical: 12,
        },
        focusedInput: {
          borderColor: colors.text,
        },
        statusText: {
          fontSize: 12,
          fontWeight: '700',
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        },
        successText: {
          color: '#22c55e',
        },
        errorText: {
          color: '#ef4444',
        },
        actionRow: {
          flexDirection: 'row',
          justifyContent: 'flex-end',
          gap: 8,
          marginTop: 8,
        },
        iconButton: {
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#97979F29',
        },
        iconButtonAccent: {
          backgroundColor: 'rgba(34, 197, 94, 0.24)',
        },
        iconButtonDanger: {
          backgroundColor: 'rgba(239, 68, 68, 0.24)',
        },
        row: {
          flexDirection: 'row',
        },
        header: {
          marginLeft: 16,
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
    [insets, colors, height],
  );

  return (
    <KeyboardAvoidingView
      behavior={'padding'}
      keyboardVerticalOffset={insets.bottom * -1}
      style={styles.container}
    >
      <View style={styles.pageContainer}>
        <Text style={styles.title}>connect your server</Text>
        <Text style={{ marginTop: 14, color: colors.text, fontFamily: getFontFamily('regular', 'normal') }}>Enter the address you use to open it in a browser.</Text>
        {error && (
          <Text style={[styles.statusText, styles.errorText]}>{error}</Text>
        )}

        <View style={styles.form}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Server URL</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              value={serverUrl}
              onChangeText={setServerUrl}
              placeholder="https://your-server.com"
              placeholderTextColor="#A1A1AA"
              style={styles.input}
              cursorColor={colors.text}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Username</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              value={username}
              onChangeText={setUsername}
              placeholder="Your username"
              placeholderTextColor="#A1A1AA"
              style={styles.input}
              cursorColor={colors.text}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Password</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              placeholder="Your password"
              placeholderTextColor="#A1A1AA"
              style={styles.input}
              cursorColor={colors.text}
            />
          </View>
        </View>
      </View>

      <Animated.View style={styles.navigationContainer}>
        <TouchableScale
          style={styles.backButton}
          onPress={() => {
            navigation.goBack();
          }}
        >
          <Text style={styles.backButtonText}>back</Text>
        </TouchableScale>
        <TouchableScale
          style={styles.nextButton}
          onPress={handleSave}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color={colors.text} size={16} />
          ) : !loggedIn ? (
            <Text style={styles.nextButtonText}>log in</Text>
          ) : (
            <Text style={styles.nextButtonText}>continue</Text>
          )}
        </TouchableScale>
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

export default SetupOpenSubsonicScreen;
