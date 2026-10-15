import type { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  Home: undefined;
  Library: undefined;
  Search: undefined;
};

export type CommonStackParamList = {
  AlbumList: { pageTitle: string; albums: any[] };
  Album: { pageTitle: string; album: any };
  ArtistDetail: { pageTitle: string; artist: any };
  StationList: { pageTitle: string; stations: any[] };
  Playlist: { pageTitle: string; playlist: any };
  Curation: { pageTitle: string; curation: any };
  Login: undefined;
};

export type LibraryStackParamList = CommonStackParamList & {
  LibraryMain: undefined;
  Tracks: undefined;
  Albums: undefined;
  Artist: undefined;
  Playlists: undefined;
  Curations: undefined;
  Stations: undefined;
  CreatePlaylist: undefined;
  CreateCuration: undefined;
  CreateStation: undefined;
  Downloads: undefined;
};

export type SetupStackParamList = {
  Welcome: undefined;
  SelectCountry: undefined;
  SelectExperience: undefined;
  SetupSubsonic: undefined;
};

export type SettingsStackParamList = {
  Main: undefined;
  Appearance: undefined;
  Library: undefined;
  Audio: undefined;
  Storage: undefined;
  Naviload: undefined;
  MusicTransfer: undefined;
  TransferReview: undefined;
  About: undefined;
  Changelog: { jsonUrl?: string; isModal?: boolean; version?: string } | undefined;
};

export type RootStackParamList = {
  Blank: undefined;
  Main: NavigatorScreenParams<MainTabParamList>;
  Settings: NavigatorScreenParams<SettingsStackParamList>;
  Login: undefined;
  NowPlaying: undefined;
  Setup: NavigatorScreenParams<SetupStackParamList>;
  CarHome: undefined;
  Changelog: { jsonUrl?: string; isModal?: boolean; version?: string } | undefined;
};

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
