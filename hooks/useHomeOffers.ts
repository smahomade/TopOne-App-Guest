import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

type HomeOffer = { id: string; location_id?: string | null };

// What this phone has shown of a salon's offers: "before" this look at Home,
// so not new any more, and "shown" with the ones on screen since as well.
type Memory = { before: string[]; salonId: string; shown: string[] };

// Home starts with this many. The rest are behind "Show more".
export const OFFERS_AT_FIRST = 2;

const getKey = (salonId: string) => `topone.shownOffers.${salonId}`;

function remember(salonId: string, ids: string[]) {
  AsyncStorage.setItem(getKey(salonId), JSON.stringify(ids)).catch(() => {});
}

// What was on screen isn't new any more once the list is closed, or after
// leaving Home or the app.
const endLook = (memory: Memory | null) => memory && { ...memory, before: memory.shown };

/**
 * Which of a salon's offers Home shows, and which of those are new: added since
 * this phone last showed them, however long ago that was. One behind "Show
 * more" stays new until the list is opened.
 */
export function useHomeOffers<T extends HomeOffer>(offers: T[]) {
  const isFocused = useIsFocused();
  const [openSalonId, setOpenSalonId] = useState<string | null>(null);
  const [memory, setMemory] = useState<Memory | null>(null);

  // The list's own salon: another can already be picked while its offers load
  const salonId = offers.length > 0 ? (offers[0].location_id ?? 'all') : null;
  const isOpen = salonId !== null && openSalonId === salonId;
  const shownOffers = isOpen ? offers : offers.slice(0, OFFERS_AT_FIRST);
  const current = memory?.salonId === salonId ? memory : null;
  const isNew = (offer: HomeOffer) => current !== null && !current.before.includes(offer.id);

  useEffect(() => {
    if (salonId === null || current) {
      return undefined;
    }

    let isActive = true;

    const recall = async () => {
      try {
        const saved = await AsyncStorage.getItem(getKey(salonId));
        // The first time there's nothing to compare with, so nothing is new.
        const ids: string[] = saved ? JSON.parse(saved) : offers.map(({ id }) => id);

        if (isActive) {
          setMemory({ before: ids, salonId, shown: ids });

          if (!saved) {
            remember(salonId, ids);
          }
        }
      } catch {
        // Then nothing is marked as new.
      }
    };

    void recall();

    return () => {
      isActive = false;
    };
  }, [current, offers, salonId]);

  useEffect(() => {
    if (!isFocused || !current) {
      return;
    }

    const added = shownOffers.filter(({ id }) => !current.shown.includes(id));

    if (added.length > 0) {
      const shown = [...current.shown, ...added.map(({ id }) => id)];

      setMemory({ ...current, shown });
      remember(current.salonId, shown);
    }
  }, [current, isFocused, shownOffers]);

  useEffect(() => {
    if (!isFocused) {
      setMemory(endLook);
      return undefined;
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        setMemory(endLook);
      }
    });

    return () => subscription.remove();
  }, [isFocused]);

  const toggleList = () => {
    if (isOpen) {
      setMemory(endLook);
    }

    setOpenSalonId(isOpen ? null : salonId);
  };

  return {
    hiddenCount: Math.max(0, offers.length - OFFERS_AT_FIRST),
    isNew,
    isOpen,
    newHiddenCount: offers.slice(OFFERS_AT_FIRST).filter(isNew).length,
    openList: () => setOpenSalonId(salonId),
    shownOffers,
    toggleList,
  };
}
