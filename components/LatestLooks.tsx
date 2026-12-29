import React, { useState } from 'react';
import { FlatList, Image, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';

import type { GalleryImage } from '@/lib/adminContent';
import PhotoViewer from './PhotoViewer';

const GAP = 10;

/** At the bottom of Home: a row of photos, opening full screen. */
const LatestLooks = ({ photos, title }: { photos: GalleryImage[]; title: string }) => {
  const { width: windowWidth } = useWindowDimensions();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  // Two and a bit on a phone, so it's clear there are more to the side
  const width = Math.min(150, (windowWidth - 16 - 2 * GAP) / 2.6);

  if (photos.length === 0) {
    return null;
  }

  return (
    <View className="mt-6">
      <View className="flex-row items-center justify-between">
        <Text className="ml-4 shrink py-2 font-display text-[22px] text-ink">{title}</Text>
        <TouchableOpacity
          accessibilityLabel="See all photos"
          accessibilityRole="button"
          className="min-h-[48px] justify-center px-4"
          onPress={() => router.push('/collection')}
        >
          <Text className="font-psemibold text-sm text-ink">See all</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        // Different photos start again from the first: Android can be left past
        // the end of a shorter row, where there's nothing to see.
        key={photos.map(({ id }) => id).join()}
        data={photos}
        horizontal
        // The photos are large files, so only load the ones about to be seen
        initialNumToRender={4}
        keyExtractor={(photo) => photo.id}
        contentContainerStyle={{ columnGap: GAP, paddingHorizontal: 16 }}
        showsHorizontalScrollIndicator={false}
        windowSize={3}
        renderItem={({ item, index }) => (
          <TouchableOpacity
            accessibilityLabel={`Photo ${index + 1} of ${photos.length}`}
            accessibilityRole="imagebutton"
            activeOpacity={0.82}
            onPress={() => setOpenIndex(index)}
          >
            <Image
              source={{ uri: item.imageUrl }}
              style={{ backgroundColor: '#E4DDD3', borderRadius: 14, height: width * 1.41, width }}
              resizeMode="cover"
            />
          </TouchableOpacity>
        )}
      />

      <PhotoViewer images={photos} onClose={() => setOpenIndex(null)} startIndex={openIndex} />
    </View>
  );
};

export default LatestLooks;
