import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';

import { icons } from '../constants';

type CategoryStripProps = {
  categories: string[];
  onSelect: (category: string) => void;
  selected: string;
};

const EDGE = 16;

// The service types in one row that scrolls sideways: wrapped onto four rows,
// the nine types filled half of a small phone's screen. An arrow sits at each
// end while there's more that way, so nobody has to guess that it scrolls.
const CategoryStrip = ({ categories, onSelect, selected }: CategoryStripProps) => {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const buttonsRef = useRef<Record<string, { width: number; x: number }>>({});
  const offsetRef = useRef(0);
  const viewWidthRef = useRef(0);
  const contentWidthRef = useRef(0);
  const [hasMoreLeft, setHasMoreLeft] = useState(false);
  const [hasMoreRight, setHasMoreRight] = useState(false);

  const updateArrows = useCallback(() => {
    if (viewWidthRef.current === 0) {
      return;
    }

    setHasMoreLeft(offsetRef.current > EDGE);
    setHasMoreRight(offsetRef.current + viewWidthRef.current < contentWidthRef.current - EDGE);
  }, []);

  // Keeps the picked type in the middle, with its neighbours showing.
  const centreSelected = useCallback((animated: boolean) => {
    const button = buttonsRef.current[selected];

    if (!button || viewWidthRef.current === 0) {
      return;
    }

    scrollRef.current?.scrollTo({ animated, x: Math.max(0, button.x - (viewWidthRef.current - button.width) / 2) });
  }, [selected]);

  useEffect(() => {
    centreSelected(true);
  }, [centreSelected]);

  const slide = (direction: 1 | -1) => {
    scrollRef.current?.scrollTo({
      animated: true,
      x: Math.max(0, offsetRef.current + direction * viewWidthRef.current * 0.6),
    });
  };

  const renderArrow = (side: 'left' | 'right') => (
    <View
      className="absolute bottom-0 top-0 justify-center bg-cream"
      style={side === 'left' ? { left: 0, paddingLeft: 8, paddingRight: 6 } : { paddingLeft: 6, paddingRight: 8, right: 0 }}
    >
      <TouchableOpacity
        accessibilityLabel={side === 'left' ? 'Earlier service types' : 'More service types'}
        accessibilityRole="button"
        activeOpacity={0.82}
        className="h-9 w-9 items-center justify-center rounded-full border border-ink bg-card"
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        onPress={() => slide(side === 'left' ? -1 : 1)}
      >
        <Image
          source={icons.rightArrow}
          style={{ height: 12, transform: [{ rotate: side === 'left' ? '180deg' : '0deg' }], width: 12 }}
          tintColor="#1A1817"
          resizeMode="contain"
        />
      </TouchableOpacity>
    </View>
  );

  return (
    // Runs to the screen edges, past the page's own side padding.
    <View style={{ marginBottom: 20, marginHorizontal: -EDGE }}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ columnGap: 8, paddingHorizontal: EDGE }}
        scrollEventThrottle={32}
        onContentSizeChange={(width) => {
          contentWidthRef.current = width;
          updateArrows();
        }}
        onLayout={(event) => {
          viewWidthRef.current = event.nativeEvent.layout.width;
          updateArrows();
          centreSelected(false);
        }}
        onScroll={(event) => {
          offsetRef.current = event.nativeEvent.contentOffset.x;
          updateArrows();
        }}
      >
        {categories.map((category) => {
          const isSelected = selected === category;

          return (
            <TouchableOpacity
              key={category}
              activeOpacity={0.82}
              className={`rounded-full border px-4 py-2.5 ${isSelected ? 'border-ink bg-ink' : 'border-line bg-card'}`}
              onLayout={(event) => {
                const { width, x } = event.nativeEvent.layout;
                buttonsRef.current[category] = { width, x };

                if (isSelected) {
                  centreSelected(false);
                }
              }}
              onPress={() => onSelect(category)}
            >
              <Text className={`font-psemibold text-sm ${isSelected ? 'text-cream' : 'text-ink'}`}>{category}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {hasMoreLeft ? renderArrow('left') : null}
      {hasMoreRight ? renderArrow('right') : null}
    </View>
  );
};

export default CategoryStrip;
