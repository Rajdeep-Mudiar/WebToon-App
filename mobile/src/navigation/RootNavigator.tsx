import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { useAuth } from '../context/AuthContext';
import { AIStudioScreen } from '../screens/AIStudioScreen';
import { AuthScreen } from '../screens/AuthScreen';
import { ComicDetailScreen } from '../screens/ComicDetailScreen';
import { ExploreScreen } from '../screens/ExploreScreen';
import { GlossaryScreen } from '../screens/GlossaryScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { ReaderScreen } from '../screens/ReaderScreen';
import { colors, shadows } from '../theme/tokens';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function RedirectToSettingsSection(section: 'ai-keys' | 'local-models') {
  const Redirect: React.FC<{ navigation: any }> = ({ navigation }) => {
    useEffect(() => {
      navigation.replace('MainTabs', { screen: 'Profile', params: { section } });
    }, [navigation]);
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  };
  return Redirect;
}

const RedirectToAIKeys = RedirectToSettingsSection('ai-keys');
const RedirectToLocalModels = RedirectToSettingsSection('local-models');

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkMuted,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
        tabBarIcon: ({ color, focused }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home-outline';
          if (route.name === 'Home') iconName = focused ? 'home' : 'home-outline';
          else if (route.name === 'Explore') iconName = focused ? 'book' : 'book-outline';
          else if (route.name === 'AIStudio') iconName = focused ? 'sparkles' : 'sparkles-outline';
          else if (route.name === 'Profile') iconName = focused ? 'settings' : 'settings-outline';
          return <Ionicons name={iconName} size={23} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Explore" component={ExploreScreen} />
      <Tab.Screen
        name="AIStudio"
        component={AIStudioScreen}
        options={{ tabBarLabel: 'AI Studio' }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ tabBarLabel: 'Settings' }}
      />
    </Tab.Navigator>
  );
}

export const RootNavigator: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {!user ? (
        <Stack.Screen name="Auth" component={AuthScreen} />
      ) : (
        <>
          <Stack.Screen name="MainTabs" component={MainTabs} />
          <Stack.Screen name="ComicDetail" component={ComicDetailScreen} />
          <Stack.Screen name="Reader" component={ReaderScreen} />
          <Stack.Screen name="AISettings" component={RedirectToAIKeys} />
          <Stack.Screen name="Glossary" component={GlossaryScreen} />
          <Stack.Screen name="LocalModels" component={RedirectToLocalModels} />
        </>
      )}
    </Stack.Navigator>
  );
};

const styles = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  tabBar: {
    position: 'absolute',
    height: 68,
    paddingBottom: 10,
    paddingTop: 8,
    backgroundColor: colors.white,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    ...shadows.floating,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
});
