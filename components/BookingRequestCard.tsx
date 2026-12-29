import React from 'react';
import { Image, Text, View } from 'react-native';

import { icons } from '../constants';

type BookingRequestCardProps = {
  customerName: string;
  dates: string[];
  // Nobody at the salon has replied yet
  isWaiting: boolean;
  sentAt: string;
  services: string[];
};

/** The booking request at the top of a conversation. The staff app has the same card. */
const BookingRequestCard = ({ customerName, dates, isWaiting, sentAt, services }: BookingRequestCardProps) => (
  <View className="mb-4">
    {/* Dark behind the white part: iPhones can leave a thin gap inside the border. */}
    <View className="overflow-hidden rounded-2xl border-ink bg-ink" style={{ borderWidth: 1.5 }}>
      <View className="flex-row items-center bg-ink px-4 py-2" style={{ columnGap: 8 }}>
        <Image source={icons.scissors} resizeMode="contain" style={{ height: 16, width: 16 }} tintColor="#F4F1EC" />
        <Text className="flex-1 font-pbold text-xs uppercase text-cream" style={{ letterSpacing: 0.5 }}>
          Your booking request
        </Text>
      </View>

      <View className="bg-card px-4 py-3">
        <Text className="font-pbold text-base text-ink">{customerName}</Text>

        <View className="mt-2" style={{ rowGap: 4 }}>
          {services.map((service, index) => (
            <Text key={index} className="font-psemibold text-sm text-ink">{service}</Text>
          ))}
        </View>

        {dates.length > 0 ? (
          <View className="mt-3" style={{ rowGap: 2 }}>
            <Text className="font-pregular text-sm text-muted">Preferred dates:</Text>
            {dates.map((date, index) => (
              <Text key={index} className="font-psemibold text-sm text-ink">{date}</Text>
            ))}
          </View>
        ) : null}

        {isWaiting ? (
          <Text className="mt-3 border-t border-line pt-3 font-pregular text-xs text-muted">
            The salon will reply here to confirm your time.
          </Text>
        ) : null}
      </View>
    </View>
    <Text className="ml-1 mt-1 font-pregular text-[11px] text-muted">{sentAt}</Text>
  </View>
);

export default BookingRequestCard;
