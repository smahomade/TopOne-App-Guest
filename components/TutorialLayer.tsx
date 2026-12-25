import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import {
  endTutorial,
  getTutorialNode,
  noteWrongTap,
  tutorialBlocksBack,
  useTutorial,
  type TutorialNode,
  type TutorialStep,
  type TutorialTarget,
} from '@/lib/tutorial';

const GOLD = '#F2B441';
const DIM = 'rgba(20, 17, 15, 0.74)';
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
const STEP_COUNT = 13;
const BUBBLE_WIDTH = 304;
const EDGE = 14;

// Each page and each pop-up has its own layer. One layer over the whole app
// would sit underneath the pop-ups, and iOS won't open a pop-up over another.
type LayerName = 'tabs' | 'salonPage' | 'salonDetails' | 'offer' | 'options' | 'calendar';

type StepLook = {
  // Puts the bubble above this, over a pop-up's photo
  bubbleOver?: TutorialTarget;
  button?: string;
  layer: LayerName;
  // How far along the row of bars it is
  number: number;
  pad?: number;
  radius: number;
  scroller?: TutorialTarget;
  // What's lit, when that's more than the button to tap
  spot?: TutorialTarget;
  swipes?: boolean;
  tap: TutorialTarget;
  text: string;
  title: string;
};

const STEPS: Record<TutorialStep, StepLook> = {
  salon: { layer: 'tabs', number: 1, radius: 24, tap: 'salon', text: 'Tap it to see where we are.', title: 'This is your salon' },
  salonCard: {
    layer: 'salonPage',
    number: 2,
    radius: 20,
    tap: 'salonCard',
    text: "You'll see the address, phone number and opening times.",
    title: 'Tap your salon',
  },
  salonInfo: {
    bubbleOver: 'salonScroll',
    layer: 'salonDetails',
    number: 3,
    pad: 0,
    radius: 4,
    swipes: true,
    tap: 'salonScroll',
    text: 'Slide up to see the opening times.',
    title: 'All about the salon',
  },
  salonHours: {
    bubbleOver: 'salonScroll',
    layer: 'salonDetails',
    number: 4,
    pad: 4,
    radius: 28,
    spot: 'salonSheet',
    tap: 'salonClose',
    text: "Tap Close when you've had a look.",
    title: "And when we're open",
  },
  backHome: { layer: 'salonPage', number: 5, pad: 8, radius: 22, tap: 'backHome', text: 'Tap the arrow at the top.', title: 'Back to Home' },
  offer: {
    layer: 'tabs',
    number: 6,
    radius: 20,
    scroller: 'homeScroll',
    tap: 'offer',
    text: 'Tap it to see what you get.',
    title: 'Our top offer',
  },
  bookOffer: {
    bubbleOver: 'offerScroll',
    layer: 'offer',
    number: 7,
    pad: 4,
    radius: 28,
    scroller: 'offerScroll',
    spot: 'offerSheet',
    tap: 'bookOffer',
    text: 'Like it? Tap Book as a new client.',
    title: 'What you get',
  },
  servicesTab: { layer: 'tabs', number: 7, radius: 16, tap: 'servicesTab', text: 'Tap Services at the bottom.', title: 'Now for a booking' },
  service: {
    layer: 'tabs',
    number: 8,
    radius: 20,
    scroller: 'servicesScroll',
    spot: 'serviceCard',
    tap: 'serviceAdd',
    text: "Tap Add on what you'd like.",
    title: 'Choose a service',
  },
  option: {
    layer: 'options',
    number: 9,
    radius: 16,
    scroller: 'optionScroll',
    spot: 'optionRow',
    tap: 'optionChoose',
    text: 'Tap Choose.',
    title: 'Choose who does it',
  },
  dates: { layer: 'tabs', number: 10, radius: 16, tap: 'chooseDates', text: 'Tap Choose dates.', title: 'Now pick a day' },
  day: {
    layer: 'calendar',
    number: 11,
    pad: 5,
    radius: 24,
    scroller: 'dateScroll',
    tap: 'day',
    text: 'You can pick up to three days that suit you.',
    title: 'Pick a day',
  },
  time: {
    layer: 'calendar',
    number: 12,
    pad: 4,
    radius: 18,
    scroller: 'dateScroll',
    swipes: true,
    tap: 'time',
    text: "Slide up or down to the time you'd like.",
    title: 'Pick a time',
  },
  finish: {
    button: 'Finish',
    layer: 'calendar',
    number: 13,
    radius: 18,
    tap: 'continueBooking',
    text: '',
    title: 'This sends your booking',
  },
};

const FINISH_TEXT_GUEST = "It's switched off for practice. To send a real booking, you need to sign up first.";
const FINISH_TEXT = "It's switched off for practice. When it's real, the salon replies in Messages to confirm your time.";

type Rect = { height: number; width: number; x: number; y: number };

// Where everything is, counted from the layer's own top left corner
type Aim = {
  bubbleOverY: number | null;
  height: number;
  spot: Rect;
  step: TutorialStep;
  tap: Rect;
  width: number;
};

const MEASURE_TIMEOUT_MS = 400;

function measure(node: unknown): Promise<Rect | null> {
  const measurable = node as TutorialNode | null;

  return new Promise((resolve) => {
    if (!measurable?.measureInWindow) {
      resolve(null);
      return;
    }

    // Something that has just left the screen may never answer
    const timeout = setTimeout(() => resolve(null), MEASURE_TIMEOUT_MS);

    measurable.measureInWindow((x, y, width, height) => {
      clearTimeout(timeout);
      resolve(width > 0 && height > 0 ? { height, width, x, y } : null);
    });
  });
}

/** Scrolls so the lit part is in view. True if it had to. */
async function scrollIntoView(scroller: TutorialNode, target: Rect): Promise<boolean> {
  const list = (scroller.getScrollResponder?.() ?? scroller) as TutorialNode;
  const [frame, content] = await Promise.all([
    measure(scroller.getNativeScrollRef?.() ?? scroller),
    measure(list.getInnerViewRef?.() ?? null),
  ]);

  if (!frame || !content || !list.scrollTo) {
    return false;
  }

  const isInView = target.y >= frame.y + 8 && target.y + target.height <= frame.y + frame.height - 8;

  if (isInView) {
    return false;
  }

  const middle = target.y - content.y - Math.max(16, (frame.height - target.height) / 2);
  const lowest = Math.max(0, content.height - frame.height);

  list.scrollTo({ animated: false, y: Math.min(Math.max(0, middle), lowest) });
  return true;
}

async function findAim(step: TutorialStep, layer: unknown): Promise<{ aim: Aim; spotInWindow: Rect } | null> {
  const look = STEPS[step];
  const [frame, tap, spot, bubbleOver] = await Promise.all([
    measure(layer),
    measure(getTutorialNode(look.tap)),
    measure(getTutorialNode(look.spot ?? look.tap)),
    look.bubbleOver ? measure(getTutorialNode(look.bubbleOver)) : null,
  ]);

  if (!frame || !tap || !spot || (look.bubbleOver && !bubbleOver)) {
    return null;
  }

  const pad = look.pad ?? 6;

  return {
    aim: {
      bubbleOverY: bubbleOver ? bubbleOver.y - frame.y : null,
      height: frame.height,
      spot: { height: spot.height + pad * 2, width: spot.width + pad * 2, x: spot.x - frame.x - pad, y: spot.y - frame.y - pad },
      step,
      tap: { ...tap, x: tap.x - frame.x, y: tap.y - frame.y },
      width: frame.width,
    },
    // On the calendar the button itself has to be in view, not all of the pop-up
    spotInWindow: look.bubbleOver ? tap : spot,
  };
}

// The whole layer, with a rounded hole cut out of it
function getDimPath(width: number, height: number, hole: Rect | null, radius: number, scale: number) {
  'worklet';

  const page = `M0 0H${width}V${height}H0Z`;

  if (!hole) {
    return page;
  }

  const w = hole.width * scale;
  const h = hole.height * scale;
  const x = hole.x - (w - hole.width) / 2;
  const y = hole.y - (h - hole.height) / 2;
  const r = Math.min(radius * scale, w / 2, h / 2);
  const corner = `A${r} ${r} 0 0 1`;

  return (
    `${page}M${x + r} ${y}H${x + w - r}${corner} ${x + w} ${y + r}V${y + h - r}${corner} ${x + w - r} ${y + h}` +
    `H${x + r}${corner} ${x} ${y + h - r}V${y + r}${corner} ${x + r} ${y}Z`
  );
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

type DimProps = { aim: Aim | null; height: number; width: number };

const Dim = ({ aim, height, width }: DimProps) => {
  const look = aim ? STEPS[aim.step] : null;
  const spot = aim?.spot ?? null;
  const radius = look?.radius ?? 0;
  const stepShown = aim?.step ?? null;
  const progress = useSharedValue(0);

  // The light closes in on a button. A lit pop-up is simply there.
  const closesIn = look !== null && !look.bubbleOver;

  useEffect(() => {
    if (stepShown) {
      progress.set(withTiming(1, { duration: 420, easing: EASE_OUT }));
    } else {
      progress.set(0);
    }
  }, [progress, stepShown]);

  const animatedProps = useAnimatedProps(
    () => ({ d: getDimPath(width, height, spot, radius, closesIn ? 1 + (1 - progress.get()) * 0.35 : 1) }),
    [closesIn, height, radius, spot, width]
  );

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg height={height} width={width}>
        <AnimatedPath animatedProps={animatedProps} fill={DIM} fillRule="evenodd" />
      </Svg>
    </View>
  );
};

const Hand = ({ swipes, tap }: { swipes: boolean; tap: Rect }) => {
  const moved = useSharedValue(0);
  const distance = Math.min(140, tap.height);

  useEffect(() => {
    moved.set(
      swipes
        ? withRepeat(withTiming(1, { duration: 1900, easing: EASE_IN_OUT }), -1)
        : withRepeat(
            withSequence(
              withTiming(1, { duration: 620, easing: EASE_IN_OUT }),
              withDelay(180, withTiming(0, { duration: 800, easing: EASE_IN_OUT }))
            ),
            -1
          )
    );
  }, [moved, swipes]);

  const handStyle = useAnimatedStyle(() => {
    const amount = moved.get();

    if (swipes) {
      return {
        opacity: amount < 0.15 ? amount / 0.15 : amount > 0.85 ? (1 - amount) / 0.15 : 1,
        transform: [{ translateX: 0 }, { translateY: distance * (0.43 - amount) }, { scale: 1 }],
      };
    }

    return {
      opacity: 1,
      transform: [{ translateX: 12 * (1 - amount) }, { translateY: 14 * (1 - amount) }, { scale: 1 - 0.1 * amount }],
    };
  }, [distance, swipes]);

  // The fingertip is 18 across and 6 down in the drawing. On small buttons it
  // points from below, so the words stay readable.
  const left = swipes ? tap.x + tap.width * 0.43 : tap.x + tap.width * (tap.width > 160 ? 0.7 : 0.55) - 18;
  const down = swipes ? 0.62 : tap.height > 100 ? 0.3 : tap.height < 40 ? 1 : 0.6;

  return (
    <Animated.View pointerEvents="none" style={[styles.hand, { left, top: tap.y + tap.height * down - 6 }, handStyle]}>
      <Svg height={52} viewBox="0 0 52 52" width={52}>
        <Path
          d="M18 6c-2.500 0-4.200 1.900-4.200 4.300v17.200l-2.700-2.700c-1.700-1.700-4.300-1.800-5.900-.3-1.500 1.500-1.500 3.800-.1 5.500l9.600 12.300c2.300 3 5.400 4.700 9.800 4.700h4.700c7.200 0 12-5 12-12V24.500c0-2.200-1.600-3.800-3.700-3.800-1 0-1.900.4-2.500 1-.5-1.800-1.900-2.900-3.700-2.900-1.100 0-2 .4-2.700 1.100-.6-1.500-1.900-2.400-3.500-2.400-1 0-1.900.3-2.600.9v-8.100C22.300 7.900 20.500 6 18 6z"
          fill="#FFFFFF"
          stroke="#1A1817"
          strokeLinejoin="round"
          strokeWidth={2.4}
        />
      </Svg>
    </Animated.View>
  );
};

// A gold outline that keeps sending out a ripple
const Ring = ({ radius, rect }: { radius: number; rect: Rect }) => {
  const ripple = useSharedValue(0);

  useEffect(() => {
    ripple.set(withRepeat(withTiming(1, { duration: 1600, easing: EASE_OUT }), -1));
  }, [ripple]);

  const rippleStyle = useAnimatedStyle(
    () => ({
      opacity: 0.9 * (1 - ripple.get()),
      transform: [
        { scaleX: 1 + (ripple.get() * 22) / rect.width },
        { scaleY: 1 + (ripple.get() * 22) / rect.height },
      ],
    }),
    [rect.height, rect.width]
  );
  const place = { borderRadius: radius, height: rect.height, left: rect.x, top: rect.y, width: rect.width };

  return (
    <>
      <View pointerEvents="none" style={[styles.ring, place]} />
      <Animated.View pointerEvents="none" style={[styles.ring, place, rippleStyle]} />
    </>
  );
};

type BubbleProps = {
  button?: string;
  children?: React.ReactNode;
  hasSkip: boolean;
  number: number;
  onHeight?: (height: number) => void;
  // 1 slides down into place, -1 slides up
  slideFrom: 1 | -1;
  style: { left: number; top: number; width: number };
  text: string;
  title: string;
  wrongTaps: number;
};

const Bubble = ({ button, children, hasSkip, number, onHeight, slideFrom, style, text, title, wrongTaps }: BubbleProps) => {
  const shown = useSharedValue(0);
  const shake = useSharedValue(0);
  const firstWrongTapsRef = useRef(wrongTaps);

  useEffect(() => {
    shown.set(withTiming(1, { duration: 220, easing: EASE_OUT }));
  }, [shown]);

  useEffect(() => {
    if (wrongTaps === firstWrongTapsRef.current) {
      return;
    }

    shake.set(
      withSequence(
        withTiming(-7, { duration: 70 }),
        withTiming(6, { duration: 80 }),
        withTiming(-3, { duration: 80 }),
        withTiming(0, { duration: 90 })
      )
    );
  }, [shake, wrongTaps]);

  const bubbleStyle = useAnimatedStyle(
    () => ({
      opacity: shown.get(),
      transform: [{ translateX: shake.get() }, { translateY: (1 - shown.get()) * 8 * slideFrom }],
    }),
    [slideFrom]
  );

  return (
    <Animated.View
      onLayout={(event) => onHeight?.(event.nativeEvent.layout.height)}
      style={[styles.bubble, style, bubbleStyle]}
    >
      {children}
      <View style={styles.bubbleTop}>
        <View style={styles.bars}>
          {Array.from({ length: STEP_COUNT }, (_, index) => (
            <View key={index} style={[styles.bar, index < number ? styles.barDone : null]} />
          ))}
        </View>
        {hasSkip ? (
          <Pressable
            accessibilityLabel="Skip the tutorial"
            accessibilityRole="button"
            hitSlop={{ bottom: 12, left: 16, right: 16, top: 12 }}
            onPress={() => endTutorial(false)}
          >
            <Text maxFontSizeMultiplier={1.3} style={styles.skip}>
              Skip
            </Text>
          </Pressable>
        ) : null}
      </View>
      <Text maxFontSizeMultiplier={1.3} style={styles.title}>
        {title}
      </Text>
      <Text maxFontSizeMultiplier={1.3} style={styles.text}>
        {text}
      </Text>
      {button ? (
        <Pressable accessibilityRole="button" onPress={() => endTutorial(true)} style={styles.button}>
          <Text maxFontSizeMultiplier={1.3} style={styles.buttonText}>
            {button}
          </Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
};

// Everything pointing at one button. Its own component, so each step starts
// its animations afresh.
const Pointer = ({ aim, text, title, wrongTaps }: { aim: Aim; text: string; title: string; wrongTaps: number }) => {
  const insets = useSafeAreaInsets();
  const [bubbleHeight, setBubbleHeight] = useState(0);
  const { button, bubbleOver, number, radius, swipes = false } = STEPS[aim.step];
  const { height, spot, tap, width } = aim;

  const bubbleWidth = Math.min(BUBBLE_WIDTH, width - EDGE * 2);
  const middle = tap.x + tap.width / 2;
  const left = Math.max(EDGE, Math.min(width - bubbleWidth - EDGE, middle - bubbleWidth / 2));
  const highest = insets.top + 8;
  const above = spot.y - bubbleHeight - 16;
  // Under a small button, the hand needs room between it and the bubble
  const below = spot.y + spot.height + (tap.height < 100 && !button ? 52 : 16);
  const isOverPhoto = aim.bubbleOverY !== null;
  const isAbove = isOverPhoto || above >= highest || below + bubbleHeight > height - insets.bottom - 8;
  const top = Math.max(highest, aim.bubbleOverY !== null ? aim.bubbleOverY - bubbleHeight - EDGE : isAbove ? above : below);
  const hasNib = !isOverPhoto && (!isAbove || above >= highest);

  // On a lit pop-up the ring goes round the button to tap, not all of it
  const ringRect = bubbleOver ? { height: tap.height + 10, width: tap.width + 10, x: tap.x - 5, y: tap.y - 5 } : spot;

  return (
    <>
      {swipes && bubbleOver ? null : <Ring radius={bubbleOver ? 21 : radius} rect={ringRect} />}
      {button ? null : <Hand swipes={swipes} tap={tap} />}
      <Bubble
        button={button}
        hasSkip={!button}
        number={number}
        onHeight={setBubbleHeight}
        slideFrom={isAbove ? -1 : 1}
        // Off screen for the moment it takes to find out how tall it is
        style={{ left, top: bubbleHeight > 0 ? top : -1000, width: bubbleWidth }}
        text={text}
        title={title}
        wrongTaps={wrongTaps}
      >
        {hasNib ? (
          <View
            style={[
              styles.nib,
              { left: Math.max(20, Math.min(bubbleWidth - 36, middle - left - 8)) },
              isAbove ? { bottom: -7 } : { top: -7 },
            ]}
          />
        ) : null}
      </Bubble>
    </>
  );
};

const Blocker = ({ style }: { style: object }) => (
  <Pressable accessible={false} importantForAccessibility="no" onPressIn={noteWrongTap} style={[styles.blocker, style]} />
);

// Covers everything except the button to tap
const Blockers = ({ aim }: { aim: Aim | null }) => {
  if (!aim || STEPS[aim.step].button) {
    return <Blocker style={StyleSheet.absoluteFill} />;
  }

  const { tap } = aim;
  const bottom = tap.y + tap.height;

  return (
    <>
      <Blocker style={{ height: Math.max(0, tap.y), left: 0, right: 0, top: 0 }} />
      <Blocker style={{ bottom: 0, left: 0, right: 0, top: bottom }} />
      <Blocker style={{ height: tap.height, left: 0, top: tap.y, width: Math.max(0, tap.x) }} />
      <Blocker style={{ height: tap.height, left: tap.x + tap.width, right: 0, top: tap.y }} />
    </>
  );
};

const RunningLayer = ({ name }: { name: LayerName }) => {
  const { isGuest, phase, step, texts, wrongTaps } = useTutorial();
  const layerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [size, setSize] = useState({ height: 0, width: 0 });
  const [aim, setAim] = useState<Aim | null>(null);
  const [isSlow, setIsSlow] = useState(false);
  const isMyStep = phase === 'running' && STEPS[step].layer === name;

  // Android's back button. (In a pop-up it goes to the pop-up's onRequestClose.)
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => tutorialBlocksBack() || phase === 'leaving');

    return () => subscription.remove();
  }, [phase]);

  // Pages load, pop-ups open and lists settle in their own time, so it looks
  // for the button until it's in the same place twice running. Then it keeps an
  // eye on it, in case the page moves or the phone is turned.
  useEffect(() => {
    if (!isMyStep) {
      return;
    }

    let isActive = true;
    let timer: ReturnType<typeof setTimeout>;
    let lastSeen = '';
    let shown = '';
    let scrollsLeft = 3;

    const look = async () => {
      const found = await findAim(step, layerRef.current);

      if (!isActive) {
        return;
      }

      const seen = found ? JSON.stringify(found.aim) : '';

      if (!found) {
        shown = '';
        setAim(null);
      } else if (seen === lastSeen && seen !== shown) {
        const scroller = STEPS[step].scroller ? getTutorialNode(STEPS[step].scroller) : null;
        const hasScrolled = scroller && scrollsLeft > 0 ? await scrollIntoView(scroller, found.spotInWindow) : false;

        if (!isActive) {
          return;
        }

        if (hasScrolled) {
          scrollsLeft -= 1;
        } else {
          shown = seen;
          setAim(found.aim);
        }
      }

      lastSeen = seen;
      timer = setTimeout(look, shown ? 400 : 80);
    };

    timer = setTimeout(look, 160);
    const slowTimer = setTimeout(() => setIsSlow(true), 2000);

    return () => {
      isActive = false;
      clearTimeout(timer);
      clearTimeout(slowTimer);
      setAim(null);
      setIsSlow(false);
    };
  }, [isMyStep, step]);

  const shownAim = isMyStep && aim?.step === step ? aim : null;
  const words = { ...STEPS[step], ...texts[step] };
  const text = step === 'finish' ? (isGuest ? FINISH_TEXT_GUEST : FINISH_TEXT) : words.text;

  return (
    <View
      collapsable={false}
      onLayout={(event) => setSize(event.nativeEvent.layout)}
      pointerEvents="box-none"
      ref={layerRef}
      style={styles.layer}
    >
      <Dim aim={shownAim} height={size.height} width={size.width} />
      <Blockers aim={shownAim} />
      {shownAim ? (
        <Pointer aim={shownAim} key={step} text={text} title={words.title} wrongTaps={wrongTaps} />
      ) : isMyStep && isSlow && size.height > 0 ? (
        // A slow connection: still say what's happening, and leave a way out
        <Bubble
          hasSkip
          number={STEPS[step].number}
          slideFrom={1}
          style={{
            left: (size.width - Math.min(BUBBLE_WIDTH, size.width - EDGE * 2)) / 2,
            top: size.height * 0.4,
            width: Math.min(BUBBLE_WIDTH, size.width - EDGE * 2),
          }}
          text="This is taking longer than usual to load."
          title="Just a moment"
          wrongTaps={wrongTaps}
        />
      ) : null}
    </View>
  );
};

/** Goes last inside a page or pop-up, so it covers the rest of it. */
const TutorialLayer = ({ name }: { name: LayerName }) => {
  const { phase } = useTutorial();

  return phase === 'running' || phase === 'leaving' ? <RunningLayer name={name} /> : null;
};

const styles = StyleSheet.create({
  bar: {
    backgroundColor: '#E4DDD3',
    borderRadius: 9,
    height: 4,
    width: 11,
  },
  barDone: {
    backgroundColor: GOLD,
  },
  bars: {
    alignItems: 'center',
    columnGap: 3,
    flexDirection: 'row',
  },
  blocker: {
    position: 'absolute',
  },
  bubble: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingBottom: 16,
    paddingHorizontal: 16,
    paddingTop: 14,
    position: 'absolute',
  },
  bubbleTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
    minHeight: 20,
  },
  button: {
    alignItems: 'center',
    backgroundColor: '#1A1817',
    borderRadius: 12,
    justifyContent: 'center',
    marginTop: 12,
    minHeight: 48,
  },
  buttonText: {
    color: '#F4F1EC',
    fontFamily: 'DMSans-SemiBold',
    fontSize: 15,
  },
  hand: {
    height: 52,
    position: 'absolute',
    width: 52,
  },
  layer: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  nib: {
    backgroundColor: '#FFFFFF',
    borderRadius: 3,
    height: 16,
    position: 'absolute',
    transform: [{ rotate: '45deg' }],
    width: 16,
  },
  ring: {
    borderColor: GOLD,
    borderWidth: 3,
    position: 'absolute',
  },
  skip: {
    color: '#6B635A',
    fontFamily: 'DMSans-SemiBold',
    fontSize: 13,
  },
  text: {
    color: '#4D463F',
    fontFamily: 'DMSans-Regular',
    fontSize: 15,
    lineHeight: 22,
    marginTop: 2,
  },
  title: {
    color: '#1A1817',
    fontFamily: 'PlayfairDisplay-SemiBold',
    fontSize: 20,
    lineHeight: 26,
  },
});

export default TutorialLayer;
