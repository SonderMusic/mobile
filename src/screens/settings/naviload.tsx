import { useMemo, useState } from 'react'
import { Animated, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Text from '../../components/text'
import { useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, Globe, Lock } from 'lucide-react-native'
import { useAppTheme } from '../../contexts/theme-context'
import { getItem, setItem, STORES } from '../../utils/storage'
import { KeyboardAvoidingView, useKeyboardAnimation } from 'react-native-keyboard-controller';
import { getFontFamily } from '../../utils/fonts';

function NaviloadSettingsScreen() {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { theme: { colors } } = useAppTheme()

  const [url, setUrl] = useState(() =>
    getItem<string>(STORES.NAVILOAD_CREDENTIALS, 'url') ?? '',
  )
  const [password, setPassword] = useState(() =>
    getItem<string>(STORES.NAVILOAD_CREDENTIALS, 'password') ?? '',
  )

  const handleSave = () => {
    if (!url || !password) {
      return
    }

    setItem(STORES.NAVILOAD_CREDENTIALS, 'url', url)
    setItem(STORES.NAVILOAD_CREDENTIALS, 'password', password)

    navigation.goBack()
  }

  const { height } = useKeyboardAnimation();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          gap: 32,
          paddingBottom: insets.bottom + 32,
          width: '100%',
          justifyContent: 'flex-start',
          alignItems: 'flex-start',
        },
        header: {
          marginLeft: 16,
        },
        backButton: {
          padding: 8,
          borderRadius: 64,
          marginRight: 8,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
          minWidth: 0,
          zIndex: 1000,
          marginLeft: 16,
          marginTop: insets.top + 16,
        },
        title: {
          color: colors.text,
          fontSize: 25,
          fontWeight: '300',
        },
        subtitle: {
          color: colors.textMuted,
          fontSize: 16,
          fontWeight: '300',
        },
        pageContainer: {
          maxHeight: 520,
          width: '100%',
          overflow: 'hidden',
          gap: 16,
          paddingHorizontal: 20,
        },
        fieldGroup: {
          gap: 8,
        },
        inputWrap: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          flexShrink: 0,
          paddingHorizontal: 14,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: '#97979F29',
          backgroundColor: colors.secondLayerThin,
        },
        label: {
          color: colors.text,
          fontSize: 12,
          letterSpacing: 0.5,
          marginLeft: 4,
        },
        input: {
          flex: 1,
          flexShrink: 0,
          color: colors.text,
          fontSize: 15,
          paddingHorizontal: 12,
          paddingVertical: 12,
        },
        nextButtonContainer: {
          overflow: 'hidden',
          borderRadius: 64,
          textAlign: 'center',
          marginHorizontal: 32,
          position: 'absolute',
          bottom: 16 + insets.bottom,
          transform: [{ translateY: height }],
          left: 0,
          right: 0,
        },
        nextButton: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          width: '100%',
          paddingVertical: 16,
          flexShrink: 0,
          justifyContent: 'center',
          backgroundColor: colors.primary,
        },
        nextButtonText: {
          color: colors.background,
          fontSize: 16,
          textAlign: 'center',
          width: '100%',
          fontFamily: getFontFamily(700, 'normal')
        },
      }),
    [colors, insets],
  )

  return (
    <KeyboardAvoidingView
      behavior={'padding'}
      keyboardVerticalOffset={100}
      style={styles.container}
    >
      <Pressable onPress={() => navigation.goBack()} style={styles.backButton}>
          <ChevronLeft size={24} color={colors.text} />
        </Pressable>
        <View style={styles.header}>
          <Text style={styles.title}>Naviload</Text>
          <Text style={styles.subtitle}>Set up your Naviload instance</Text>
        </View>

      <View style={styles.pageContainer}>
        <View style={styles.fieldGroup}>
          <Text style={styles.label}>URL</Text>
          <View style={styles.inputWrap}>
            <Globe size={18} color={colors.textMuted} />
            <TextInput
              value={url}
              onChangeText={setUrl}
              placeholder="https://naviload.example.com/upload"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={styles.input}
            />
          </View>
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Password</Text>
          <View style={styles.inputWrap}>
            <Lock size={18} color={colors.textMuted} />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Upload password"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={styles.input}
            />
          </View>
        </View>
      </View>
      <Animated.View style={styles.nextButtonContainer}>
        <Pressable
          style={styles.nextButton}
          android_ripple={{ color: 'rgba(34, 197, 94, 0.4)' }}
          onPress={handleSave}
        >
          <Text style={styles.nextButtonText}>log in</Text>
        </Pressable>
      </Animated.View>
    </KeyboardAvoidingView>
  )
}

export default NaviloadSettingsScreen
