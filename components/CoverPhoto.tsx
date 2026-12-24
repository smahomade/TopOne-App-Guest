import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { placeCover, type Cover, type Size } from '../lib/cover';

type CoverPhotoProps = {
  uri: string | undefined;
  // Null when staff haven't set one: the photo then fills the banner from its middle.
  cover: Cover | null;
};

// Carries the photo's own edges on at both sides, so a photo that's narrower than
// its banner leaves no empty space: two mirrored copies, hinged on its left and
// right edge and stretched. Goes behind the photo, in a view of the photo's size.
export const PhotoSides = ({ uri }: { uri: string | undefined }) => (
  <>
    {[styles.left, styles.right].map((side, i) => (
      <Image
        key={i}
        source={{ uri }}
        resizeMode="cover"
        // Android shrinks it first, as an iPhone does, so both blur it as much.
        resizeMethod="resize"
        blurRadius={8}
        style={[StyleSheet.absoluteFill, side]}
      />
    ))}
  </>
);

// Fills its banner with a collection's photo, zoomed and moved the way staff set
// it. Give it the uri as its key, so another photo is measured again.
const CoverPhoto = ({ uri, cover }: CoverPhotoProps) => {
  const [banner, setBanner] = useState<Size | null>(null);
  const [photo, setPhoto] = useState<Size | null>(null);

  if (!cover) {
    return <Image source={{ uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />;
  }

  return (
    <View style={StyleSheet.absoluteFill} onLayout={({ nativeEvent }) => setBanner(nativeEvent.layout)}>
      <View
        style={
          banner && photo
            ? { position: 'absolute', ...placeCover(photo, banner, cover) }
            : [StyleSheet.absoluteFill, { opacity: 0 }]
        }
      >
        {photo && cover.zoom < 1 ? <PhotoSides uri={uri} /> : null}
        <Image
          source={{ uri }}
          resizeMode="cover"
          // Only the first time: an iPhone loads it again at each new size, and
          // rounding makes that size differ slightly.
          onLoad={({ nativeEvent }) => setPhoto((known) => known ?? nativeEvent.source)}
          style={StyleSheet.absoluteFill}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // They reach 1% under the photo, so no thin line shows between them.
  left: { transform: [{ translateX: '1%' }, { scaleX: -20 }], transformOrigin: 'left' },
  right: { transform: [{ translateX: '-1%' }, { scaleX: -20 }], transformOrigin: 'right' },
});

export default CoverPhoto;
