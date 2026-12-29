import { ActivityIndicator, Animated, Easing, FlatList, Image, ImageSourcePropType, Modal, Pressable, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { OFFERS_AT_FIRST, useHomeOffers } from '@/hooks/useHomeOffers';
import { useHomePage } from '@/hooks/useHomePage';
import { useRealtimeQuery } from '@/hooks/useRealtimeQuery';
import {
  fetchGalleryImages,
  fetchLocations,
  GALLERY_CONTENT_TABLES,
  LOCATION_CONTENT_TABLES,
  type GalleryImage,
  type LiveContentResult,
} from '@/lib/adminContent';
import { getLooks } from '@/lib/homePage';
import { isOfferOver, readOffer, type Offer } from '@/lib/offers';
import { completeTutorialStep, setTutorialText, tutorialBlocksBack, tutorialRef, useTutorialStep } from '@/lib/tutorial';
import { icons, images } from '../../constants';
import { supabase } from '../../lib/supabase';
import LatestLooks from '../../components/LatestLooks';
import LoadProblem from '../../components/LoadProblem';
import NewTag from '../../components/NewTag';
import SalonContact from '../../components/SalonContact';
import SalonLogo from '../../components/SalonLogo';
import ShowMoreOffers from '../../components/ShowMoreOffers';
import TutorialLayer from '../../components/TutorialLayer';

type Banner = {
  description: string;
  id: string;
  image_url: string | null;
  long_description: string;
  location_id?: string | null;
  // The discount it gives on the Services page, if it has one
  offer?: Offer | null;
  sort_order: number;
  text_align: 'left' | 'right';
  title: string;
};

type BannerResult = {
  banners: Banner[];
  // The salon they're for (null for every salon), or undefined before any have loaded
  locationId: string | null | undefined;
};

const NO_BANNERS: Banner[] = [];
const NO_PHOTOS: LiveContentResult<GalleryImage[]> = { data: [], sourceTable: null };
const SAVED_LOCATION_KEY = 'topone.currentLocationId';

type BannerCardProps = {
  banner: Banner;
  imageSource: ImageSourcePropType;
  isNew: boolean;
  onPress: () => void;
  // Which of the cards sliding in together it is, from 0
  order: number;
  testID?: string;
};

const BannerCard = ({ banner, imageSource, isNew, onPress, order, testID }: BannerCardProps) => {
  const entranceOpacity = useRef(new Animated.Value(0)).current;
  const entranceTranslateY = useRef(new Animated.Value(18)).current;

  useEffect(() => {
    const entranceAnimation = Animated.parallel([
      Animated.timing(entranceOpacity, {
        toValue: 1,
        duration: 420,
        delay: order * 110,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(entranceTranslateY, {
        toValue: 0,
        duration: 420,
        delay: order * 110,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    entranceAnimation.start();

    return () => {
      entranceAnimation.stop();
    };
  }, [entranceOpacity, entranceTranslateY, order]);

  return (
    <Animated.View
      style={{
        opacity: entranceOpacity,
        transform: [{ translateY: entranceTranslateY }],
      }}
    >
      <TouchableOpacity
        testID={testID}
        activeOpacity={0.9}
        onPress={onPress}
        className="overflow-hidden rounded-2xl"
        style={{ height: 180 }}
      >
        <Image source={imageSource} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(26, 24, 23, 0.45)',
            borderRadius: 16,
          }}
        />

        {isNew ? (
          <View className="absolute left-4 top-4">
            <NewTag />
          </View>
        ) : null}

        <View
          className="absolute bottom-4 left-4 right-4"
          style={{ alignItems: banner.text_align === 'right' ? 'flex-end' : 'flex-start' }}
        >
          <Text
            className="font-display text-[22px] text-white"
            style={{ textAlign: banner.text_align }}
          >
            {banner.title}
          </Text>
          {banner.description ? (
            <Text
              className="mt-0.5 font-pregular text-sm text-[#E8E2DA]"
              style={{ textAlign: banner.text_align }}
            >
              {banner.description}
            </Text>
          ) : null}
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};

const Home = () => {
  const [userId, setUserId] = useState<string | null>(null);
  // null while signed out (or before the profile loads)
  const [userName, setUserName] = useState<string | null>(null);
  const [selectedBanner, setSelectedBanner] = useState<Banner | null>(null);
  const [savedLocationId, setSavedLocationId] = useState<string | null>(null);
  const [hasResolvedSavedLocation, setHasResolvedSavedLocation] = useState(false);
  const tutorialStep = useTutorialStep();
  const isTutorialRunning = tutorialStep !== null;

  const {
    data: locationResult,
    error: locationsError,
    loading: areLocationsLoading,
    refetch: refetchLocations,
    retry: retryLocations,
  } = useRealtimeQuery({
    fetcher: fetchLocations,
    initialData: {
      data: [],
      sourceTable: null,
    },
    enabled: hasResolvedSavedLocation,
    tables: LOCATION_CONTENT_TABLES,
  });

  const currentLocation = useMemo(() => {
    if (locationResult.sourceTable === null) {
      return null;
    }

    const locations = locationResult.data;

    if (savedLocationId) {
      const matchedLocation = locations.find((location) => location.id === savedLocationId);

      if (matchedLocation) {
        return matchedLocation;
      }
    }

    return locations.find((location) => location.isDefault) ?? locations[0] ?? null;
  }, [locationResult.data, locationResult.sourceTable, savedLocationId]);
  const activeLocationId = currentLocation?.id ?? null;
  const hasResolvedLocationContext = hasResolvedSavedLocation && locationResult.sourceTable !== null;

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

  const fetchBranchBanners = useCallback(async (): Promise<BannerResult> => {
    let query = supabase
      .from('banners')
      .select('*')
      .order('sort_order', { ascending: true });

    if (activeLocationId) {
      query = query.eq('location_id', activeLocationId);
    }

    const { data, error } = await query;

    if (error) {
      throw error;
    }

    const rows = ((data as (Banner & Record<string, unknown>)[] | null) ?? []).filter((row) => !isOfferOver(row.ends_on));
    const mappedBanners = rows.map((banner, index): Banner => ({
      description: banner.description ?? '',
      id: banner.id,
      image_url: banner.image_url ?? null,
      location_id: banner.location_id ?? null,
      long_description: banner.long_description ?? '',
      offer: readOffer(banner),
      sort_order: banner.sort_order ?? index + 1,
      text_align: banner.text_align ?? 'left',
      title: banner.title ?? 'Banner',
    }));

    return { banners: mappedBanners, locationId: activeLocationId };
  }, [activeLocationId]);

  const {
    data: bannerResult,
    error: bannersError,
    loading: bannersLoading,
    refreshing: bannersRefreshing,
    refetch: refetchBanners,
    retry: retryBanners,
  } = useRealtimeQuery<BannerResult>({
    fetcher: fetchBranchBanners,
    enabled: hasResolvedLocationContext,
    initialData: { banners: NO_BANNERS, locationId: undefined },
    reloadKey: activeLocationId ?? 'no-location',
    tables: ['banners'],
  });
  const { data: homePage, loading: isHomePageLoading, refetch: refetchHomePage } = useHomePage();
  const { data: gallery, refetch: refetchGallery } = useRealtimeQuery({
    fetcher: fetchGalleryImages,
    initialData: NO_PHOTOS,
    tables: GALLERY_CONTENT_TABLES,
  });
  // Not before it's known which ones staff chose, or they'd change places
  const latestLooks = useMemo(
    () => (isHomePageLoading ? NO_PHOTOS.data : getLooks(gallery.data, homePage.lookIds)),
    [gallery.data, homePage.lookIds, isHomePageLoading]
  );
  const haveLocationsLoaded = locationResult.sourceTable !== null;
  // Once loaded, offers stay on screen while newer ones load, or when they can't.
  const hasBanners = haveLocationsLoaded && bannerResult.locationId === activeLocationId;
  const hasLoadFailed = haveLocationsLoaded
    ? !hasBanners && bannersError !== null && !bannersLoading
    : locationsError !== null && !areLocationsLoading;
  const isBannerLoading = !hasBanners && !hasLoadFailed;
  const visibleBanners = hasBanners ? bannerResult.banners : NO_BANNERS;
  const { hiddenCount, isNew, isOpen, newHiddenCount, shownOffers, toggleList } = useHomeOffers(visibleBanners);
  const selectedOffer = selectedBanner?.offer ?? null;
  // What the tutorial points at, so it has to be one that's on screen
  const firstOfferId = shownOffers.find((banner) => banner.offer)?.id ?? null;

  // With no offers on, the tutorial goes straight to the Services tab.
  useEffect(() => {
    if (tutorialStep === 'offer' && !isBannerLoading && !firstOfferId) {
      completeTutorialStep('offer', 'servicesTab');
    }
  }, [firstOfferId, isBannerLoading, tutorialStep]);

  // The offer's pop-up closes if the tutorial is skipped while it's open.
  useEffect(() => {
    if (!isTutorialRunning) {
      setSelectedBanner(null);
    }
  }, [isTutorialRunning]);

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
    // Also says who's signed in already, as soon as it's listening.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);

      if (!session) {
        setUserName(null);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Read each time this page opens, as they can change their name in Profile.
  useFocusEffect(
    useCallback(() => {
      if (!userId) {
        return;
      }

      let isActive = true;

      const loadUserName = async () => {
        const { data } = await supabase.from('profiles').select('first_name').eq('id', userId).maybeSingle();

        if (isActive && data?.first_name) {
          setUserName(data.first_name);
        }
      };

      void loadUserName();

      return () => {
        isActive = false;
      };
    }, [userId])
  );

  // Opens the Services page on the services this offer covers.
  const handleBookOffer = (offer: Offer) => {
    setSelectedBanner(null);
    completeTutorialStep('bookOffer');
    router.push({ pathname: '/services', params: { offerId: offer.id, offerTap: String(Date.now()) } });
  };

  const handleOpenBanner = (item: Banner) => {
    setSelectedBanner(item);

    if (item.offer && !item.offer.newClientsOnly) {
      setTutorialText('bookOffer', { text: 'Like it? Tap Book this offer.' });
    }

    completeTutorialStep('offer');
  };

  const handleOpenSalon = () => {
    if (currentLocation) {
      setTutorialText('salonCard', {
        text: "You'll see the address, phone number and opening times.",
        title: `Tap ${currentLocation.name}`,
      });
    }

    completeTutorialStep('salon');
    router.push('/(extras)/location');
  };

  const refetchWordsAndPhotos = () => {
    void refetchHomePage();
    void refetchGallery();
  };

  const handlePullDown = () => {
    void refetchLocations();
    void refetchBanners();
    refetchWordsAndPhotos();
  };

  const handleTryAgain = () => {
    void (haveLocationsLoaded ? retryBanners() : retryLocations());
    refetchWordsAndPhotos();
  };

  const getBannerSource = (item: Banner, index: number): ImageSourcePropType => {
    if (item.image_url) {
      return { uri: item.image_url };
    }

    return index % 2 === 0 ? images.banner1 : images.banner2;
  };

  return (
    // No bottom edge: the tab bar already leaves room for the phone's bottom
    // bar, and leaving it twice cut the offers off above the tabs.
    <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-cream" style={{ backgroundColor: '#F4F1EC' }}>
      <FlatList
        ref={tutorialRef('homeScroll')}
        data={shownOffers}
        scrollEnabled={!isTutorialRunning}
        keyExtractor={(item) => item.id}
        className="bg-cream"
        style={{ backgroundColor: '#F4F1EC' }}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl enabled={!isTutorialRunning} refreshing={bannersRefreshing} onRefresh={handlePullDown} tintColor="#1A1817" />}
        renderItem={({ item, index }) => (
          // The tutorial measures this outer view: the card inside slides in
          <View className="mx-4 mb-4" collapsable={false} ref={item.id === firstOfferId ? tutorialRef('offer') : undefined}>
            <BannerCard
              banner={item}
              imageSource={getBannerSource(item, index)}
              isNew={isNew(item)}
              onPress={() => handleOpenBanner(item)}
              order={index < OFFERS_AT_FIRST ? index : index - OFFERS_AT_FIRST}
              testID={item.id === firstOfferId ? 'top-offer' : undefined}
            />
          </View>
        )}
        ListHeaderComponent={
          <View className="px-4 pb-4 pt-6">
            <View className="mb-5 flex-row items-center justify-between">
              {/* A long name shrinks, so it can't push the logo off the side. */}
              <View className="mr-3 flex-1">
                <Text className="font-pregular text-sm text-muted">{userName ? 'Welcome back,' : 'Welcome to'}</Text>
                <Text
                  className="font-display text-[28px] text-ink"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {userName ?? 'TopOne'}
                </Text>
              </View>
              <SalonLogo
                style={{ width: 160, height: 64 }}
                resizeMode="contain"
              />
            </View>

            <TouchableOpacity
              ref={tutorialRef('salon')}
              testID="home-salon"
              onPress={handleOpenSalon}
              className="mb-5 flex-row items-center self-start rounded-full bg-card px-4 py-2"
            >
              <Image
                source={icons.rightArrow}
                style={{ width: 12, height: 12, marginRight: 8 }}
                tintColor="#1A1817"
                resizeMode="contain"
              />
              <Text className="font-pregular text-sm text-ink">{currentLocation?.name ?? 'Choose a salon'}</Text>
            </TouchableOpacity>

            <Text className="mb-3 font-display text-[22px] text-ink">{homePage.offersTitle}</Text>

            {homePage.offersText ? (
              <Text className="mb-2 font-pregular text-sm text-muted">{homePage.offersText}</Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          hasLoadFailed ? (
            <LoadProblem
              title="The salon's offers couldn't be loaded"
              onRetry={handleTryAgain}
            />
          ) : (
            <View className="px-4 py-6">
              {isBannerLoading ? (
                <>
                  <View className="mb-4 h-[180px] rounded-2xl border border-line bg-card" />
                  <View className="h-[180px] rounded-2xl border border-line bg-card" />
                </>
              ) : (
                <Text className="text-center font-pregular text-sm text-muted">
                  {currentLocation ? `No home updates published for ${currentLocation.name} yet.` : 'No home updates published yet.'}
                </Text>
              )}
            </View>
          )
        }
        ListFooterComponent={
          <>
            {hiddenCount > 0 ? (
              <ShowMoreOffers hiddenCount={hiddenCount} isOpen={isOpen} newCount={newHiddenCount} onPress={toggleList} />
            ) : null}
            {currentLocation ? <SalonContact location={currentLocation} /> : null}
            <LatestLooks photos={latestLooks} title={homePage.looksTitle} />
          </>
        }
      />

      <Modal
        animationType="fade"
        transparent
        visible={selectedBanner !== null}
        onRequestClose={() => {
          if (!tutorialBlocksBack()) {
            setSelectedBanner(null);
          }
        }}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(26, 24, 23, 0.82)', justifyContent: 'center', padding: 20 }}>
          {/* Shrinks to fit a small phone; the text under the photo scrolls */}
          <View
            className="overflow-hidden rounded-3xl border border-line bg-card"
            collapsable={false}
            ref={tutorialRef('offerSheet')}
            style={{ flexShrink: 1 }}
          >
            {selectedBanner ? (
              <>
                <Image
                  source={getBannerSource(selectedBanner, visibleBanners.findIndex((banner) => banner.id === selectedBanner.id))}
                  style={{ width: '100%', height: 220 }}
                  resizeMode="cover"
                />
                <ScrollView
                  ref={tutorialRef('offerScroll')}
                  contentContainerStyle={{ padding: 20, paddingBottom: 24 }}
                  scrollEnabled={!isTutorialRunning}
                >
                  <Text className="font-display text-[26px] text-ink">{selectedBanner.title}</Text>
                  {selectedBanner.description ? (
                    <Text className="mt-2 font-psemibold text-sm text-muted">{selectedBanner.description}</Text>
                  ) : null}
                  {selectedBanner.long_description ? (
                    <Text className="mt-3 font-pregular text-sm leading-6 text-muted">{selectedBanner.long_description}</Text>
                  ) : null}

                  {selectedOffer ? (
                    <Pressable
                      ref={tutorialRef('bookOffer')}
                      onPress={() => handleBookOffer(selectedOffer)}
                      className="mt-6 items-center rounded-2xl bg-ink px-4 py-4"
                    >
                      <Text className="font-psemibold text-sm text-cream">
                        {selectedOffer.newClientsOnly ? 'Book as a new client' : 'Book this offer'}
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => setSelectedBanner(null)}
                    className={`items-center rounded-2xl px-4 py-4 ${selectedOffer ? 'mt-2 border border-line' : 'mt-6 bg-ink'}`}
                  >
                    <Text className={`font-psemibold text-sm ${selectedOffer ? 'text-muted' : 'text-cream'}`}>Close</Text>
                  </Pressable>
                </ScrollView>
              </>
            ) : null}
          </View>
          <TutorialLayer name="offer" />
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default Home;
