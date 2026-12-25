import React, { useState } from 'react';
import {
  FlatList,
  Image,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { GalleryImage } from '@/lib/adminContent';

type PhotoViewerProps = {
  // The text under each photo, if it has any
  getCaption?: (image: GalleryImage) => string;
  images: GalleryImage[];
  onClose: () => void;
  // The tapped photo, or null while the viewer is closed
  startIndex: number | null;
};

/** Full screen, on the tapped photo. Swipe left or right for the others. */
const PhotoViewer = ({ getCaption, images, onClose, startIndex }: PhotoViewerProps) => {
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [openedAt, setOpenedAt] = useState(startIndex);
  const [index, setIndex] = useState(startIndex ?? 0);
  // The space between the top and bottom bars, measured on screen
  const [areaHeight, setAreaHeight] = useState(0);

  if (startIndex !== openedAt) {
    setOpenedAt(startIndex);
    setIndex(startIndex ?? 0);
  }

  const image = images[index];
  const caption = image && getCaption ? getCaption(image) : '';

  const handleScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(event.nativeEvent.contentOffset.x / windowWidth));
  };

  return (
    <Modal
      visible={startIndex !== null && images.length > 0}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {/* The counter and ✕ sit in a bar above the photo and the text in a
          bar below it, so nothing covers the picture (the salon's photos
          have the TopOne mark in a corner). */}
      <View style={styles.overlay}>
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <Text style={styles.counterText}>
            {images.length > 1 ? `${Math.min(index + 1, images.length)} / ${images.length}` : ''}
          </Text>
          <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={styles.closeText}>✕</Text>
          </TouchableOpacity>
        </View>

        <View style={{ flex: 1 }} onLayout={(event) => setAreaHeight(event.nativeEvent.layout.height)}>
          {startIndex !== null && areaHeight > 0 ? (
            <FlatList
              data={images}
              keyExtractor={(item) => item.id}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              initialScrollIndex={Math.min(startIndex, images.length - 1)}
              getItemLayout={(_, itemIndex) => ({ length: windowWidth, offset: windowWidth * itemIndex, index: itemIndex })}
              onMomentumScrollEnd={handleScrollEnd}
              renderItem={({ item }) => (
                <Image
                  source={{ uri: item.imageUrl }}
                  style={{ width: windowWidth, height: areaHeight }}
                  resizeMode="contain"
                />
              )}
            />
          ) : null}
        </View>

        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 16 }]}>
          {caption ? <Text style={styles.captionText}>{caption}</Text> : null}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    backgroundColor: '#000000',
    flex: 1,
  },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 8,
    paddingHorizontal: 18,
  },
  bottomBar: {
    minHeight: 24,
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  counterText: {
    color: '#D6CEC4',
    fontFamily: 'DMSans-SemiBold',
    fontSize: 14,
  },
  captionText: {
    color: '#ffffff',
    fontFamily: 'DMSans-Medium',
    fontSize: 14,
    textAlign: 'center',
  },
  close: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderColor: 'rgba(255,255,255,0.3)',
    borderRadius: 999,
    borderWidth: 1,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  closeText: {
    color: '#ffffff',
    fontFamily: 'DMSans-SemiBold',
    fontSize: 20,
  },
});

export default PhotoViewer;
