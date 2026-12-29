import React, { useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import type { LocationCard } from '@/lib/adminContent';
import { getComingHolidays, getOpeningStatus } from '@/lib/openingHours';

type ContactButtonProps = {
  accessibilityLabel: string;
  icon: 'calendar-outline' | 'call-outline' | 'location-outline';
  isMain?: boolean;
  label: string;
  onPress: () => void;
};

const ContactButton = ({ accessibilityLabel, icon, isMain = false, label, onPress }: ContactButtonProps) => {
  const color = isMain ? '#F4F1EC' : '#1A1817';

  return (
    <TouchableOpacity
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      activeOpacity={0.7}
      className="min-h-[48px] flex-1 flex-row items-center justify-center rounded-2xl px-3 py-2"
      onPress={onPress}
      style={{ backgroundColor: isMain ? '#1A1817' : '#EDE8E1' }}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text className="ml-2 shrink font-psemibold text-sm" numberOfLines={1} adjustsFontSizeToFit style={{ color }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
};

/** The number to dial, or null when it isn't a whole phone number. */
function getDialableNumber(phone: string | null): string | null {
  const number = (phone ?? '').replace(/[^\d+]/g, '');

  return /^\+?\d{10,15}$/.test(number) ? number : null;
}

/** On Home, under the offers: whether the salon is open, and how to book or reach it. */
const SalonContact = ({ location }: { location: LocationCard }) => {
  const [now, setNow] = useState(() => new Date());
  const { address, addressLine1, addressLine2, country, holidays, name, openingTimes, phone, postcode } = location;
  const openingStatus = getOpeningStatus(openingTimes, holidays, now);
  const comingHolidays = getComingHolidays(holidays, now);
  const number = getDialableNumber(phone);

  // A page left open mustn't still say "open" after closing time.
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = setInterval(update, 60 * 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        update();
      }
    });

    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  const callSalon = () => {
    Linking.openURL(`tel:${number}`).catch(() => {
      Alert.alert("Couldn't start a call", `This device can't make phone calls. The salon's number is ${phone}.`);
    });
  };

  const openDirections = () => {
    const destination = encodeURIComponent([addressLine1, addressLine2, postcode, country].filter(Boolean).join(', '));
    const url =
      Platform.OS === 'ios'
        ? `https://maps.apple.com/?daddr=${destination}`
        : `https://www.google.com/maps/dir/?api=1&destination=${destination}`;

    Linking.openURL(url).catch(() => {
      Alert.alert("Couldn't open the map", `The salon is at ${address}.`);
    });
  };

  if (!openingStatus && !number && !address) {
    return null;
  }

  return (
    <View className="mx-4 mt-6 rounded-2xl border border-line bg-card p-4">
      <Text className="font-display text-xl text-ink">{name}</Text>
      {address ? <Text className="mt-1 font-pregular text-sm text-muted">{address}</Text> : null}
      {openingStatus ? <Text className="mt-1 font-psemibold text-sm text-ink">{openingStatus}</Text> : null}

      {comingHolidays.length > 0 ? (
        <View className="mt-3 rounded-xl px-4 py-3" style={{ backgroundColor: '#EDE8E1', rowGap: 4 }}>
          <Text className="font-psemibold text-sm text-ink">Holiday hours</Text>
          {comingHolidays.map(({ days, hours }) => (
            // The hours go underneath when large text leaves no room beside the days
            <View key={days} accessible className="flex-row flex-wrap" style={{ columnGap: 12 }}>
              <Text className="font-pregular text-sm text-ink">{days}</Text>
              <Text className="font-psemibold text-sm text-ink" style={{ marginLeft: 'auto' }}>{hours}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* On a row of its own: three across don't fit on a small phone */}
      <View className="mt-4 flex-row">
        <ContactButton
          accessibilityLabel="Book an appointment"
          icon="calendar-outline"
          isMain
          label="Book"
          onPress={() => router.push('/services')}
        />
      </View>

      {number || address ? (
        <View className="mt-2.5 flex-row" style={{ columnGap: 10 }}>
          {number ? (
            <ContactButton accessibilityLabel={`Call the salon on ${phone}`} icon="call-outline" label="Call" onPress={callSalon} />
          ) : null}
          {address ? (
            <ContactButton
              accessibilityLabel="Directions to the salon"
              icon="location-outline"
              label="Directions"
              onPress={openDirections}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

export default SalonContact;
