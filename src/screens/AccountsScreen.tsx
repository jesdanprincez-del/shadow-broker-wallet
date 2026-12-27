import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTheme } from '../state/ThemeProvider';
import { useWallet, type AccountInfo } from '../state/WalletContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Header, Input, Note, Pill, Screen, SheetModal } from '../components/ui';
import { Icon } from '../components/Icon';
import { fonts, radius } from '../theme';
import { addressColor } from '../core/format';
import { shortAddress } from '../core/validation';

export function AccountsScreen() {
  const { colors } = useTheme();
  const wallet = useWallet();
  const nav = useNavigation();
  const { showToast } = useToast();

  const [editing, setEditing] = useState<AccountInfo | null>(null);
  const [labelText, setLabelText] = useState('');
  const [labelError, setLabelError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);

  const openEdit = (acc: AccountInfo) => {
    setEditing(acc);
    setLabelText(acc.label);
    setLabelError(null);
  };

  const saveLabel = async () => {
    if (!editing || saving) {
      return;
    }
    const clean = labelText.trim();
    if (!clean) {
      setLabelError('Enter a label');
      return;
    }
    setSaving(true);
    try {
      await wallet.renameAccount(editing.index, clean);
      setEditing(null);
      showToast('Account label updated', 'success');
    } catch (e) {
      setLabelError((e as Error)?.message || 'Could not rename the account');
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    if (adding) {
      return;
    }
    setAdding(true);
    try {
      const acc = await wallet.addAccount();
      showToast(`${acc.label} added · ${shortAddress(acc.address, 5)}`, 'success');
    } catch (e) {
      showToast((e as Error)?.message || 'Could not add an account', 'danger');
    } finally {
      setAdding(false);
    }
  };

  return (
    <Screen scroll>
      <Header title="Accounts" subtitle={`${wallet.accounts.length} derived from your recovery phrase`} onBack={nav.pop} />

      <Note tone="info" icon="info">
        Account labels are local nicknames stored only in this device&apos;s encrypted vault. Renaming an account never changes its address, its keys or its balances. Every account is derived from the same recovery phrase at m/44&apos;/60&apos;/0&apos;/0/index.
      </Note>

      <View style={{ height: 16 }} />

      {wallet.accounts.map(acc => {
        const active = acc.index === wallet.activeIndex;
        return (
          <Card key={acc.index} style={{ marginBottom: 10, borderColor: active ? colors.accent : colors.border }} testID={`account-card-${acc.index}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={[styles.avatar, { backgroundColor: addressColor(acc.address) }]}>
                <Text style={styles.avatarText}>{acc.label.trim().slice(0, 2).toUpperCase() || 'A'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 15.5, color: colors.text, flexShrink: 1 }} numberOfLines={1}>
                    {acc.label}
                  </Text>
                  {active ? <Pill label="ACTIVE" tone="gold" /> : null}
                </View>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3 }}>
                  Account index {acc.index} · m/44&apos;/60&apos;/0&apos;/0/{acc.index}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={() => {
                Clipboard.setString(acc.address);
                showToast('Address copied to clipboard', 'success');
              }}
              style={[styles.addressBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
            >
              <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.text }} numberOfLines={1} ellipsizeMode="middle">
                {acc.address}
              </Text>
              <Icon name="copy" size={15} color={colors.accent} />
            </Pressable>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              {!active ? (
                <Button
                  title="Use account"
                  icon="check"
                  size="sm"
                  variant="secondary"
                  style={{ flex: 1 }}
                  onPress={async () => {
                    await wallet.selectAccount(acc.index);
                    showToast(`Switched to ${acc.label}`, 'success');
                  }}
                  testID={`use-account-${acc.index}`}
                />
              ) : null}
              <Button
                title="Rename label"
                icon="edit"
                size="sm"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => openEdit(acc)}
                testID={`rename-account-${acc.index}`}
              />
            </View>
          </Card>
        );
      })}

      <View style={{ height: 6 }} />
      <Button
        title={adding ? 'Deriving next account…' : 'Add new account'}
        icon="plus"
        onPress={add}
        loading={adding}
        testID="accounts-add"
      />
      <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 10, lineHeight: 18 }}>
        A new account is the next unused index of the same recovery phrase. You can restore all accounts anywhere with that phrase — labels stay on this device only.
      </Text>

      <SheetModal
        visible={editing != null}
        onClose={() => !saving && setEditing(null)}
        title="Rename account label"
        testID="rename-sheet"
        footer={<Button title="Save label" onPress={saveLabel} loading={saving} testID="save-account-label" />}
      >
        <Input
          label="Account label"
          value={labelText}
          onChangeText={t => {
            setLabelText(t);
            setLabelError(null);
          }}
          maxLength={32}
          placeholder="e.g. Trading, Savings, Testnet"
          error={labelError}
          hint="Up to 32 characters. Local display name only."
          autoFocus
          testID="account-label-input"
        />
        {editing ? (
          <View style={[styles.addressBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, marginTop: 14 }]}>
            <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSecondary }} numberOfLines={1} ellipsizeMode="middle">
              {editing.address}
            </Text>
          </View>
        ) : null}
        <View style={{ marginTop: 12 }}>
          <Note tone="info" icon="info">
            Changing the label does not change the account address. The address stays {editing ? shortAddress(editing.address, 6) : ''} and still derives from m/44&apos;/60&apos;/0&apos;/0/{editing?.index ?? 0}. Always check the address before receiving or sending funds.
          </Note>
        </View>
      </SheetModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.bold, fontSize: 14, color: '#0B111B' },
  addressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 12,
  },
});
