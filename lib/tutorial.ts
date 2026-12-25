import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';

import { isHoliday } from '@/lib/openingHours';

// The hands-on tutorial offered the first time someone reaches Home. It runs
// on the real pages: each step lights up one real button, and everything else
// is blocked until that button is tapped (components/TutorialLayer.tsx draws
// it). The booking made along the way is practice only. "Continue booking" is
// switched off while it runs, and app/(tabs)/services.tsx clears it afterwards.

export type TutorialStep =
  | 'salon'
  | 'salonCard'
  | 'salonInfo'
  | 'salonHours'
  | 'backHome'
  | 'offer'
  | 'bookOffer'
  | 'servicesTab'
  | 'service'
  | 'option'
  | 'dates'
  | 'day'
  | 'time'
  | 'finish';

const NEXT_STEP: Record<TutorialStep, TutorialStep> = {
  salon: 'salonCard',
  salonCard: 'salonInfo',
  salonInfo: 'salonHours',
  salonHours: 'backHome',
  backHome: 'offer',
  offer: 'bookOffer',
  bookOffer: 'service',
  // Instead of the two offer steps, when there's no offer to show
  servicesTab: 'service',
  service: 'option',
  option: 'dates',
  dates: 'day',
  day: 'time',
  time: 'finish',
  finish: 'finish',
};

const SALON_PAGE_STEPS: TutorialStep[] = ['salonCard', 'salonInfo', 'salonHours', 'backHome'];

type TutorialText = { text: string; title?: string };

type TutorialState = {
  isGuest: boolean;
  // "leaving" is the moment between the last tap and being back on Home;
  // "done" shows the card at the end.
  phase: 'off' | 'running' | 'leaving' | 'done';
  step: TutorialStep;
  // Wording that depends on the salon's own data, such as the offer's name
  texts: Partial<Record<TutorialStep, TutorialText>>;
  // Goes up on each tap in the wrong place, so the bubble can shake
  wrongTaps: number;
};

const START: TutorialState = { isGuest: true, phase: 'off', step: 'salon', texts: {}, wrongTaps: 0 };

let state = START;
const listeners = new Set<() => void>();

function update(changes: Partial<TutorialState>) {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

const getState = () => state;
const getStep = () => (state.phase === 'running' ? state.step : null);
const getIsRunning = () => state.phase === 'running';

export function useTutorial(): TutorialState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/** The step on screen, or null when the tutorial isn't running. */
export function useTutorialStep(): TutorialStep | null {
  return useSyncExternalStore(subscribe, getStep, getStep);
}

export function useIsTutorialRunning(): boolean {
  return useSyncExternalStore(subscribe, getIsRunning, getIsRunning);
}

export function startTutorial(isGuest: boolean) {
  update({ ...START, isGuest, phase: 'running' });
}

/**
 * Called by the real buttons when they're tapped. Does nothing unless the
 * tutorial is on that step, so the pages can call it every time.
 */
export function completeTutorialStep(step: TutorialStep, nextStep: TutorialStep = NEXT_STEP[step]) {
  if (getStep() === step) {
    update({ step: nextStep });
  }
}

export function setTutorialText(step: TutorialStep, text: TutorialText) {
  if (getIsRunning()) {
    update({ texts: { ...state.texts, [step]: text } });
  }
}

export function noteWrongTap() {
  update({ wrongTaps: state.wrongTaps + 1 });
}

/** For Android's back button on a page or pop-up: true if the tutorial is using it. */
export function tutorialBlocksBack(): boolean {
  if (!getIsRunning()) {
    return false;
  }

  noteWrongTap();
  return true;
}

/**
 * Ends it and goes back to Home, with the closing card if they got to the end.
 * With `openNext` it goes there instead, also when the tutorial wasn't running.
 */
export function endTutorial(isFinished: boolean, openNext?: () => void) {
  if (!getIsRunning()) {
    openNext?.();
    return;
  }

  const isOnSalonPage = SALON_PAGE_STEPS.includes(state.step);

  update({ phase: 'leaving' });

  // The pages close their pop-ups first: iOS can drop a page change made while
  // one is still closing.
  setTimeout(() => {
    if (openNext) {
      openNext();
    } else if (!isOnSalonPage) {
      router.navigate('/home');
    } else if (router.canGoBack()) {
      router.back();
    }

    setTimeout(() => update({ phase: isFinished ? 'done' : 'off' }), 350);
  }, 350);
}

export function closeTutorial() {
  update({ phase: 'off' });
}

/**
 * The day the tutorial asks for: at least three days ahead, as some offers need
 * a patch test 48 hours before. `closedWeekdays` counts from Monday as 0.
 */
export function getPracticeDay(closedWeekdays: Set<number>): Date {
  const now = new Date();

  for (let daysAhead = 3; daysAhead < 21; daysAhead += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead);

    if (!isHoliday(day.getMonth() + 1, day.getDate()) && !closedWeekdays.has((day.getDay() + 6) % 7)) {
      return day;
    }
  }

  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3);
}

// The real buttons and cards the tutorial points at. Each page hands them over
// with ref={tutorialRef('salon')}, and TutorialLayer measures them.
export type TutorialTarget =
  | 'salon'
  | 'salonCard'
  | 'salonSheet'
  | 'salonScroll'
  | 'salonClose'
  | 'backHome'
  | 'homeScroll'
  | 'offer'
  | 'offerSheet'
  | 'offerScroll'
  | 'bookOffer'
  | 'servicesTab'
  | 'servicesScroll'
  | 'serviceCard'
  | 'serviceAdd'
  | 'optionScroll'
  | 'optionRow'
  | 'optionChoose'
  | 'chooseDates'
  | 'dateScroll'
  | 'day'
  | 'time'
  | 'continueBooking';

type Measurable = {
  measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void;
};

// What a ScrollView or a FlatList offers, so one can be scrolled to a target
export type TutorialNode = Partial<Measurable> & {
  getInnerViewRef?: () => unknown;
  getNativeScrollRef?: () => unknown;
  getScrollResponder?: () => unknown;
  scrollTo?: (options: { animated: boolean; y: number }) => void;
};

const nodes = new Map<TutorialTarget, TutorialNode>();
const refCallbacks = new Map<TutorialTarget, (node: unknown) => (() => void) | undefined>();

/** The same function every time for a name, so React doesn't re-attach it on each render. */
export function tutorialRef(name: TutorialTarget) {
  const existing = refCallbacks.get(name);

  if (existing) {
    return existing;
  }

  const callback = (node: unknown) => {
    if (!node) {
      return undefined;
    }

    nodes.set(name, node as TutorialNode);

    // Only if nothing newer took the name: a page can be open twice
    return () => {
      if (nodes.get(name) === node) {
        nodes.delete(name);
      }
    };
  };

  refCallbacks.set(name, callback);
  return callback;
}

export function getTutorialNode(name: TutorialTarget): TutorialNode | null {
  return nodes.get(name) ?? null;
}
