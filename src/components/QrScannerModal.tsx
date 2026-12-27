import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Modal, PermissionsAndroid, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, CameraType } from 'react-native-camera-kit';
import { Button, IconButton } from './ui';
import { Icon } from './Icon';
import { fonts } from '../theme';
import { useTheme } from '../state/ThemeProvider';

interface QrScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onScanned: (value: string) => void;
  title?: string;
}

type PermissionState = 'checking' | 'granted' | 'denied' | 'blocked';

/**
 * Full-screen QR scanner. Requests the CAMERA runtime permission itself and
 * throttles duplicate reads; the caller validates and extracts addresses.
 */
export function QrScannerModal({ visible, onClose, onScanned, title = 'Scan QR code' }: QrScannerModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [permission, setPermission] = useState<PermissionState>('checking');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const handledRef = useRef(false);

  const requestPermission = useCallback(async () => {
    if (Platform.OS !== 'android') {
      setPermission('granted');
      return;
    }
    try {
      const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
      if (already) {
        setPermission('granted');
        return;
      }
      const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
        title: 'Camera access',
        message: 'Shadow Broker Wallet uses the camera only to scan wallet address QR codes.',
        buttonPositive: 'Allow',
        buttonNegative: 'Not now',
      });
      if (result === PermissionsAndroid.RESULTS.GRANTED) {
        setPermission('granted');
      } else if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        setPermission('blocked');
      } else {
        setPermission('denied');
      }
    } catch {
      setPermission('denied');
    }
  }, []);

  useEffect(() => {
    if (visible) {
      handledRef.current = false;
      setCameraError(null);
      setPermission('checking');
      requestPermission();
    }
  }, [visible, requestPermission]);

  const handleRead = useCallback(
    (event: { nativeEvent: { codeStringValue: string } }) => {
      if (handledRef.current) {
        return;
      }
      const value = event?.nativeEvent?.codeStringValue;
      if (!value) {
        return;
      }
      handledRef.current = true;
      onScanned(value);
    },
    [onScanned],
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { backgroundColor: '#000000', paddingTop: insets.top }]}>
        <View style={styles.topBar}>
          <IconButton icon="close" onPress={onClose} tone="ghost" color="#FFFFFF" accessibilityLabel="Close scanner" />
          <Text style={styles.title}>{title}</Text>
          <View style={{ width: 40 }} />
        </View>

        <View style={styles.cameraWrap}>
          {permission === 'granted' && !cameraError ? (
            <Camera
              style={StyleSheet.absoluteFill}
              cameraType={CameraType.Back}
              scanBarcode
              showFrame
              laserColor={colors.accent}
              frameColor="#FFFFFF"
              onReadCode={handleRead}
              onError={e => setCameraError(e?.nativeEvent?.errorMessage || 'Camera unavailable')}
            />
          ) : null}

          {permission !== 'granted' || cameraError ? (
            <View style={styles.fallback}>
              <View style={[styles.fallbackIcon, { backgroundColor: 'rgba(232,180,74,0.16)' }]}>
                <Icon name="scan" size={30} color={colors.accent} />
              </View>
              <Text style={styles.fallbackTitle}>
                {cameraError
                  ? 'Camera unavailable'
                  : permission === 'checking'
                    ? 'Starting camera…'
                    : permission === 'blocked'
                      ? 'Camera permission is blocked'
                      : 'Camera permission needed'}
              </Text>
              <Text style={styles.fallbackText}>
                {cameraError
                  ? cameraError
                  : permission === 'blocked'
                    ? 'Enable camera access for Shadow Broker Wallet in Android Settings, or paste the address manually.'
                    : permission === 'denied'
                      ? 'Allow camera access to scan a wallet QR code, or paste the address manually.'
                      : 'Waiting for camera permission…'}
              </Text>
              {permission === 'denied' ? (
                <Button title="Allow camera" icon="scan" size="md" onPress={requestPermission} style={{ marginTop: 16, alignSelf: 'center' }} fullWidth={false} />
              ) : null}
              {permission === 'blocked' ? (
                <Button
                  title="Open settings"
                  icon="external"
                  size="md"
                  variant="secondary"
                  onPress={() => Linking.openSettings().catch(() => undefined)}
                  style={{ marginTop: 16, alignSelf: 'center' }}
                  fullWidth={false}
                />
              ) : null}
            </View>
          ) : null}
        </View>

        <View style={{ paddingHorizontal: 24, paddingBottom: insets.bottom + 22, paddingTop: 18 }}>
          <Text style={styles.hint}>Point the camera at a wallet QR code. Only addresses on BNB Smart Chain are accepted.</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  title: { fontFamily: fonts.display, fontSize: 17, color: '#FFFFFF' },
  cameraWrap: { flex: 1, overflow: 'hidden', backgroundColor: '#05070A' },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34 },
  fallbackIcon: { width: 68, height: 68, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  fallbackTitle: { fontFamily: fonts.semibold, fontSize: 17, color: '#FFFFFF', textAlign: 'center' },
  fallbackText: { fontFamily: fonts.regular, fontSize: 13.5, color: '#9AA8BC', textAlign: 'center', marginTop: 8, lineHeight: 20 },
  hint: { fontFamily: fonts.regular, fontSize: 13, color: '#C7D2E2', textAlign: 'center', lineHeight: 19 },
});
