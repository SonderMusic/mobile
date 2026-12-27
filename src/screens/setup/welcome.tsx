import { StyleSheet, View } from 'react-native';
import Text from '../../components/text';
import { useMemo } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../contexts/theme-context';
import TouchableScale from '../../components/touchable-scale';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SetupStackParamList } from '../../types';
import SonderPatternAnimated from '../../components/SonderPatternAnimated';
import { getFontFamily } from '../../utils/fonts';
import Wordmark from '../../components/wordmark';

type Props = NativeStackScreenProps<SetupStackParamList, 'Welcome'>;

function WelcomeScreen({ navigation }: Props) {
  const {
    theme: { colors },
  } = useAppTheme();
  const insets = useSafeAreaInsets();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          padding: 32,
          position: 'static',
          justifyContent: 'center',
          alignItems: 'flex-start'
        },
        nextButtonContainer: {
          boxShadow: 'inset 0 1px 0 #97979F0A',
          borderColor: '#97979F0A',
          borderWidth: 1,
        },
        nextButton: {
          position: 'absolute',
          bottom: insets.bottom + 32,
          borderRadius: 64,
          left: 32,
          right: 32,
          overflow: 'hidden',
          backgroundColor: colors.primary,
          padding: 16,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
        },
        nextButtonText: {
          color: colors.background,
          fontSize: 16,
          textAlign: 'center',
          width: '100%',
          fontFamily: getFontFamily(700, 'normal')
        },
      }),
    [insets, colors],
  );

  return (
    <View style={styles.container}>
      <SonderPatternAnimated color={colors.text} opacity={0.05} tileWidth={160} />
      <Text style={{ color: colors.text, fontSize: 20, fontFamily: getFontFamily(500, 'normal') }}>
        welcome to
      </Text>
      <Wordmark color={colors.text} />
      <TouchableScale
        style={styles.nextButton}
        onPress={() => {
          navigation.navigate('SelectCountry');
        }}
      >
        <Text style={styles.nextButtonText}>let's start</Text>
      </TouchableScale>
    </View>
  );
}

export default WelcomeScreen;
