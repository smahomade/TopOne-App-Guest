import { View, Text, Image, Platform, type ColorValue, type ImageSourcePropType } from 'react-native'
import { Tabs } from 'expo-router'
import { icons } from '../../constants';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import TutorialPopUps from '@/components/TutorialPopUps';
import { useSavedPhone } from '@/hooks/usePhoneNotifications';
import { useRequirePhoneNumber } from '@/hooks/useRequirePhoneNumber';
import { useUnreadCount } from '@/hooks/useUnreadCount';
import { tutorialRef } from '@/lib/tutorial';

// Height of the icon-and-label area, not counting the phone's own navigation
// bar or home indicator underneath it.
const TAB_BAR_CONTENT_HEIGHT = 64;

type TabIconProps = {
    // A number in the corner, such as unread messages. Hidden at 0.
    badge?: number;
    color: ColorValue;
    focused: boolean;
    icon: ImageSourcePropType;
    name: string;
}

const TabIcon = ({ badge = 0, icon, color, name, focused }: TabIconProps) => {
    return(
        <View className="items-center justify-center gap-2">
            <View>
                <Image
                    source={icon} 
                    resizeMode='contain'
                    tintColor={color}
                    className="w-6 h-6"
                 />
                {badge > 0 ? (
                    <View
                        style={{
                            position: 'absolute', top: -7, left: 15,
                            minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4,
                            borderWidth: 1.5, borderColor: '#FFFFFF', backgroundColor: '#B3261E',
                            alignItems: 'center', justifyContent: 'center',
                        }}
                    >
                        <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }} numberOfLines={1} maxFontSizeMultiplier={1}>
                            {badge > 99 ? '99+' : badge}
                        </Text>
                    </View>
                ) : null}
            </View>

             {/* One line, and only a little bigger with large phone text sizes:
                 five tabs share a small phone's width, so "Collection" broke
                 into "Collecti / on". */}
             <Text className={`${focused ? 'font-psemibold': 'font-pregular'} text-xs`}
                    style={{color:color}}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1.15}
                    >
                {name}
             </Text>
        </View>  
    )
}

const TabsLayout = () => {
  // Android now draws the app under the system navigation bar (as iOS always
  // has), and the tab bar pads itself by that much, so add it on top.
  const { bottom } = useSafeAreaInsets();

  // No way into booking or messages without a phone number: the salon needs
  // it to confirm a booking request.
  useRequirePhoneNumber('replace');

  useSavedPhone();

  const unread = useUnreadCount();

  return (
    <>
    <StatusBar style='dark'/>
  
        <Tabs
            screenOptions={{
                sceneStyle: {
                    backgroundColor: '#F4F1EC',
                },
                tabBarShowLabel: false,
                // The tab bar now boxes icons to 31x28 at the top of each tab, which
                // wraps our labels ("Hom/e") and pushes icon and label up to the top edge.
                tabBarIconStyle: { width: '100%', height: '100%' },
                tabBarActiveTintColor: '#1A1817', //This is the 'color' variable
                tabBarInactiveTintColor: '#7A7168', // this is the 'color' variable
                tabBarStyle:{
                    backgroundColor: '#FFFFFF',
                    borderTopWidth: 1,
                    borderTopColor: '#E4DDD3',
                    height: TAB_BAR_CONTENT_HEIGHT + bottom,
                }

            }}
        >
            <Tabs.Screen
            name='home'
            options={{
                title: 'Home',
                headerShown: false,
                tabBarIcon: ({ color,focused }) => (
                    <TabIcon 
                        icon={icons.home}
                        color={color}
                        name="Home"
                        focused={focused}
                     />
                )
            }}
            />

        <Tabs.Screen
            name='services'
            options={{
                title: 'Services',
                headerShown: false,
                tabBarIcon: ({ color,focused }) => (
                    <View collapsable={false} ref={tutorialRef('servicesTab')}>
                        <TabIcon 
                            icon={icons.scissors}
                            color={color}
                            name="Services"
                            focused={focused}
                        />
                    </View>
                )
            }}
            />

        <Tabs.Screen
            name='collection'
            options={{
                title: 'Collection',
                headerShown: false,
                tabBarIcon: ({ color,focused }) => (
                    <TabIcon 
                        icon={icons.comb}
                        color={color}
                        name="Collection"
                        focused={focused}
                     />
                )
            }}
            />

        <Tabs.Screen
            name='book'
            options={{
                title: 'Messages',
                headerShown: false,
                // Without a label to replace it, Android would go on reading out the last number.
                tabBarAccessibilityLabel: unread > 0 ? `Messages, tab, ${unread} unread` : Platform.select({ android: 'Messages' }),
                tabBarIcon: ({ color,focused }) => (
                    <TabIcon 
                        icon={icons.bookmark}
                        color={color}
                        name="Messages"
                        focused={focused}
                        badge={unread}
                     />
                )
            }}
            />

        <Tabs.Screen
            name='profile'
            options={{
                title: 'Profile',
                headerShown: false,
                tabBarIcon: ({ color,focused }) => (
                    <TabIcon 
                        icon={icons.profile}
                        color={color}
                        name="Profile"
                        focused={focused}
                     />
                )
            }}
            />
        
        </Tabs>

        <TutorialPopUps />
    </>
  )
}

export default TabsLayout