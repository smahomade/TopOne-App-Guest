import { ActivityIndicator, Image, Modal, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useRealtimeQuery } from '@/hooks/useRealtimeQuery';
import {
  fetchLocations,
  fetchServices,
  LOCATION_CONTENT_TABLES,
  SERVICES_CONTENT_TABLES,
  type GroupedService,
  type ServiceRole,
} from '@/lib/adminContent';
import { fetchOffers, findOffer, formatMoney, getOfferPrice, type Offer } from '@/lib/offers';
import { formatTime, getBookingTimes, getSalonDate } from '@/lib/openingHours';
import {
  completeTutorialStep,
  endTutorial,
  getPracticeDay,
  setTutorialText,
  tutorialBlocksBack,
  tutorialRef,
  useTutorialStep,
} from '@/lib/tutorial';
import { SafeAreaView } from 'react-native-safe-area-context';
import CategoryStrip from '../../components/CategoryStrip';
import DayTimes from '../../components/DayTimes';
import LoadProblem from '../../components/LoadProblem';
import NewClientSwitch from '../../components/NewClientSwitch';
import SalonLogo from '../../components/SalonLogo';
import TutorialLayer from '../../components/TutorialLayer';

const SAVED_LOCATION_KEY = 'topone.currentLocationId';

function generateUuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const randomValue = Math.floor(Math.random() * 16);
    const nextValue = character === 'x' ? randomValue : (randomValue & 0x3) | 0x8;

    return nextValue.toString(16);
  });
}

const MAX_BOOKING_DATES = 3;

function getMonthStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function formatDateValue(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function formatDateLabel(value: string) {
  const parsedDate = new Date(`${value}T00:00:00`);

  if (Number.isNaN(parsedDate.getTime())) {
    return value;
  }

  return parsedDate.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    weekday: 'short',
  });
}

function buildCalendarDays(month: Date) {
  const firstDayOfMonth = new Date(month.getFullYear(), month.getMonth(), 1);
  const lastDayOfMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const leadingEmptyDays = (firstDayOfMonth.getDay() + 6) % 7;
  const days = [] as Array<{ dateValue: string; dayNumber: number; isCurrentMonth: boolean } | null>;

  for (let index = 0; index < leadingEmptyDays; index += 1) {
    days.push(null);
  }

  for (let day = 1; day <= lastDayOfMonth.getDate(); day += 1) {
    const currentDate = new Date(month.getFullYear(), month.getMonth(), day);

    days.push({
      dateValue: formatDateValue(currentDate),
      dayNumber: day,
      isCurrentMonth: true,
    });
  }

  while (days.length % 7 !== 0) {
    days.push(null);
  }

  return days;
}

function formatServiceDuration(duration: number | null) {
  if (duration === null || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }

  const roundedDuration = Math.round(duration);
  const hours = Math.floor(roundedDuration / 60);
  const minutes = roundedDuration % 60;

  if (hours > 0 && minutes > 0) {
    return `${hours} hr ${minutes} min`;
  }

  if (hours > 0) {
    return hours === 1 ? '1 hr' : `${hours} hrs`;
  }

  return `${minutes} min`;
}

// A price of 0 means the salon didn't enter one: the website's "Price on consultation".
function formatPrice(price: number) {
  return price > 0 ? formatMoney(price) : 'Price on consultation';
}

function formatPriceRange(allPrices: number[]) {
  const prices = allPrices.filter((price) => price > 0);

  if (prices.length === 0) {
    return 'Price on consultation';
  }

  const lowestPrice = Math.min(...prices);

  return lowestPrice === Math.max(...prices) ? formatMoney(lowestPrice) : `From ${formatMoney(lowestPrice)}`;
}

// Package names like "Full body 1: full legs & full arms, bikini…" show as a
// short bold name with what's included on a lighter line underneath, so they
// don't become four lines of bold on a small phone.
function splitServiceName(name: string) {
  const colonIndex = name.indexOf(': ');

  if (colonIndex <= 0) {
    return { title: name, detail: null };
  }

  const detail = name.slice(colonIndex + 2);

  return { title: name.slice(0, colonIndex), detail: detail.charAt(0).toUpperCase() + detail.slice(1) };
}

// One line per service, whichever stylist was picked. Booking it for more
// people (say a parent and child) raises its quantity instead.
function getServiceKey(serviceCategory: string, service: string) {
  return `${serviceCategory}::${service}`;
}

// "General" is what lib/adminContent fills in when a service has no sub-category.
function getCategoryLabel(serviceCategory: string) {
  return serviceCategory && serviceCategory !== 'General' ? serviceCategory : null;
}

// A service's options are usually stylist levels, but laser is priced by
// number of sessions and waxing by type of wax.
function isSessionOption(role: string) {
  return /session/i.test(role);
}

function getChoiceTitle(roles: ServiceRole[]) {
  if (roles.length > 0 && roles.every((roleItem) => isSessionOption(roleItem.role))) {
    return 'How many sessions?';
  }

  if (roles.length > 0 && roles.every((roleItem) => /stylist|director|colour|specialist|apprentice/i.test(roleItem.role))) {
    return 'Choose your stylist';
  }

  return 'Choose an option';
}

// What a service costs with the offers on it. The label shows even before "I'm
// new to TopOne" is on, so people know the offer is there.
function getServicePricing(offers: Offer[], mainCategory: string, group: GroupedService, isNewClient: boolean) {
  const roles = group.roles.map((roleItem) => {
    const item = { mainCategory, role: roleItem.role, service: group.service, serviceCategory: group.serviceCategory };
    const offer = findOffer(offers, item, isNewClient);

    return {
      ...roleItem,
      offer,
      offerIfNew: findOffer(offers, item, true),
      offerPrice: getOfferPrice(roleItem.price, offer),
    };
  });
  const priced = roles.filter((roleItem) => roleItem.price > 0);
  const covered = priced.filter((roleItem) => roleItem.offerIfNew);
  const isApplied = covered.length > 0 && covered.every((roleItem) => roleItem.offer);
  let label: string | null = null;

  if (covered.length > 0) {
    const percents = covered.map((roleItem) => roleItem.offerIfNew?.discountPercent ?? 0);
    const highest = Math.max(...percents);
    const amount = highest === Math.min(...percents) ? `${highest}% off` : `Up to ${highest}% off`;
    // "50% off with Creative Director (Cayom)" when it isn't every option
    const options = covered.map((roleItem) => roleItem.role).join(' or ');
    const scope = covered.length === roles.length ? '' : isSessionOption(options) ? ` ${options}` : ` with ${options}`;

    label = `${isApplied ? '' : 'New clients: '}${amount}${scope}`;
  }

  return {
    label,
    priceRange: formatPriceRange(roles.map((roleItem) => roleItem.offerPrice)),
    roles,
    // The usual price, crossed out, once every option is on offer
    usualPriceRange: isApplied && covered.length === priced.length ? formatPriceRange(roles.map((roleItem) => roleItem.price)) : null,
  };
}

// How many people one request can book the same service for.
const MAX_QUANTITY = 10;

type BookingSelection = {
  id: string;
  mainCategory: string;
  // The usual price. Offers come off when it's shown, so they follow the switch.
  price: number;
  quantity: number;
  role: string;
  service: string;
  serviceCategory: string;
};

const Services = () => {
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedService, setSelectedService] = useState<GroupedService | null>(null);
  const [showRolesModal, setShowRolesModal] = useState<boolean>(false);
  const [showDateModal, setShowDateModal] = useState<boolean>(false);
  const [selectedBookingDates, setSelectedBookingDates] = useState<string[]>([]);
  // Minutes since midnight, or null for any time that day. Not state: a time
  // wheel changes it many times a second, and only the day itself shows it.
  const preferredTimesRef = useRef<Record<string, number | null>>({});
  const [lastPickedDate, setLastPickedDate] = useState<string | null>(null);
  const [visibleMonth, setVisibleMonth] = useState<Date>(getMonthStart(new Date()));
  const [savedLocationId, setSavedLocationId] = useState<string | null>(null);
  const [hasResolvedSavedLocation, setHasResolvedSavedLocation] = useState<boolean>(false);
  const [bookingSelections, setBookingSelections] = useState<BookingSelection[]>([]);
  const [showEditModal, setShowEditModal] = useState<boolean>(false);
  const [isNewClient, setIsNewClient] = useState<boolean>(false);
  const { offerId, offerTap } = useLocalSearchParams<{ offerId?: string; offerTap?: string }>();
  const handledOfferTapRef = useRef<string | null>(null);
  const tutorialStep = useTutorialStep();
  const isTutorialRunning = tutorialStep !== null;
  const {
    data: locationResult,
    error: locationsError,
    loading: areLocationsLoading,
    retry: retryLocations,
  } = useRealtimeQuery({
    fetcher: fetchLocations,
    initialData: {
      data: [],
      sourceTable: null,
    },
    tables: LOCATION_CONTENT_TABLES,
  });

  const locations = locationResult.data;
  const activeLocation = useMemo(() => {
    if (savedLocationId) {
      const matchedLocation = locations.find((location) => location.id === savedLocationId);

      if (matchedLocation) {
        return matchedLocation;
      }
    }

    return locations.find((location) => location.isDefault) ?? locations[0] ?? null;
  }, [locations, savedLocationId]);
  const activeLocationId = activeLocation?.id ?? null;

  useEffect(() => {
    if (!hasResolvedSavedLocation) {
      return;
    }

    if (locationResult.sourceTable === null) {
      return;
    }

    if (activeLocationId && activeLocationId !== savedLocationId) {
      setSavedLocationId(activeLocationId);
      void AsyncStorage.setItem(SAVED_LOCATION_KEY, activeLocationId);
      return;
    }

    if (!activeLocationId && savedLocationId) {
      setSavedLocationId(null);
      void AsyncStorage.removeItem(SAVED_LOCATION_KEY);
    }
  }, [activeLocationId, hasResolvedSavedLocation, locationResult.sourceTable, savedLocationId]);

  const fetchBranchServices = useCallback(() => fetchServices(activeLocationId), [activeLocationId]);
  const {
    data: servicesResult,
    error: servicesError,
    loading,
    refreshing,
    refetch,
    retry: retryServices,
  } = useRealtimeQuery({
    fetcher: fetchBranchServices,
    initialData: {
      data: {},
      sourceTable: null,
    },
    enabled: locations.length > 0 && hasResolvedSavedLocation,
    reloadKey: activeLocationId ?? 'no-location',
    tables: SERVICES_CONTENT_TABLES,
  });

  const fetchBranchOffers = useCallback(() => fetchOffers(activeLocationId), [activeLocationId]);
  const { data: offers, loading: areOffersLoading, retry: retryOffers } = useRealtimeQuery<Offer[]>({
    fetcher: fetchBranchOffers,
    initialData: [],
    enabled: locations.length > 0 && hasResolvedSavedLocation,
    reloadKey: activeLocationId ?? 'no-location',
    tables: ['banners'],
  });

  const servicesData = servicesResult.data;
  const categoryNames = useMemo(() => Object.keys(servicesData), [servicesData]);
  const selectedServices = selectedCategory ? servicesData[selectedCategory] ?? [] : [];
  const calendarDays = useMemo(() => buildCalendarDays(visibleMonth), [visibleMonth]);
  // The salon's today, which can be another day for a customer abroad
  const now = new Date();
  const todayValue = getSalonDate(now);
  const haveLocationsLoaded = locationResult.sourceTable !== null;
  const haveServicesLoaded = haveLocationsLoaded && (locations.length === 0 || servicesResult.sourceTable !== null);
  const hasLoadFailed = haveLocationsLoaded
    ? !haveServicesLoaded && servicesError !== null && !loading
    : locationsError !== null && !areLocationsLoading;
  const isServicesLoading = !hasLoadFailed && (!hasResolvedSavedLocation || !haveServicesLoaded || loading);
  const closedWeekdays = useMemo(
    () => new Set((activeLocation?.openingTimes ?? []).filter((entry) => entry.isClosed).map((entry) => entry.dayOfWeek)),
    [activeLocation]
  );
  const getTimes = (dateValue: string) => getBookingTimes(activeLocation?.openingTimes ?? [], dateValue, now);
  const isTodayOver = getTimes(todayValue).length === 0;
  // The day showing its times: the last one tapped, unless it was taken off
  const openDate = lastPickedDate !== null && selectedBookingDates.includes(lastPickedDate)
    ? lastPickedDate
    : selectedBookingDates[selectedBookingDates.length - 1] ?? null;

  const dateScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  // The tutorial scrolls it too
  const attachDateScroll = useCallback((scroll: React.ComponentRef<typeof ScrollView> | null) => {
    dateScrollRef.current = scroll;

    return tutorialRef('dateScroll')(scroll);
  }, []);

  // A day opens its times under the calendar, which can be off the bottom
  useEffect(() => {
    if (openDate !== null) {
      dateScrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [openDate]);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      const loadSavedLocation = async () => {
        try {
          const nextLocationId = await AsyncStorage.getItem(SAVED_LOCATION_KEY);

          if (isActive) {
            setSavedLocationId(nextLocationId);
          }
        } catch {
          if (isActive) {
            setSavedLocationId(null);
          }
        } finally {
          if (isActive) {
            setHasResolvedSavedLocation(true);
          }
        }
      };

      void loadSavedLocation();

      return () => {
        isActive = false;
      };
    }, [])
  );

  useEffect(() => {
    if (!selectedCategory && categoryNames.length > 0) {
      setSelectedCategory(categoryNames[0]);
      return;
    }

    if (selectedCategory && !categoryNames.includes(selectedCategory)) {
      setSelectedCategory(categoryNames[0] ?? '');
    }
  }, [categoryNames, selectedCategory]);

  // Sent here by an offer on the Home page: open the services it covers. Each
  // tap is handled once, so it doesn't undo a type picked afterwards.
  useEffect(() => {
    if (!offerTap || handledOfferTapRef.current === offerTap || categoryNames.length === 0) {
      return;
    }

    const tappedOffer = offers.find((offer) => offer.id === offerId);

    if (!tappedOffer) {
      return;
    }

    handledOfferTapRef.current = offerTap;

    const category = categoryNames.find((name) => tappedOffer.targets.some((target) => target.mainCategory === name));

    if (category) {
      setSelectedCategory(category);
    }

    // The button they tapped says "Book as a new client".
    if (tappedOffer.newClientsOnly) {
      setIsNewClient(true);
    }
  }, [categoryNames, offerId, offerTap, offers]);

  // The tutorial's booking is only practice: it starts empty, and whatever was
  // here before comes back when it ends.
  const offerTapRef = useRef(offerTap);
  offerTapRef.current = offerTap;

  useEffect(() => {
    if (!isTutorialRunning) {
      return;
    }

    setBookingSelections([]);
    setIsNewClient(false);

    return () => {
      // Skipped before the offer opened its services: don't open them now.
      handledOfferTapRef.current = offerTapRef.current ?? null;
      setBookingSelections(bookingSelections);
      setIsNewClient(isNewClient);
      setSelectedCategory(selectedCategory);
      setSelectedService(null);
      setShowRolesModal(false);
      setShowDateModal(false);
      setSelectedBookingDates([]);
    };
    // Only when it starts and ends, so it keeps what was here at the start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTutorialRunning]);

  useFocusEffect(
    useCallback(() => {
      completeTutorialStep('servicesTab');
    }, [])
  );

  // The service the tutorial points at: the first one on the offer that was
  // tapped, or the first on the list if there wasn't one.
  const tutorialOffer = isTutorialRunning ? offers.find((offer) => offer.id === offerId) ?? null : null;
  const isTutorialReady = isTutorialRunning && !isServicesLoading && !areOffersLoading && selectedServices.length > 0;
  const isOnTutorialOffer = (group: GroupedService, role: ServiceRole) =>
    tutorialOffer !== null &&
    role.price > 0 &&
    findOffer(
      [tutorialOffer],
      { mainCategory: selectedCategory, role: role.role, service: group.service, serviceCategory: group.serviceCategory },
      true
    ) !== null;
  const tutorialOfferIndex = isTutorialReady
    ? selectedServices.findIndex((group) => group.roles.some((role) => isOnTutorialOffer(group, role)))
    : -1;
  // Until the offer's own type of service opens, there's nothing to point at.
  const isOfferElsewhere =
    tutorialOffer !== null &&
    categoryNames.some((name) => name !== selectedCategory && tutorialOffer.targets.some((target) => target.mainCategory === name)) &&
    !tutorialOffer.targets.some((target) => !target.mainCategory || target.mainCategory === selectedCategory);
  const tutorialServiceIndex = !isTutorialReady || isOfferElsewhere ? -1 : Math.max(0, tutorialOfferIndex);
  const tutorialServiceText =
    tutorialOffer && tutorialOfferIndex >= 0
      ? `${getServicePricing([tutorialOffer], selectedCategory, selectedServices[tutorialOfferIndex], true).label}. Tap Add.`
      : null;

  useEffect(() => {
    if (tutorialStep === 'service' && tutorialServiceText) {
      setTutorialText('service', { text: tutorialServiceText, title: "Here's your offer" });
    }
  }, [tutorialServiceText, tutorialStep]);

  // Nothing to practise with if the salon has no services on.
  useEffect(() => {
    if (tutorialStep !== 'service' || isServicesLoading || categoryNames.length > 0) {
      return;
    }

    const timer = setTimeout(() => endTutorial(true), 3000);

    return () => clearTimeout(timer);
  }, [categoryNames.length, isServicesLoading, tutorialStep]);

  const practiceDay = useMemo(() => (isTutorialRunning ? getPracticeDay(closedWeekdays) : null), [closedWeekdays, isTutorialRunning]);
  const practiceDayValue = practiceDay ? formatDateValue(practiceDay) : null;

  const selectionByService = useMemo(
    () => new Map(bookingSelections.map((selection) => [getServiceKey(selection.serviceCategory, selection.service), selection])),
    [bookingSelections]
  );
  const pricedSelections = bookingSelections.map((selection) => {
    const offer = findOffer(offers, selection, isNewClient);

    return { ...selection, offer, offerPrice: getOfferPrice(selection.price, offer) };
  });
  const bookingTotal = pricedSelections.reduce((total, selection) => total + selection.offerPrice * selection.quantity, 0);
  const bookingSaving = pricedSelections.reduce(
    (saving, selection) => saving + (selection.price - selection.offerPrice) * selection.quantity,
    0
  );
  const categoryHasNewClientOffer = offers.some(
    (offer) =>
      offer.newClientsOnly && offer.targets.some((target) => !target.mainCategory || target.mainCategory === selectedCategory)
  );
  const bookingHasNewClientOffer = bookingSelections.some((selection) => findOffer(offers, selection, true)?.newClientsOnly);
  const selectedServicePricing = selectedService
    ? getServicePricing(offers, selectedCategory, selectedService, isNewClient)
    : null;
  const tutorialOptionIndex =
    isTutorialRunning && selectedService
      ? Math.max(0, selectedService.roles.findIndex((role) => isOnTutorialOffer(selectedService, role)))
      : -1;
  const bookingCount = bookingSelections.reduce((count, selection) => count + selection.quantity, 0);

  // The pop-up has nothing to edit once the last service is taken off.
  useEffect(() => {
    if (bookingSelections.length === 0) {
      setShowEditModal(false);
    }
  }, [bookingSelections.length]);

  // Picking a stylist replaces any earlier pick for the same service, keeping
  // how many people it's for.
  const addSelection = (group: GroupedService, roleItem: ServiceRole) => {
    const serviceKey = getServiceKey(group.serviceCategory, group.service);

    setBookingSelections((currentSelections) => {
      const earlierPick = currentSelections.find(
        (selection) => getServiceKey(selection.serviceCategory, selection.service) === serviceKey
      );

      return [
        ...currentSelections.filter((selection) => selection !== earlierPick),
        {
          id: `${serviceKey}::${roleItem.role}::${Date.now()}`,
          mainCategory: selectedCategory,
          price: roleItem.price,
          quantity: earlierPick?.quantity ?? 1,
          role: roleItem.role,
          service: group.service,
          serviceCategory: group.serviceCategory,
        },
      ];
    });
  };

  // Below one, the service comes off the booking.
  const changeQuantity = (selectionId: string, change: number) => {
    setBookingSelections((currentSelections) =>
      currentSelections
        .map((selection) =>
          selection.id === selectionId
            ? { ...selection, quantity: Math.min(selection.quantity + change, MAX_QUANTITY) }
            : selection
        )
        .filter((selection) => selection.quantity > 0)
    );
  };

  const removeService = (group: GroupedService) => {
    const serviceKey = getServiceKey(group.serviceCategory, group.service);

    setBookingSelections((currentSelections) =>
      currentSelections.filter((selection) => getServiceKey(selection.serviceCategory, selection.service) !== serviceKey)
    );
  };

  const handleBook = (group: GroupedService) => {
    const isAdded = selectionByService.has(getServiceKey(group.serviceCategory, group.service));

    // With only one stylist option there is nothing to choose: add or remove it directly.
    if (group.roles.length === 1) {
      if (isAdded) {
        removeService(group);
      } else {
        addSelection(group, group.roles[0]);
        completeTutorialStep('service', 'dates');
      }
      return;
    }

    if (isTutorialRunning) {
      const offerRole = group.roles.find((role) => isOnTutorialOffer(group, role));
      const isForSessions = group.roles.every((role) => isSessionOption(role.role));

      setTutorialText('option', {
        text:
          offerRole && tutorialOffer && !isForSessions
            ? `${tutorialOffer.discountPercent === 50 ? 'Half price' : `${tutorialOffer.discountPercent}% off`} is with the ${offerRole.role}. Tap Choose.`
            : 'Tap Choose on this one.',
        title: isForSessions ? 'Choose how many' : 'Choose who does it',
      });
      completeTutorialStep('service');
    }

    setSelectedService(group);
    setShowRolesModal(true);
  };

  const handleAddSelection = (roleItem: ServiceRole) => {
    if (!selectedService) {
      return;
    }

    addSelection(selectedService, roleItem);
    setShowRolesModal(false);
    setSelectedService(null);
    completeTutorialStep('option');
  };

  const handleRemoveFromModal = () => {
    if (selectedService) {
      removeService(selectedService);
    }

    setShowRolesModal(false);
    setSelectedService(null);
  };

  const handleBookSelections = () => {
    if (bookingSelections.length === 0) {
      return;
    }

    setSelectedBookingDates([]);
    setVisibleMonth(getMonthStart(practiceDay ?? new Date()));
    setShowDateModal(true);

    if (practiceDay) {
      const dayName = practiceDay.toLocaleDateString('en-GB', { weekday: 'long' });

      setTutorialText('day', {
        text: `Tap ${dayName} ${practiceDay.getDate()}. You can pick up to three days that suit you.`,
      });
      completeTutorialStep('dates');
    }
  };

  const handleToggleBookingDate = (dateValue: string) => {
    // Picked again, it starts from any time again
    preferredTimesRef.current[dateValue] = null;
    setLastPickedDate(dateValue);
    setSelectedBookingDates((currentDates) => {
      if (currentDates.includes(dateValue)) {
        return currentDates.filter((value) => value !== dateValue);
      }

      if (currentDates.length >= MAX_BOOKING_DATES) {
        return currentDates;
      }

      return [...currentDates, dateValue].sort();
    });
  };

  // Switched off in the tutorial, so a practice booking can never be sent.
  const isContinueOff = selectedBookingDates.length === 0 || isTutorialRunning;

  const handleConfirmBookingDates = () => {
    if (isContinueOff) {
      return;
    }

    const conversationId = generateUuid();

    router.push({
      pathname: '/book',
      params: {
        bookingKey: conversationId,
        // One entry per person, so a service booked for two is listed twice
        // and Messages writes it as "2 × …" in the request.
        bookingServices: JSON.stringify(
          pricedSelections.flatMap((selection) =>
            Array.from({ length: selection.quantity }, () => ({
              offer: selection.offer
                ? `${selection.offer.discountPercent}% off${selection.offer.newClientsOnly ? ' (new client)' : ''}`
                : undefined,
              price: selection.offerPrice,
              role: selection.role,
              service: selection.service,
              serviceCategory: selection.serviceCategory,
            }))
          )
        ),
        bookingDates: JSON.stringify(
          selectedBookingDates.map((date) => {
            const time = preferredTimesRef.current[date] ?? null;

            return `${date} ${time === null ? 'any time' : formatTime(time)}`;
          })
        ),
      },
    });
    setShowDateModal(false);
    setBookingSelections([]);
    setSelectedBookingDates([]);
  };

  // The services load by themselves once the salon has.
  const retryLoading = () => {
    if (!haveLocationsLoaded) {
      void retryLocations();
      return;
    }

    void retryServices();
    void retryOffers();
  };

  const pageHeader = (
    <View className="mb-5 flex-row items-center justify-between">
      {/* Shrinks to fit beside the logo on a small or zoomed-in phone. */}
      <View className="mr-3 flex-1">
        <Text className="font-pregular text-sm text-muted">Service Menu</Text>
        <Text
          className="mt-1 font-display text-[28px] text-ink"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          TopOne Salon
        </Text>
      </View>
      <SalonLogo 
        style={{ width: 120, height: 52 }}
        resizeMode="contain"
      />
    </View>
  );

  if (hasLoadFailed) {
    return (
      <SafeAreaView className="flex-1 bg-cream" style={{ backgroundColor: '#F4F1EC' }} edges={['top', 'left', 'right']}>
        <View className="px-4 pt-4">{pageHeader}</View>
        <LoadProblem title="Services couldn't be loaded" onRetry={retryLoading} />
      </SafeAreaView>
    );
  }

  if (isServicesLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-cream">
        <ActivityIndicator size="small" color="#1A1817" />
        <Text className="mt-3 font-pregular text-sm text-muted">Loading services...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-cream" style={{ backgroundColor: '#F4F1EC' }} edges={['top', 'left', 'right']}>
      <ScrollView
        ref={tutorialRef('servicesScroll')}
        className="bg-cream"
        style={{ backgroundColor: '#F4F1EC' }}
        contentContainerStyle={{ paddingBottom: 32 }}
        scrollEnabled={!isTutorialRunning}
        refreshControl={<RefreshControl enabled={!isTutorialRunning} refreshing={refreshing} onRefresh={refetch} tintColor="#1A1817" />}
      >
        <View className="px-4 pb-4 pt-4">
          {pageHeader}

          {activeLocation ? (
            <Text className="mb-4 font-pregular text-sm text-muted">
              Showing services for{' '}
              <Text className="font-psemibold text-ink">{activeLocation.name}</Text>
            </Text>
          ) : null}

          <CategoryStrip categories={categoryNames} onSelect={setSelectedCategory} selected={selectedCategory} />

          {categoryHasNewClientOffer ? (
            <View className="mb-5">
              <NewClientSwitch isNewClient={isNewClient} onChange={setIsNewClient} />
            </View>
          ) : null}

          <Text className="mb-4 font-display text-[22px] text-ink">Available Services</Text>
        </View>

        <View className="px-4">
          {selectedServices.map((group, index) => {
            const duration = formatServiceDuration(group.duration);
            const pricing = getServicePricing(offers, selectedCategory, group, isNewClient);
            const addedSelection = selectionByService.get(getServiceKey(group.serviceCategory, group.service));
            const addedRole = addedSelection?.role;
            const addedOffer = pricing.roles.find((roleItem) => roleItem.role === addedRole)?.offer;
            // A heading starts each section (Ladies, Gents, Face, Arms…), like
            // the tables on the salon's price list.
            const sectionLabel = getCategoryLabel(group.serviceCategory);
            const startsSection = Boolean(sectionLabel) && selectedServices[index - 1]?.serviceCategory !== group.serviceCategory;
            const name = splitServiceName(group.service);

            return (
              <React.Fragment key={`${group.serviceCategory}-${group.service}-${index}`}>
              {startsSection ? (
                <Text className={`mb-3 font-psemibold text-xs uppercase tracking-widest text-ink ${index > 0 ? 'mt-4' : ''}`}>
                  {sectionLabel}
                </Text>
              ) : null}
              <View
                className="mb-3 rounded-2xl border border-line bg-card px-4 py-4"
                collapsable={false}
                ref={index === tutorialServiceIndex ? tutorialRef('serviceCard') : undefined}
              >
                <View className="flex-row items-center justify-between" style={{ columnGap: 12 }}>
                  <View className="flex-1">
                    <Text className="font-pbold text-base text-ink">{name.title}</Text>
                    {name.detail ? (
                      <Text className="mt-0.5 font-pregular text-xs leading-5 text-muted">{name.detail}</Text>
                    ) : null}
                    <Text className="mt-1 font-pregular text-sm text-muted">
                      {pricing.usualPriceRange ? (
                        <>
                          <Text style={{ textDecorationLine: 'line-through' }}>{pricing.usualPriceRange}</Text>
                          {'  '}
                          <Text className="font-psemibold text-ink">{pricing.priceRange}</Text>
                        </>
                      ) : (
                        pricing.priceRange
                      )}
                      {duration ? ` · ${duration}` : ''}
                    </Text>
                    {addedRole && group.roles.length > 1 ? (
                      <Text className="mt-1 font-pregular text-xs text-ink">
                        {isSessionOption(addedRole) ? addedRole : `With ${addedRole}`}
                        {addedOffer ? <Text className="font-psemibold"> · {addedOffer.discountPercent}% off</Text> : null}
                      </Text>
                    ) : pricing.label ? (
                      <Text className="mt-1 font-psemibold text-xs text-ink">{pricing.label}</Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    ref={index === tutorialServiceIndex ? tutorialRef('serviceAdd') : undefined}
                    testID={index === tutorialServiceIndex ? 'tutorial-add' : undefined}
                    activeOpacity={0.82}
                    className={`rounded-xl px-4 py-3 ${addedRole ? 'border border-ink' : 'bg-ink'}`}
                    onPress={() => handleBook(group)}
                  >
                    <Text className={`font-psemibold text-sm ${addedRole ? 'text-ink' : 'text-cream'}`}>
                      {!addedSelection ? 'Add' : addedSelection.quantity > 1 ? `Added ×${addedSelection.quantity}` : 'Added ✓'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
              </React.Fragment>
            );
          })}
        </View>

        {categoryNames.length === 0 ? (
          <View className="items-center px-4 py-10">
            <Text className="font-pregular text-sm text-muted">
              {activeLocation
                ? `No services are available for ${activeLocation.name} right now.`
                : 'No services have been published from the admin app yet.'}
            </Text>
          </View>
        ) : null}

        <Modal
          visible={showRolesModal}
          transparent={true}
          animationType="slide"
          onRequestClose={() => {
            if (!tutorialBlocksBack()) {
              setShowRolesModal(false);
            }
          }}
        >
          <View className="flex-1 items-center justify-center bg-black/70 px-5">
            {/* Capped and scrollable, so four or more options (laser) and
                larger text sizes still fit on a small phone. */}
            <View className="w-full rounded-2xl border border-line bg-card" style={{ maxHeight: '85%' }}>
            <ScrollView
              ref={tutorialRef('optionScroll')}
              contentContainerStyle={{ padding: 20 }}
              scrollEnabled={!isTutorialRunning}
            >
              <Text className="font-psemibold text-xl text-ink">
                {getChoiceTitle(selectedService?.roles ?? [])}
              </Text>
              {selectedService ? (
                <>
                  <Text className="mt-1 font-psemibold text-base text-ink">
                    {splitServiceName(selectedService.service).title}
                  </Text>
                  {splitServiceName(selectedService.service).detail ? (
                    <Text className="mt-0.5 font-pregular text-xs leading-5 text-muted">
                      {splitServiceName(selectedService.service).detail}
                    </Text>
                  ) : null}
                  {getCategoryLabel(selectedService.serviceCategory) || formatServiceDuration(selectedService.duration) ? (
                    <Text className="mt-1 font-pregular text-sm text-ink">
                      {[getCategoryLabel(selectedService.serviceCategory), formatServiceDuration(selectedService.duration)]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  ) : null}
                </>
              ) : null}
              <View className="mb-4" />

              {selectedService && selectedServicePricing?.roles.map((roleItem, index) => {
                const isChosen =
                  selectionByService.get(getServiceKey(selectedService.serviceCategory, selectedService.service))?.role === roleItem.role;

                return (
                  <View
                    key={index}
                    className="mb-2.5 rounded-xl border border-line bg-cream px-4 py-3"
                    collapsable={false}
                    ref={index === tutorialOptionIndex ? tutorialRef('optionRow') : undefined}
                  >
                    <View className="flex-row items-center justify-between" style={{ columnGap: 12 }}>
                      <View className="flex-1">
                        <Text className="font-psemibold text-base text-ink">{roleItem.role}</Text>
                        <Text className="mt-1 font-pregular text-sm text-muted">
                          {roleItem.offer && roleItem.price > 0 ? (
                            <>
                              <Text style={{ textDecorationLine: 'line-through' }}>{formatMoney(roleItem.price)}</Text>
                              {'  '}
                              <Text className="font-psemibold text-ink">{formatMoney(roleItem.offerPrice)}</Text>
                            </>
                          ) : (
                            formatPrice(roleItem.price)
                          )}
                        </Text>
                        {roleItem.offerIfNew && !roleItem.offer && roleItem.price > 0 ? (
                          <Text className="mt-0.5 font-psemibold text-xs text-ink">
                            {formatMoney(getOfferPrice(roleItem.price, roleItem.offerIfNew))} for new clients
                          </Text>
                        ) : null}
                      </View>

                      <TouchableOpacity
                        ref={index === tutorialOptionIndex ? tutorialRef('optionChoose') : undefined}
                        testID={index === tutorialOptionIndex ? 'tutorial-choose' : undefined}
                        activeOpacity={0.82}
                        className={`rounded-xl px-4 py-3 ${isChosen ? 'border border-ink' : 'bg-ink'}`}
                        onPress={() => handleAddSelection(roleItem)}
                      >
                        <Text className={`font-psemibold text-sm ${isChosen ? 'text-ink' : 'text-cream'}`}>
                          {isChosen ? 'Chosen ✓' : 'Choose'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              {selectedService && selectionByService.has(getServiceKey(selectedService.serviceCategory, selectedService.service)) ? (
                <TouchableOpacity
                  activeOpacity={0.82}
                  className="mt-2 items-center rounded-xl border border-line px-4 py-3"
                  onPress={handleRemoveFromModal}
                >
                  <Text className="font-psemibold text-sm text-muted">Remove from booking</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                activeOpacity={0.82}
                className="mt-2 items-center rounded-xl border border-line px-4 py-3"
                onPress={() => setShowRolesModal(false)}
              >
                <Text className="font-psemibold text-sm text-muted">Close</Text>
              </TouchableOpacity>
            </ScrollView>
            </View>
            <TutorialLayer name="options" />
          </View>
        </Modal>

        <Modal
          visible={showDateModal}
          transparent
          animationType="slide"
          onRequestClose={() => {
            if (!tutorialBlocksBack()) {
              setShowDateModal(false);
            }
          }}
        >
          <View className="flex-1 items-center justify-center bg-black/70 px-5">
            <View className="w-full rounded-2xl border border-line bg-card" style={{ maxHeight: '90%' }}>
              <ScrollView
                ref={attachDateScroll}
                contentContainerStyle={{ padding: 16 }}
                keyboardShouldPersistTaps="handled"
                scrollEnabled={!isTutorialRunning}
              >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text className="font-psemibold text-base text-ink">Choose preferred dates</Text>
                  <Text className="font-pregular text-xs text-muted">
                    Up to {MAX_BOOKING_DATES} dates{activeLocation ? ` · ${activeLocation.name}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  onPress={() => setShowDateModal(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={{ width: 36, height: 36, borderRadius: 999, backgroundColor: '#F4F1EC', borderWidth: 1, borderColor: '#E4DDD3', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ color: '#1A1817', fontSize: 18, lineHeight: 22, fontWeight: 'bold' }}>×</Text>
                </TouchableOpacity>
              </View>

              <View className="mt-3 flex-row items-center justify-between">
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Previous month"
                  activeOpacity={0.82}
                  className="rounded-lg border border-line px-3 py-1.5"
                  onPress={() => setVisibleMonth((currentMonth) => addMonths(currentMonth, -1))}
                >
                  <Text className="font-psemibold text-xs text-muted">‹</Text>
                </TouchableOpacity>

                {/* Shrinks, so large text doesn't push the arrows off the side */}
                <Text className="mx-2 flex-1 text-center font-psemibold text-sm text-ink" numberOfLines={1} adjustsFontSizeToFit>
                  {visibleMonth.toLocaleDateString([], { month: 'long', year: 'numeric' })}
                </Text>

                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                  activeOpacity={0.82}
                  className="rounded-lg border border-line px-3 py-1.5"
                  onPress={() => setVisibleMonth((currentMonth) => addMonths(currentMonth, 1))}
                >
                  <Text className="font-psemibold text-xs text-muted">›</Text>
                </TouchableOpacity>
              </View>

              <View className="mt-2 flex-row justify-between">
                {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((day) => (
                  <Text key={day} className="text-center font-psemibold text-[10px] text-muted" style={{ width: '14.28%' }}>
                    {day}
                  </Text>
                ))}
              </View>

              <View className="mt-1 flex-row flex-wrap gap-y-1">
                {calendarDays.map((day, index) => {
                  if (!day) {
                    return <View key={`empty-${index}`} style={{ width: '14.28%', height: 34 }} />;
                  }

                  const isSelected = selectedBookingDates.includes(day.dateValue);
                  const isPastDate = day.dateValue < todayValue;
                  const dayOfWeek = (new Date(`${day.dateValue}T00:00:00`).getDay() + 6) % 7;
                  const isClosedForLocation = closedWeekdays.has(dayOfWeek);
                  const isUnavailable = isPastDate || isClosedForLocation || (day.dateValue === todayValue && isTodayOver);

                  return (
                    <View key={day.dateValue} style={{ width: '14.28%', alignItems: 'center' }}>
                      <TouchableOpacity
                        ref={day.dateValue === practiceDayValue ? tutorialRef('day') : undefined}
                        testID={day.dateValue === practiceDayValue ? 'tutorial-day' : undefined}
                        activeOpacity={0.82}
                        disabled={isUnavailable}
                        style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: isSelected ? '#1A1817' : 'transparent', opacity: isUnavailable ? 0.3 : 1 }}
                        onPress={() => {
                          if (!isUnavailable && !selectedBookingDates.includes(day.dateValue) && selectedBookingDates.length >= MAX_BOOKING_DATES) {
                            return;
                          }
                          handleToggleBookingDate(day.dateValue);
                          completeTutorialStep('day');
                        }}
                      >
                        <Text style={{ fontFamily: 'DMSans-SemiBold', fontSize: 12, color: isSelected ? '#F4F1EC' : '#1A1817' }}>
                          {day.dayNumber}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>

              {selectedBookingDates.length > 0 ? (
                <View className="mt-3">
                  <Text className="font-psemibold text-xs text-muted">What time suits you? Slide to choose.</Text>
                  {selectedBookingDates.map((dateValue) => (
                    <DayTimes
                      key={dateValue}
                      dateLabel={formatDateLabel(dateValue)}
                      isOpen={dateValue === openDate}
                      onOpen={() => setLastPickedDate(dateValue)}
                      onSelect={(time) => {
                        preferredTimesRef.current[dateValue] = time;
                      }}
                      times={getTimes(dateValue)}
                    />
                  ))}
                </View>
              ) : (
                <Text className="mt-3 font-pregular text-xs text-muted">Tap a date to select it.</Text>
              )}

              </ScrollView>

              {/* Stays in view while the days and times above scroll. Its text
                  only grows a little, to leave them room when text is large. */}
              <View className="border-t border-line px-4 pb-4 pt-3">
                {/* Every booking passes through here. A request, not a block: the
                    salon would rather an adult books for anyone under 18. */}
                <Text className="font-pregular text-xs text-muted" maxFontSizeMultiplier={1.4}>
                  Under 18? Please ask a parent or guardian to book.
                </Text>

                <TouchableOpacity
                  ref={tutorialRef('continueBooking')}
                  activeOpacity={0.82}
                  style={{ marginTop: 10, alignItems: 'center', borderRadius: 12, paddingVertical: 12, backgroundColor: isContinueOff ? '#E4DDD3' : '#1A1817' }}
                  onPress={handleConfirmBookingDates}
                  disabled={isContinueOff}
                >
                  <Text
                    maxFontSizeMultiplier={1.4}
                    style={{ fontFamily: 'DMSans-SemiBold', fontSize: 14, color: isContinueOff ? '#8A8178' : '#F4F1EC' }}
                  >
                    Continue booking
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
            <TutorialLayer name="calendar" />
          </View>
        </Modal>
      </ScrollView>

      {/* Always on screen once something is added, so nobody has to scroll to find the next step */}
      {bookingSelections.length > 0 ? (
        <View className="flex-row items-center border-t border-line bg-card px-4 py-3" style={{ columnGap: 8 }}>
          {/* Everything here shrinks rather than wraps, so "10 services" and
              "£12,000" stay on one line beside the two buttons on a small
              phone, and large text doesn't push a button off the screen. */}
          <View style={{ flex: 1, minWidth: 56 }}>
            <Text className="font-psemibold text-sm text-ink" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {bookingCount} {bookingCount === 1 ? 'service' : 'services'}
            </Text>
            {bookingTotal > 0 ? (
              <Text className="font-pregular text-xs text-muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {formatMoney(bookingTotal)}
              </Text>
            ) : null}
          </View>
          <TouchableOpacity
            activeOpacity={0.82}
            className="rounded-xl border border-ink px-3 py-3"
            style={{ flexShrink: 1 }}
            onPress={() => setShowEditModal(true)}
          >
            <Text className="font-psemibold text-sm text-ink" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              Edit services
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.82}
            ref={tutorialRef('chooseDates')}
            className="rounded-xl bg-ink px-3 py-3"
            style={{ flexShrink: 1 }}
            onPress={handleBookSelections}
          >
            <Text className="font-psemibold text-sm text-cream" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              Choose dates
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <Modal
        visible={showEditModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowEditModal(false)}
      >
        <View className="flex-1 items-center justify-center bg-black/70 px-5">
          <View className="w-full rounded-2xl border border-line bg-card" style={{ maxHeight: '85%' }}>
            <ScrollView contentContainerStyle={{ padding: 24 }}>
              <Text className="font-psemibold text-xl text-ink">Your services</Text>
              <Text className="mt-1 font-pregular text-sm text-muted">
                You'll pick dates next. The salon replies in Messages to confirm a time.
              </Text>

              {bookingHasNewClientOffer ? (
                <View className="mt-4">
                  <NewClientSwitch isNewClient={isNewClient} onChange={setIsNewClient} />
                </View>
              ) : null}

              <View className="mt-5" style={{ rowGap: 12 }}>
                {pricedSelections.map((selection) => (
                  <View key={selection.id} className="rounded-xl border border-line bg-cream px-4 py-3">
                    {/* The name gets the full width; the details and − / +
                        share the line under it, so nothing wraps into a
                        narrow column beside the buttons. */}
                    <Text className="font-psemibold text-sm text-ink">{splitServiceName(selection.service).title}</Text>
                    <Text className="mt-0.5 font-pregular text-xs text-muted">
                      {[getCategoryLabel(selection.serviceCategory), selection.role].filter(Boolean).join(' · ')}
                    </Text>
                    <View className="mt-2 flex-row items-center justify-between" style={{ columnGap: 12 }}>
                      <Text className="flex-1 font-psemibold text-sm text-ink">
                        {selection.offer && selection.price > 0 ? (
                          <>
                            <Text className="font-pregular text-muted" style={{ textDecorationLine: 'line-through' }}>
                              {formatMoney(selection.price)}
                            </Text>
                            {'  '}
                          </>
                        ) : null}
                        {formatPrice(selection.offerPrice)}
                        {selection.quantity > 1 && selection.price > 0 ? ' each' : ''}
                      </Text>

                      <View className="flex-row items-center" style={{ columnGap: 10 }}>
                        <TouchableOpacity
                          activeOpacity={0.82}
                          accessibilityLabel={selection.quantity === 1 ? `Remove ${selection.service}` : `One fewer ${selection.service}`}
                          className="h-9 w-9 items-center justify-center rounded-full border border-line"
                          onPress={() => changeQuantity(selection.id, -1)}
                        >
                          <Text className="font-psemibold text-lg text-ink">−</Text>
                        </TouchableOpacity>
                        <Text className="min-w-[16px] text-center font-psemibold text-base text-ink">{selection.quantity}</Text>
                        <TouchableOpacity
                          activeOpacity={0.82}
                          accessibilityLabel={`Add ${selection.service} for one more person`}
                          disabled={selection.quantity >= MAX_QUANTITY}
                          className={`h-9 w-9 items-center justify-center rounded-full bg-ink ${selection.quantity >= MAX_QUANTITY ? 'opacity-40' : ''}`}
                          onPress={() => changeQuantity(selection.id, 1)}
                        >
                          <Text className="font-psemibold text-lg text-cream">+</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                ))}
              </View>

              <Text className="mt-4 font-pregular text-xs text-muted">
                Booking for someone else too? Tap + to add the same service again. Tap − to take it off.
              </Text>

              {bookingTotal > 0 ? (
                <View className="mt-4 border-t border-line pt-4" style={{ rowGap: 6 }}>
                  {bookingSaving > 0 ? (
                    <View className="flex-row items-center justify-between">
                      <Text className="font-pregular text-sm text-muted">Offer</Text>
                      <Text className="font-pregular text-sm text-muted">−{formatMoney(bookingSaving)}</Text>
                    </View>
                  ) : null}
                  <View className="flex-row items-center justify-between">
                    <Text className="font-psemibold text-sm text-ink">Total</Text>
                    <Text className="font-psemibold text-sm text-ink">{formatMoney(bookingTotal)}</Text>
                  </View>
                </View>
              ) : null}

              <TouchableOpacity
                activeOpacity={0.82}
                className="mt-5 items-center rounded-xl bg-ink px-4 py-3"
                onPress={() => setShowEditModal(false)}
              >
                <Text className="font-psemibold text-sm text-cream">Done</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default Services;