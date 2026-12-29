/**
 * SHADOWLYNX WALLET — application root.
 * Self-custody BNB Smart Chain wallet. All keys stay on-device.
 */

import React, { useEffect } from 'react';
import { BackHandler, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SettingsProvider } from './src/state/SettingsContext';
import { TokenLogoProvider } from './src/state/TokenLogoContext';
import { ThemeProvider, useTheme } from './src/state/ThemeProvider';
import { ToastProvider } from './src/state/ToastContext';
import { WalletProvider, useWallet } from './src/state/WalletContext';
import { NavigationProvider, useNavigation, type TabName } from './src/state/NavigationContext';
import { ActivityProvider, useActivity } from './src/state/ActivityContext';
import { ChainDataProvider, useChainData } from './src/state/ChainDataContext';
import { LogoMark } from './src/components/Logo';
import { Icon, type IconName } from './src/components/Icon';
import { Spinner } from './src/components/ui';
import { fonts } from './src/theme';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { LockScreen } from './src/screens/LockScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { SendScreen } from './src/screens/SendScreen';
import { ReceiveScreen } from './src/screens/ReceiveScreen';
import { SwapScreen } from './src/screens/SwapScreen';
import { ActivityScreen } from './src/screens/ActivityScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { TokenDetailScreen } from './src/screens/TokenDetailScreen';
import { TokenImportScreen } from './src/screens/TokenImportScreen';
import { AccountsScreen } from './src/screens/AccountsScreen';
import { SecurityScreen } from './src/screens/SecurityScreen';
import { RevealSecretScreen } from './src/screens/RevealSecretScreen';
import { NetworkScreen } from './src/screens/NetworkScreen';
import { ExploreScreen } from './src/screens/ExploreScreen';
import { SandboxScreen } from './src/screens/SandboxScreen';

export default function App() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <TokenLogoProvider>
          <ThemeProvider>
            <ToastProvider>
              <WalletProvider>
                <Root />
              </WalletProvider>
            </ToastProvider>
          </ThemeProvider>
        </TokenLogoProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}

function Root() {
  const { colors } = useTheme();
  const wallet = useWallet();

  useEffect(() => {
    StatusBar.setBarStyle(colors.dark ? 'light-content' : 'dark-content', true);
  }, [colors]);

  if (wallet.phase === 'loading') {
    return (
      <View style={[styles.splash, { backgroundColor: colors.bg }]}>
        <StatusBar barStyle={colors.dark ? 'light-content' : 'dark-content'} />
        <LogoMark size={84} />
        <Text style={[styles.splashTitle, { color: colors.text }]}>SHADOWLYNX</Text>
        <Text style={[styles.splashSub, { color: colors.textMuted }]}>SELF-CUSTODY WALLET</Text>
        <View style={{ height: 26 }} />
        <Spinner size="small" color={colors.accent} />
      </View>
    );
  }

  if (wallet.phase === 'no-wallet') {
    return (
      <>
        <StatusBar barStyle={colors.dark ? 'light-content' : 'dark-content'} />
        <OnboardingScreen />
      </>
    );
  }

  if (wallet.phase === 'locked') {
    return (
      <>
        <StatusBar barStyle={colors.dark ? 'light-content' : 'dark-content'} />
        <LockScreen />
      </>
    );
  }

  return (
    <>
      <StatusBar barStyle={colors.dark ? 'light-content' : 'dark-content'} />
      <NavigationProvider>
        <ActivityProvider>
          <ChainDataProvider>
            <AppShell />
          </ChainDataProvider>
        </ActivityProvider>
      </NavigationProvider>
    </>
  );
}

const TABS: Array<{ key: TabName; label: string; icon: IconName }> = [
  { key: 'home', label: 'Home', icon: 'wallet' },
  { key: 'swap', label: 'Swap', icon: 'swap' },
  { key: 'explore', label: 'Explore', icon: 'globe' },
  { key: 'activity', label: 'Activity', icon: 'history' },
  { key: 'settings', label: 'Settings', icon: 'settings' },
];

function AppShell() {
  const { colors } = useTheme();
  const nav = useNavigation();
  const wallet = useWallet();
  const activity = useActivity();
  const data = useChainData();
  const insets = useSafeAreaInsets();

  const pending = wallet.activeAccount
    ? activity.pendingCount(data.chain.chainId, wallet.activeAccount.address)
    : 0;

  // Android hardware back: close pushed screen → return to Home tab → let the system exit.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.stack.length > 0) {
        nav.pop();
        return true;
      }
      if (nav.tab !== 'home') {
        nav.setTab('home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [nav]);

  let content: React.ReactNode;
  if (nav.current) {
    const route = nav.current;
    const params = route.params;
    switch (route.name) {
      case 'send':
        content = <SendScreen key={route.key} params={params} />;
        break;
      case 'receive':
        content = <ReceiveScreen key={route.key} params={params} />;
        break;
      case 'tokenDetail':
        content = <TokenDetailScreen key={route.key} params={params} />;
        break;
      case 'tokenImport':
        content = <TokenImportScreen key={route.key} />;
        break;
      case 'accounts':
        content = <AccountsScreen key={route.key} params={params} />;
        break;
      case 'security':
        content = <SecurityScreen key={route.key} />;
        break;
      case 'revealSecret':
        content = <RevealSecretScreen key={route.key} params={params} />;
        break;
      case 'network':
        content = <NetworkScreen key={route.key} />;
        break;
      case 'sandbox':
        content = <SandboxScreen key={route.key} />;
        break;
      default:
        content = <DashboardScreen key="fallback" />;
    }
  } else {
    switch (nav.tab) {
      case 'swap':
        content = <SwapScreen key="tab-swap" />;
        break;
      case 'explore':
        content = <ExploreScreen key="tab-explore" />;
        break;
      case 'activity':
        content = <ActivityScreen key="tab-activity" />;
        break;
      case 'settings':
        content = <SettingsScreen key="tab-settings" />;
        break;
      case 'home':
      default:
        content = <DashboardScreen key="tab-home" />;
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1 }}>{content}</View>
      {nav.stack.length === 0 ? (
        <View
          accessibilityRole="tablist"
          style={[
            styles.tabBar,
            {
              backgroundColor: colors.dark ? colors.bgElevated : colors.surface,
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 8),
            },
          ]}
        >
          {TABS.map(t => {
            const active = nav.tab === t.key;
            return (
              <Pressable
                key={t.key}
                testID={`tab-${t.key}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${t.label} tab`}
                onPress={() => nav.setTab(t.key)}
                style={({ pressed }) => [styles.tabItem, { opacity: pressed ? 0.7 : 1 }]}
              >
                <View style={[styles.tabIconWrap, active && { backgroundColor: colors.accentSoft }]}>
                  <Icon name={t.icon} size={20} color={active ? colors.accent : colors.textMuted} />
                  {t.key === 'activity' && pending > 0 ? (
                    <View style={[styles.tabBadge, { backgroundColor: colors.warning, borderColor: colors.bgElevated }]}>
                      <Text style={styles.tabBadgeText}>{pending > 9 ? '9+' : pending}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.tabLabel, { color: active ? colors.accent : colors.textMuted, fontFamily: active ? fonts.semibold : fonts.medium }]}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  splashTitle: {
    fontFamily: fonts.displayBold,
    fontSize: 19,
    letterSpacing: 4,
    marginTop: 18,
  },
  splashSub: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    letterSpacing: 2.2,
    marginTop: 6,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  tabIconWrap: {
    width: 46,
    height: 28,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: 0.2,
  },
  tabBadge: {
    position: 'absolute',
    top: -3,
    right: 6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeText: {
    fontFamily: fonts.bold,
    fontSize: 9,
    color: '#1A1205',
    lineHeight: 11,
  },
});
