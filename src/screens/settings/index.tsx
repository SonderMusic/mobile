import RemoteSettings from './remote';
import { MonitorSmartphone } from 'lucide-react-native';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Text from '../../components/text';
import { useAppTheme } from '../../contexts/theme-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Library, LogOut, Palette, AudioLines, Upload, HardDrive, Info, Sparkles, FolderOpen, Clapperboard } from 'lucide-react-native';
import Row from '../../components/row';
import AppearanceSettingsScreen from './appearance';
import subsonicService from '../../utils/subsonic';
import { useSubsonic } from '../../contexts/subsonic-context';
import { createNativeStackNavigator, NativeStackScreenProps } from '@react-navigation/native-stack';
import LibrarySettingsScreen from './library';
import AudioSettingsScreen from './audio';
import MusicTransfer from './music-transfer';
import NaviloadSettingsScreen from './naviload';
import TransferReview from './transfer-review';
import StorageSettingsScreen from './storage';
import AboutSettingsScreen from './about';
import ChangelogScreen from '../changelog';
import LocalFilesSettingsScreen from './local-files';
import CanvasSettingsScreen from './canvas';
import { getFontFamily } from '../../utils/fonts';
import TouchableScale from '../../components/touchable-scale';
import { SettingsStackParamList } from '../../types';

function SettingsScreen({ navigation }: NativeStackScreenProps<SettingsStackParamList, "Main">) {
  const {
    theme: { colors },
  } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { loggedIn, subsonicEnabled } = useSubsonic();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          paddingTop: insets.top + 4,
          backgroundColor: colors.background,
        },
        title: {
          fontSize: 32,
          color: colors.text,
          fontFamily: getFontFamily(700, 'normal', 'instrumentSans'),
        },
        listContent: {
          paddingBottom: insets.bottom + 140,
        },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 12,
        },
        textWrap: {
          flex: 1,
          minWidth: 0,
        },
        backButton: {
          padding: 10,
          borderRadius: 64,
          marginRight: 8,
          borderColor: colors.line,
          borderWidth: 1,
        },
      }),
    [colors, insets],
  );

  return (
    <View style={styles.container}>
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
        <Text style={styles.title}>settings</Text>
      </View>
      <Row onPress={() => navigation.navigate('Appearance')}>
        <Palette size={20} color={colors.text} />
        <Text style={{ color: colors.text, fontSize: 18 }}>Appearance</Text>
      </Row>
      <Row onPress={() => navigation.navigate('Library')}>
        <Library size={20} color={colors.text} />
        <Text style={{ color: colors.text, fontSize: 18 }}>Library</Text>
      </Row>
      <Row onPress={() => navigation.navigate('LocalFiles')}>
        <FolderOpen size={20} color={colors.text} />
        <Text style={{ color: colors.text, fontSize: 18 }}>Local Files</Text>
      </Row>
      <Row onPress={() => navigation.navigate('Remote')}>
        <MonitorSmartphone size={20} color={colors.text} />
        <Text style={{ color: colors.text, fontSize: 18 }}>Sonder Remote</Text>
      </Row>
      <Row onPress={() => navigation.navigate('Audio')}>
        <AudioLines size={20} color={colors.text} />
        <Text style={{ color: colors.text, fontSize: 18 }}>Playback</Text>
      </Row>
      <Row onPress={() => navigation.navigate('Canvas')}>
        <Clapperboard size={20} color={colors.text} />
        <Text style={{ color: colors.text, fontSize: 18 }}>Canvas</Text>
      </Row>
      {subsonicEnabled && (
        <>
          <Row onPress={() => navigation.navigate('Storage')}>
            <HardDrive size={20} color={colors.text} />
            <Text style={{ color: colors.text, fontSize: 18 }}>Storage</Text>
          </Row>
          <Row onPress={() => navigation.navigate('Naviload')}>
            <Upload size={20} color={colors.text} />
            <Text style={{ color: colors.text, fontSize: 18 }}>Naviload</Text>
          </Row>
        </>
      )}
      {subsonicEnabled && loggedIn && (
        <Row
          onPress={() => {
            navigation.navigate('MusicTransfer');
          }}
        >
          <Library size={20} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 18 }}>
            Transfer Your Library
          </Text>
        </Row>
      )}
      <Row onPress={() => navigation.navigate('Changelog')}>
        <Sparkles size={20} color={colors.text} />
        <Text style={{ color: colors.text, fontSize: 18 }}>Changelog</Text>
      </Row>
      <Row onPress={() => navigation.navigate('About')}>
        <Info size={20} color={colors.text} />
        <Text style={{ color: colors.text, fontSize: 18 }}>About</Text>
      </Row>
      {subsonicEnabled && (
        <Row
          onPress={() => {
            if (loggedIn) {
              subsonicService.clearCredentials();
            } else {
              navigation.getParent()?.navigate('Login');
            }
          }}
        >
          <LogOut
            size={20}
            color={loggedIn ? colors.notification : colors.text}
          />
          <Text
            style={{
              color: loggedIn ? colors.notification : colors.text,
              fontSize: 18,
            }}
          >
            {loggedIn ? 'Log Out' : 'Log In'}
          </Text>
        </Row>
      )}
    </View>
  );
}

const SettingsStackNavigator = createNativeStackNavigator<SettingsStackParamList>();

function SettingsNavigator() {
  return (
    <SettingsStackNavigator.Navigator
      screenOptions={{
        header: () => null,
      }}
    >
      <SettingsStackNavigator.Screen name="Main" component={SettingsScreen} />
      <SettingsStackNavigator.Screen name="Remote" component={RemoteSettings} />
      <SettingsStackNavigator.Screen
        name="Appearance"
        component={AppearanceSettingsScreen}
      />
      <SettingsStackNavigator.Screen
        name="Library"
        component={LibrarySettingsScreen}
      />
      <SettingsStackNavigator.Screen
        name="LocalFiles"
        component={LocalFilesSettingsScreen}
      />
      <SettingsStackNavigator.Screen
        name="Audio"
        component={AudioSettingsScreen}
      />
      <SettingsStackNavigator.Screen
        name="Canvas"
        component={CanvasSettingsScreen}
      />
      <SettingsStackNavigator.Screen
        name="Storage"
        component={StorageSettingsScreen}
      />
      <SettingsStackNavigator.Screen
        name="Naviload"
        component={NaviloadSettingsScreen}
      />
      <SettingsStackNavigator.Screen
        name="MusicTransfer"
        component={MusicTransfer}
      />
      <SettingsStackNavigator.Screen
        name="TransferReview"
        component={TransferReview}
      />
      <SettingsStackNavigator.Screen
        name="Changelog"
        component={ChangelogScreen}
        initialParams={{ isModal: true }}
      />
      <SettingsStackNavigator.Screen
        name="About"
        component={AboutSettingsScreen}
      />
    </SettingsStackNavigator.Navigator>
  );
}

export default SettingsNavigator;
