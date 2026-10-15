import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  ChevronLeft,
  Plus,
  RefreshCw,
  Sparkles,
  Tag,
  Wrench,
  X,
} from 'lucide-react-native';
import Text from '../components/text';
import TouchableScale from '../components/touchable-scale';
import { useAppTheme } from '../contexts/theme-context';
import { loadChangelog, getReleaseForVersion } from '../utils/changelog';
import { setStoredAppVersion, CURRENT_APP_VERSION } from '../utils/storage';
import type { RootStackParamList } from '../types';
import type {
  ChangelogData,
  ChangelogItem,
  ChangelogItemType,
  ChangelogRelease,
} from '../types/changelog';

type FilterType = 'All' | ChangelogItemType;

export default function ChangelogScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackScreenProps<RootStackParamList, 'Changelog'>['navigation']>();
  const route = useRoute<NativeStackScreenProps<RootStackParamList, 'Changelog'>['route']>();

  const {
    theme: { colors, shadows },
  } = useAppTheme();

  const [loading, setLoading] = useState(true);
  const [changelogData, setChangelogData] = useState<ChangelogData | null>(null);
  const [selectedFilter, setSelectedFilter] = useState<FilterType>('All');

  const jsonUrl = route.params?.jsonUrl;
  const targetVersion = route.params?.version || CURRENT_APP_VERSION;
  const isModal = route.params?.isModal ?? false;

  useEffect(() => {
    let active = true;
    setLoading(true);

    loadChangelog(jsonUrl)
      .then(data => {
        if (active) {
          setChangelogData(data);
          setLoading(false);
        }
      })
      .catch(err => {
        console.warn('Failed to load changelog data:', err);
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [jsonUrl]);

  const release: ChangelogRelease | null = useMemo(() => {
    if (!changelogData) return null;
    return getReleaseForVersion(changelogData, targetVersion);
  }, [changelogData, targetVersion]);

  const filteredItems = useMemo(() => {
    if (!release?.items) return [];
    if (selectedFilter === 'All') return release.items;
    return release.items.filter(item => item.type === selectedFilter);
  }, [release, selectedFilter]);

  const counts = useMemo(() => {
    const items = release?.items ?? [];
    return {
      All: items.length,
      Added: items.filter(i => i.type === 'Added').length,
      Changed: items.filter(i => i.type === 'Changed').length,
      Fixed: items.filter(i => i.type === 'Fixed').length,
    };
  }, [release]);

  const handleDismiss = useCallback(() => {
    setStoredAppVersion(release?.version || CURRENT_APP_VERSION);
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.replace('Main', { screen: 'Home' });
    }
  }, [navigation, release]);

  const renderBadge = (type: ChangelogItemType) => {
    switch (type) {
      case 'Added':
        return (
          <View style={[styles.badge, styles.addedBadge]}>
            <Plus size={12} color="#10b981" />
            <Text style={[styles.badgeText, styles.addedBadgeText]}>Added</Text>
          </View>
        );
      case 'Changed':
        return (
          <View style={[styles.badge, styles.changedBadge]}>
            <RefreshCw size={12} color="#0ea5e9" />
            <Text style={[styles.badgeText, styles.changedBadgeText]}>Changed</Text>
          </View>
        );
      case 'Fixed':
        return (
          <View style={[styles.badge, styles.fixedBadge]}>
            <Wrench size={12} color="#eab308" />
            <Text style={[styles.badgeText, styles.fixedBadgeText]}>Fixed</Text>
          </View>
        );
      default:
        return null;
    }
  };

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: colors.background,
        },
        headerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingTop: insets.top + 8,
          paddingHorizontal: 16,
          paddingBottom: 12,
        },
        closeButton: {
          padding: 8,
          borderRadius: 64,
          position: 'absolute',
          top: insets.top + 8,
          left: 16,
          zIndex: 1000,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
        },
        content: {
          paddingBottom: insets.bottom + 100,
        },
        bannerImage: {
          width: '100%',
          height: 260,
          backgroundColor: colors.secondLayerThin,
        },
        heroHeader: {
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: 12,
          gap: 8,
        },
        versionTagRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          alignSelf: 'flex-start',
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 999,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
        },
        versionTagText: {
          fontSize: 12,
          fontWeight: '700',
          color: colors.primary,
        },
        dateText: {
          fontSize: 12,
          color: colors.textMuted,
        },
        releaseTitle: {
          fontSize: 28,
          fontWeight: '800',
          color: colors.text,
          letterSpacing: -0.5,
        },
        releaseDescription: {
          fontSize: 15,
          lineHeight: 22,
          color: colors.textMuted,
        },
        filterRow: {
          flexDirection: 'row',
          paddingHorizontal: 20,
          paddingVertical: 12,
          gap: 8,
        },
        filterPill: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderRadius: 999,
          backgroundColor: colors.secondLayerThin,
          borderWidth: 1,
          borderColor: colors.faint,
        },
        filterPillActive: {
          backgroundColor: colors.text,
          borderColor: colors.text,
        },
        filterPillText: {
          fontSize: 13,
          fontWeight: '600',
          color: colors.text,
        },
        filterPillTextActive: {
          color: colors.background,
        },
        itemsContainer: {
          paddingHorizontal: 20,
          gap: 16,
          marginTop: 8,
        },
        itemCard: {
          padding: 16,
          borderRadius: 8,
          backgroundColor: colors.secondLayerThin,
          borderWidth: 1,
          borderColor: colors.faint,
          gap: 10,
          boxShadow: shadows.glass,
        },
        itemHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        },
        badge: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 64,
        },
        badgeText: {
          fontSize: 11,
          fontWeight: '700',
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        },
        addedBadge: {
          backgroundColor: '#10b98118',
          borderColor: '#10b98140',
        },
        addedBadgeText: {
          color: '#10b981',
        },
        changedBadge: {
          backgroundColor: '#0ea5e918',
          borderColor: '#0ea5e940',
        },
        changedBadgeText: {
          color: '#0ea5e9',
        },
        fixedBadge: {
          backgroundColor: '#eab30818',
          borderColor: '#eab30840',
        },
        fixedBadgeText: {
          color: '#eab308',
        },
        itemTitle: {
          flex: 1,
          fontSize: 16,
          fontWeight: '700',
          color: colors.text,
        },
        itemDescription: {
          fontSize: 14,
          lineHeight: 20,
          color: colors.textMuted,
        },
        itemImage: {
          width: '100%',
          height: 180,
          borderRadius: 12,
          marginTop: 4,
          backgroundColor: colors.secondLayerThin,
        },
        bottomContainer: {
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom, 16),
          backgroundColor: colors.background,
          borderTopWidth: 1,
          borderTopColor: colors.faint,
        },
        continueButton: {
          backgroundColor: colors.primary,
          paddingVertical: 16,
          borderRadius: 999,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
        },
        continueButtonText: {
          color: '#FFFFFF',
          fontSize: 16,
          fontWeight: '700',
        },
        loadingContainer: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
        },
      }),
    [colors, insets, shadows],
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.text} />
        <Text style={{ color: colors.textMuted }}>Loading changelog...</Text>
      </View>
    );
  }

  const FILTERS: FilterType[] = ['All', 'Added', 'Changed', 'Fixed'];

  return (
    <View style={styles.container}>
      {(isModal || navigation.canGoBack()) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={handleDismiss}
          style={styles.closeButton}
        >
          {isModal ? (
            <X size={20} color={colors.text} />
          ) : (
            <ChevronLeft size={20} color={colors.text} />
          )}
        </Pressable>
      ) : (
        undefined
      )}

      <ScrollView contentContainerStyle={styles.content}>
        {release?.image ? (
          <Image
            source={{ uri: release.image }}
            style={styles.bannerImage}
            resizeMode="cover"
          />
        ) : <View style={{ height: insets.top + 48 }}/>}

        <View style={styles.heroHeader}>
          {release?.date ? (
            <Text style={styles.dateText}>Released {release.date}</Text>
          ) : null}
          <Text style={styles.releaseTitle}>
            {release?.title || `What's New in ${CURRENT_APP_VERSION}`}
          </Text>
          {release?.description ? (
            <Text style={styles.releaseDescription}>{release.description}</Text>
          ) : null}
        </View>

        {/* Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTERS.map(filter => {
            const count = counts[filter];
            if (filter !== 'All' && count === 0) return null;
            const isActive = selectedFilter === filter;
            return (
              <Pressable
                key={filter}
                onPress={() => setSelectedFilter(filter)}
                style={[styles.filterPill, isActive && styles.filterPillActive]}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    isActive && styles.filterPillTextActive,
                  ]}
                >
                  {filter} ({count})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Changelog Items */}
        <View style={styles.itemsContainer}>
          {filteredItems.map((item, idx) => (
            <View key={`${item.title}-${idx}`} style={styles.itemCard}>
              <View style={styles.itemHeader}>
                {renderBadge(item.type)}
                <Text style={styles.itemTitle}>{item.title}</Text>
              </View>

              <Text style={styles.itemDescription}>{item.description}</Text>

              {item.image ? (
                <Image
                  source={{ uri: item.image }}
                  style={styles.itemImage}
                  resizeMode="cover"
                />
              ) : null}
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Floating Bottom Action Bar */}
      <View style={styles.bottomContainer}>
        <TouchableScale style={styles.continueButton} onPress={handleDismiss}>
          <Sparkles size={18} color="#FFFFFF" />
          <Text style={styles.continueButtonText}>
            {isModal ? 'Got It' : 'Explore Sway'}
          </Text>
        </TouchableScale>
      </View>
    </View>
  );
}
