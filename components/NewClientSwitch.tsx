import React from 'react';
import { Switch, Text, View } from 'react-native';

type NewClientSwitchProps = {
  isNewClient: boolean;
  onChange: (isNewClient: boolean) => void;
};

// Some offers are for new clients only, and the app can't tell who has been to
// the salon before, so it asks. The request says "new client" next to the
// offer, and the salon checks when it confirms the booking.
const NewClientSwitch = ({ isNewClient, onChange }: NewClientSwitchProps) => (
  <View className="flex-row items-center rounded-2xl border border-line bg-card px-4 py-3" style={{ columnGap: 12 }}>
    <View className="flex-1">
      <Text className="font-psemibold text-sm text-ink">I'm new to TopOne</Text>
      <Text className="mt-0.5 font-pregular text-xs text-muted">
        {isNewClient ? 'Your new client offers are on.' : 'Turn on for new client offers.'}
      </Text>
    </View>
    <Switch
      accessibilityLabel="I'm new to TopOne"
      ios_backgroundColor="#E4DDD3"
      onValueChange={onChange}
      thumbColor="#FFFFFF"
      trackColor={{ false: '#CFC6BA', true: '#1A1817' }}
      value={isNewClient}
    />
  </View>
);

export default NewClientSwitch;
