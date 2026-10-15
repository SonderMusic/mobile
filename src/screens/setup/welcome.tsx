import { StyleSheet, View } from 'react-native';
import Text from '../../components/text';
import Logo from '../../components/icons/logo';
import { useMemo } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../contexts/theme-context';
import TouchableScale from '../../components/touchable-scale';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SetupStackParamList } from '../../types';
import AuroraBackground from '../../components/aurora-background';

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
          justifyContent: 'flex-start',
          alignItems: 'flex-start',
          paddingTop: insets.top + 16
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
          color: '#FFFFFF',
          fontSize: 16,
          textAlign: 'center',
          width: '100%',
        },
      }),
    [insets, colors],
  );

  return (
    <View style={styles.container}>
      <AuroraBackground style={StyleSheet.absoluteFill} />
      <Logo size={50} fill={colors.text} />
      <Text style={{ color: colors.text, fontSize: 20, fontWeight: '100' }}>
        Welcome to a better listening experience
      </Text>
      <TouchableScale
        style={styles.nextButton}
        onPress={() => {
          navigation.navigate('SelectCountry');
        }}
      >
        <Text style={styles.nextButtonText}>Let's Start</Text>
      </TouchableScale>
    </View>
  );
}

export default WelcomeScreen;
