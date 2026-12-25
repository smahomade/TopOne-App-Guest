import { ActivityIndicator, BackHandler, Image, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';

import { useRealtimeQuery } from '@/hooks/useRealtimeQuery';
import { fetchGalleryImages, GALLERY_CONTENT_TABLES, type GalleryImage } from '@/lib/adminContent';
import { images } from '../../constants';
import CoverPhoto from '../../components/CoverPhoto';
import LoadProblem from '../../components/LoadProblem';
import PhotoViewer from '../../components/PhotoViewer';
import SalonLogo from '../../components/SalonLogo';

// The image's own text from the staff app, or the year and subtitle as before.
function getImageCaption(image: GalleryImage) {
  return image.caption?.trim() || [image.year, image.subtitle].filter(Boolean).join(' · ');
}

const Collection = () => {
  const [selectedBundle, setSelectedBundle] = useState<string | null>(null);
  // The image open full screen.
  const [viewerStartIndex, setViewerStartIndex] = useState<number | null>(null);

  // Leaving the tab closes the open bundle, so coming back shows every bundle.
  useFocusEffect(
    useCallback(() => {
      return () => {
        setSelectedBundle(null);
        setViewerStartIndex(null);
      };
    }, [])
  );

  const {
    data: galleryResult,
    error,
    loading,
    refreshing,
    refetch,
    retry,
  } = useRealtimeQuery({
    fetcher: fetchGalleryImages,
    initialData: {
      data: [],
      sourceTable: null,
    },
    tables: GALLERY_CONTENT_TABLES,
  });

  const galleryImages = galleryResult.data;
  const galleryByBundle = useMemo(() => galleryImages.reduce<Record<string, typeof galleryImages>>((groups, image) => {
    const bundleKey = image.title?.trim() || 'Collection';

    if (!groups[bundleKey]) {
      groups[bundleKey] = [];
    }

    groups[bundleKey].push(image);

    return groups;
  }, {}), [galleryImages]);

  const orderedBundles = useMemo(() => {
    const seenBundles = new Set<string>();
    const bundlesInSortOrder: string[] = [];

    for (const image of galleryImages) {
      const bundleKey = image.title?.trim() || 'Collection';

      if (seenBundles.has(bundleKey)) {
        continue;
      }

      seenBundles.add(bundleKey);
      bundlesInSortOrder.push(bundleKey);
    }

    return bundlesInSortOrder;
  }, [galleryImages]);

  const activeBundle = selectedBundle && galleryByBundle[selectedBundle] ? selectedBundle : null;
  const activeBundleImages = activeBundle ? galleryByBundle[activeBundle] : [];

  // Android's Back button closes the open bundle, like the arrow above it.
  useFocusEffect(
    useCallback(() => {
      if (!activeBundle) {
        return;
      }

      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        setSelectedBundle(null);
        return true;
      });

      return () => subscription.remove();
    }, [activeBundle])
  );

  const activeBundleYearLabel = useMemo(() => {
    const seenYears = new Set<string>();
    const years: string[] = [];

    for (const image of activeBundleImages) {
      const yearLabel = image.year || 'Unknown';

      if (seenYears.has(yearLabel)) {
        continue;
      }

      seenYears.add(yearLabel);
      years.push(yearLabel);
    }

    return years.join(' · ');
  }, [activeBundleImages]);
  const activeBundleSubtitle = useMemo(
    () => activeBundleImages.find((image) => Boolean(image.subtitle))?.subtitle ?? null,
    [activeBundleImages]
  );
  // Switched on per bundle in the staff app ("Add subtext for each image").
  const activeBundleShowsCaptions = activeBundleImages.some((image) => image.showCaptions);

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream" style={{ backgroundColor: '#F4F1EC' }}>
      {/* Top header — always visible, not scrollable */}
      <View className="pt-2">
        <View className="flex-row items-center justify-between px-4 pb-3">
          {activeBundle ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={() => setSelectedBundle(null)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons
                name={Platform.OS === 'ios' ? 'chevron-back' : 'arrow-back'}
                size={Platform.OS === 'ios' ? 30 : 26}
                color="#1A1817"
              />
            </TouchableOpacity>
          ) : (
            // Shrinks to fit beside the logo on a small or zoomed-in phone
            <View className="mr-3 flex-1">
              <Text className="font-pregular text-sm text-muted">Collection</Text>
              <Text
                className="mt-1 font-display text-[28px] text-ink"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                Collection
              </Text>
            </View>
          )}
          <SalonLogo
            style={{ width: 120, height: 52 }}
            resizeMode="contain"
          />
        </View>
        <View style={{ height: 1, backgroundColor: '#E4DDD3' }} />
        {!activeBundle ? (
          <Text className="px-4 pb-2 pt-3 font-pregular text-sm text-muted">
            Choose a collection bundle to view all images in that set.
          </Text>
        ) : null}
      </View>

      <ScrollView
        className="bg-cream"
        style={{ backgroundColor: '#F4F1EC' }}
        contentContainerStyle={{ paddingBottom: 32, paddingTop: 16 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refetch} tintColor="#1A1817" />}
      >

        <View style={styles.container}>
          {loading ? <ActivityIndicator size="small" color="#1A1817" /> : null}

          {orderedBundles.length > 0 ? (
            activeBundle ? (
              <View style={styles.yearSection}>
                <Text style={styles.yearTitle}>{activeBundle}</Text>
                {/* One line under the name. The year is left out when the
                    bundle is already named after it ("2021"). */}
                <Text style={styles.yearSubtitle}>
                  {[
                    activeBundleYearLabel !== activeBundle ? activeBundleYearLabel : null,
                    activeBundleSubtitle,
                    `${activeBundleImages.length} ${activeBundleImages.length === 1 ? 'image' : 'images'}`,
                  ].filter(Boolean).join(' · ')}
                </Text>

                <View style={styles.collage}>
                  {activeBundleImages.map((item, index) => {
                    const caption = activeBundleShowsCaptions ? getImageCaption(item) : '';

                    return (
                      <Pressable key={item.id} style={styles.card} onPress={() => setViewerStartIndex(index)}>
                        <Image
                          source={{ uri: item.imageUrl }}
                          style={styles.image}
                          resizeMode="cover"
                        />
                        {caption ? <Text style={styles.caption}>{caption}</Text> : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : (
              orderedBundles.map((bundleTitle) => {
                const bundleImages = galleryByBundle[bundleTitle] ?? [];
                const seenYears = new Set<string>();
                const bundleYears: string[] = [];

                for (const image of bundleImages) {
                  const yearLabel = image.year || 'Unknown';

                  if (seenYears.has(yearLabel)) {
                    continue;
                  }

                  seenYears.add(yearLabel);
                  bundleYears.push(yearLabel);
                }

                const bundleSubtitle = bundleImages.find((image) => Boolean(image.subtitle))?.subtitle ?? null;
                // The year isn't repeated under a bundle named after it ("2021").
                const yearText = bundleYears.join(' · ');
                const bundleSubText = [yearText !== bundleTitle ? yearText : null, bundleSubtitle].filter(Boolean).join(' · ');
                // The image staff picked in their app, or else the first one.
                const coverImage = bundleImages.find((image) => image.cover) ?? bundleImages[0];

                return (
                  <Pressable key={bundleTitle} style={styles.yearBundleCard} onPress={() => setSelectedBundle(bundleTitle)}>
                  <CoverPhoto key={coverImage?.imageUrl} uri={coverImage?.imageUrl} cover={coverImage?.cover ?? null} />
                  <View style={styles.yearBundleOverlay} />
                  <View style={styles.yearBundleContent}>
                    <Text style={styles.yearBundleTitle}>{bundleTitle}</Text>
                    {bundleSubText ? <Text style={styles.yearBundleMeta} numberOfLines={1}>{bundleSubText}</Text> : null}
                    <Text style={styles.yearBundleMeta}>
                      {bundleImages.length} {bundleImages.length === 1 ? 'image' : 'images'}
                      <Text style={styles.yearBundleHint}>  ·  Tap to open</Text>
                    </Text>
                  </View>
                </Pressable>
                );
              })
            )
          ) : galleryResult.sourceTable ? (
            <Text style={styles.emptyState}>No gallery items have been published yet.</Text>
          ) : error && !loading ? (
            <LoadProblem title="The collection couldn't be loaded" onRetry={retry} />
          ) : null}
        </View>
      </ScrollView>

      <PhotoViewer
        getCaption={activeBundleShowsCaptions ? getImageCaption : undefined}
        images={activeBundleImages}
        onClose={() => setViewerStartIndex(null)}
        startIndex={viewerStartIndex}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 16,
  },
  emptyState: {
    color: '#6B635A',
    fontSize: 15,
    lineHeight: 22,
    paddingHorizontal: 16,
    textAlign: 'center',
  },
  collage: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  backButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderColor: '#E4DDD3',
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  backButtonText: {
    color: '#6B635A',
    fontFamily: 'DMSans-SemiBold',
    fontSize: 12,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E4DDD3',
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 14,
    overflow: 'hidden',
    width: '48%',
  },
  image: {
    height: 170,
    width: '100%',
  },
  caption: {
    color: '#1A1817',
    fontFamily: 'DMSans-Medium',
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  yearSection: {
    marginBottom: 20,
  },
  yearSubtitle: {
    color: '#1A1817',
    fontFamily: 'DMSans-Regular',
    fontSize: 13,
    marginBottom: 16,
  },
  yearTitle: {
    color: '#1A1817',
    fontFamily: 'PlayfairDisplay-SemiBold',
    fontSize: 24,
    marginBottom: 2,
  },
  yearBundleCard: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E4DDD3',
    borderRadius: 20,
    borderWidth: 1,
    height: 180,
    marginBottom: 16,
    overflow: 'hidden',
    position: 'relative',
  },
  yearBundleContent: {
    bottom: 18,
    left: 18,
    position: 'absolute',
    right: 18,
  },
  yearBundleHint: {
    color: '#E8E2DA',
    fontFamily: 'DMSans-Regular',
    fontSize: 12,
    marginTop: 8,
  },
  yearBundleMeta: {
    color: '#FFFFFF',
    fontFamily: 'DMSans-SemiBold',
    fontSize: 13,
    marginTop: 4,
  },
  yearBundleOverlay: {
    backgroundColor: 'rgba(26, 24, 23, 0.55)',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  yearBundleTitle: {
    color: '#ffffff',
    fontFamily: 'PlayfairDisplay-SemiBold',
    fontSize: 30,
  },
});

export default Collection;
