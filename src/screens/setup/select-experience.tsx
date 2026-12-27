import { Image, Pressable, StyleSheet, View } from 'react-native';
import Text from '../../components/text';
import { useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../contexts/theme-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ChevronLeft, Radio } from 'lucide-react-native';
import { SetupStackParamList } from '../../types';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import TouchableScale from '../../components/touchable-scale';
import { useSubsonic } from '../../contexts/subsonic-context';
import { getFontFamily } from '../../utils/fonts';
import Logo from '../../components/icons/logo';
type Props = NativeStackScreenProps<SetupStackParamList, 'SelectExperience'>;

function SelectExperienceScreen({ navigation }: Props) {
  const { theme: { colors } } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { setSubsonicEnabled } = useSubsonic();
  const [selectedExperience, setSelectedExperience] = useState<'full' | 'radio'>('full');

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
          marginLeft: 16,
          fontFamily: getFontFamily(900, 'normal', 'unbounded'),
        },
        pageContainer: {
          flex: 1,
          width: '100%',
          overflow: 'hidden',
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
        experience: {
          borderTopRightRadius: 40,
          borderWidth: 2,
          borderColor: colors.text,
          color: colors.text,
          padding: 28,
          width: "100%",
        },
        selectedExperience: {
          backgroundColor: colors.text,
          color: colors.background
        }
      }),
    [insets, colors],
  );

  return (
    <View style={styles.container}>
      <View style={styles.pageContainer}>
        <Text style={styles.title}>what will you listen to?</Text>
        <Text style={{ marginTop: 14, color: colors.text, marginLeft: 16, fontFamily: getFontFamily('regular', 'normal') }}>Pick a starting point. Both can be changed later, and you can add a server any time.</Text>
        <View style={{ gap: 20, paddingHorizontal: 20, flex: 1, width: "100%", justifyContent: "center" }}>
          <TouchableScale
            style={[styles.experience, selectedExperience === 'radio' ? styles.selectedExperience : {}]}
            onPress={() => setSelectedExperience('radio')}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Radio size={40} color={selectedExperience === 'radio' ? colors.background : colors.text} />
              {selectedExperience === 'radio' && (
                <Text style={{ fontFamily: getFontFamily('regular', 'normal', 'jetBrainsMono'), fontSize: 12, color: colors.background }}>SELECTED</Text>
              )}
            </View>
            <Text style={{ fontFamily: getFontFamily('bold', 'normal', 'unbounded'), fontSize: 20, marginTop: 28, color: selectedExperience === 'radio' ? colors.background : colors.text }}>radio only</Text>
            <View>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 5 }}>
                <Text style={{ color: selectedExperience === 'radio' ? colors.background : colors.text, fontSize: 16 }}>+</Text>
                <Text style={{ color: selectedExperience === 'radio' ? colors.background : colors.text }}>Stations for your country first</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 5 }}>
                <Text style={{ color: selectedExperience === 'radio' ? colors.background : colors.text, fontSize: 16 }}>+</Text>
                <Text style={{ color: selectedExperience === 'radio' ? colors.background : colors.text }}>Search by name, genre or language</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 5 }}>
                <Text style={{ color: selectedExperience === 'radio' ? colors.background : colors.text, fontSize: 16 }}>+</Text>
                <Text style={{ color: selectedExperience === 'radio' ? colors.background : colors.text }}>Save favourites</Text>
              </View>
            </View>
          </TouchableScale>
          <TouchableScale
            style={[styles.experience, selectedExperience === 'full' ? styles.selectedExperience : {}]}
            onPress={() => setSelectedExperience('full')}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Logo size={40} color={selectedExperience === 'full' ? colors.background : colors.text} />
              {selectedExperience === 'full' && (
                <Text style={{ fontFamily: getFontFamily('regular', 'normal', 'jetBrainsMono'), fontSize: 12, color: colors.background }}>SELECTED</Text>
              )}
            </View>
            <Text style={{ fontFamily: getFontFamily('bold', 'normal', 'unbounded'), fontSize: 20, marginTop: 28, color: selectedExperience === 'full' ? colors.background : colors.text }}>radio + opensubsonic</Text>
            <View>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 5 }}>
                <Text style={{ color: selectedExperience === 'full' ? colors.background : colors.text, fontSize: 16 }}>+</Text>
                <Text style={{ color: selectedExperience === 'full' ? colors.background : colors.text }}>Everything in radio only</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 5 }}>
                <Text style={{ color: selectedExperience === 'full' ? colors.background : colors.text, fontSize: 16 }}>+</Text>
                <Text style={{ color: selectedExperience === 'full' ? colors.background : colors.text }}>Albums, artists, playlists, lyrics</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 5 }}>
                <Text style={{ color: selectedExperience === 'full' ? colors.background : colors.text, fontSize: 16 }}>+</Text>
                <Text style={{ color: selectedExperience === 'full' ? colors.background : colors.text }}>Works with any OpenSubsonic server</Text>
              </View>
            </View>
          </TouchableScale>
        </View>
      </View>
      <View style={styles.navigationContainer}>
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
          onPress={() => {
            if (selectedExperience === "full") {
              setSubsonicEnabled(true);
              navigation.navigate('SetupSubsonic');
            } else {
              setSubsonicEnabled(false);
              navigation.navigate('LocalMedia');
            }
          }}
        >
          <Text style={styles.nextButtonText}>next</Text>
        </TouchableScale>
      </View>
    </View>
  );
}

export default SelectExperienceScreen;
