import React, { useMemo, useState } from 'react';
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
import { validatePrivateKey } from '../core/wallet';

export function AccountsScreen({ params }: { params?: Record<string, unknown> }) {
  const { colors } = useTheme();
  const wallet = useWallet();
  const nav = useNavigation();
  const { showToast } = useToast();

  const [editing, setEditing] = useState<AccountInfo | null>(null);
  const [labelText, setLabelText] = useState('');
  const [labelError, setLabelError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);

  const [importOpen, setImportOpen] = useState(params?.importPrivateKey === true);
  const [keyText, setKeyText] = useState('');
  const [keyLabel, setKeyLabel] = useState('');
  const [keyVisible, setKeyVisible] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const keyCheck = useMemo(() => (keyText.trim() ? validatePrivateKey(keyText) : null), [keyText]);
  const keyFormatError =
    keyText.trim() && keyCheck && !keyCheck.valid ? keyCheck.error ?? 'Invalid private key' : null;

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
      await wallet.renameAccount(editing.id, clean);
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

  const openImport = () => {
    setKeyText('');
    setKeyLabel('');
    setKeyError(null);
    setKeyVisible(false);
    setImportOpen(true);
  };

  const closeImport = () => {
    if (importing) {
      return;
    }
    setImportOpen(false);
    setKeyText('');
    setKeyLabel('');
    setKeyError(null);
    setKeyVisible(false);
  };

  const doImportKey = async () => {
    if (importing) {
      return;
    }
    const check = validatePrivateKey(keyText);
    if (!check.valid) {
      setKeyError(check.error ?? 'Enter a valid private key');
      return;
    }
    setImporting(true);
    setKeyError(null);
    try {
      const acc = await wallet.importPrivateKey(keyText, keyLabel);
      setImportOpen(false);
      setKeyText('');
      setKeyLabel('');
      setKeyVisible(false);
      showToast(`${acc.label} imported · ${shortAddress(acc.address, 5)}`, 'success');
    } catch (e) {
      setKeyVisible(false);
      setKeyError((e as Error)?.message || 'Could not import this private key');
    } finally {
      setImporting(false);
    }
  };

  const accountCount = wallet.accounts.length;

  return (
    <Screen scroll>
      <Header title="Accounts" subtitle={`${accountCount} ${accountCount === 1 ? 'account' : 'accounts'}`} onBack={nav.pop} />

      <Note tone="info" icon="info">
        Account labels are local nicknames stored only in this device&apos;s encrypted vault. Renaming an account never changes its address, its keys or its balances.{' '}
        {wallet.hasRecoveryPhrase
          ? 'HD accounts are derived from your recovery phrase at m/44\'/60\'/0\'/0/index. Imported accounts are controlled by their own private key and are NOT backed up by your recovery phrase.'
          : 'This wallet contains imported private keys only. There is no recovery phrase — back up every private key offline.'}
      </Note>

      <View style={{ height: 16 }} />

      {wallet.accounts.map(acc => {
        const active = acc.id === wallet.activeAccountId;
        const imported = acc.kind === 'privateKey';
        return (
          <Card key={acc.id} style={{ marginBottom: 10, borderColor: active ? colors.accent : colors.border }} testID={`account-card-${acc.id}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={[styles.avatar, { backgroundColor: addressColor(acc.address) }]}>
                <Text style={styles.avatarText}>{acc.label.trim().slice(0, 2).toUpperCase() || 'A'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 15.5, color: colors.text, flexShrink: 1 }} numberOfLines={1}>
                    {acc.label}
                  </Text>
                  {active ? <Pill label="ACTIVE" tone="gold" /> : null}
                  {imported ? <Pill label="IMPORTED" tone="info" /> : null}
                </View>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3 }}>
                  {imported
                    ? 'Imported private key · not derived from a recovery phrase'
                    : `Account index ${acc.index} · m/44'/60'/0'/0/${acc.index}`}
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
                    await wallet.selectAccount(acc.id);
                    showToast(`Switched to ${acc.label}`, 'success');
                  }}
                  testID={`use-account-${acc.id}`}
                />
              ) : null}
              <Button
                title="Rename label"
                icon="edit"
                size="sm"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => openEdit(acc)}
                testID={`rename-account-${acc.id}`}
              />
            </View>
          </Card>
        );
      })}

      <View style={{ height: 6 }} />
      {wallet.hasRecoveryPhrase ? (
        <>
          <Button
            title={adding ? 'Deriving next account…' : 'Add new account'}
            icon="plus"
            onPress={add}
            loading={adding}
            testID="accounts-add"
          />
          <View style={{ height: 10 }} />
          <Button
            title="Import private key"
            icon="key"
            variant="secondary"
            onPress={openImport}
            testID="accounts-import-key"
          />
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 10, lineHeight: 18 }}>
            A new derived account is the next unused index of the same recovery phrase. Imported private keys are stored encrypted in this vault but are not part of your recovery phrase — back them up separately.
          </Text>
        </>
      ) : (
        <>
          <Button title="Import another private key" icon="key" onPress={openImport} testID="accounts-import-key" />
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 10, lineHeight: 18 }}>
            Each imported key is its own account, stored encrypted in this device&apos;s vault. There is no recovery phrase: if you lose this device or the vault, these accounts can only be restored from the private keys themselves.
          </Text>
        </>
      )}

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
            {editing?.kind === 'privateKey'
              ? `Changing the label does not change the account address. The address stays ${shortAddress(editing?.address ?? '', 6)} and is controlled by its imported private key, not by a recovery phrase. Always check the address before receiving or sending funds.`
              : `Changing the label does not change the account address. The address stays ${editing ? shortAddress(editing.address, 6) : ''} and still derives from m/44'/60'/0'/0/${editing?.index ?? 0}. Always check the address before receiving or sending funds.`}
          </Note>
        </View>
      </SheetModal>

      <SheetModal
        visible={importOpen}
        onClose={closeImport}
        title="Import private key"
        testID="import-private-key-sheet"
        footer={
          <>
            <Button
              title={importing ? 'Encrypting & importing…' : 'Import account'}
              icon="key"
              loading={importing}
              disabled={!keyText.trim() || !keyCheck?.valid}
              onPress={doImportKey}
              testID="confirm-import-private-key"
            />
            <Button title="Cancel" variant="ghost" size="md" onPress={closeImport} disabled={importing} style={{ marginTop: 6 }} />
          </>
        }
      >
        <Note tone="danger" icon="warning" style={{ marginBottom: 12 }}>
          A private key gives full control of its account. Never share it with anyone, and never type it into a website or chat. It is encrypted on this device and never sent to a server.
        </Note>
        <Input
          label="Private key"
          value={keyText}
          onChangeText={t => {
            setKeyText(t);
            setKeyError(null);
          }}
          placeholder="0x… or 64 hex characters"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          secureTextEntry={!keyVisible}
          error={keyFormatError ?? keyError}
          hint={
            keyText.trim()
              ? keyCheck?.valid
                ? 'Valid private key format — check the address below.'
                : '64 hexadecimal characters; a leading 0x is optional.'
              : '64 hexadecimal characters; a leading 0x is optional.'
          }
          inputStyle={{ fontFamily: fonts.medium, fontSize: 14 }}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable
                onPress={async () => {
                  try {
                    const text = await Clipboard.getString();
                    if (text) {
                      setKeyText(text.trim());
                      setKeyError(null);
                    }
                  } catch {
                    // clipboard unavailable
                  }
                }}
                style={{ paddingHorizontal: 8, paddingVertical: 11 }}
                accessibilityRole="button"
                accessibilityLabel="Paste private key"
              >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.accent }}>Paste</Text>
              </Pressable>
              <Pressable
                onPress={() => setKeyVisible(v => !v)}
                style={{ paddingHorizontal: 8, paddingVertical: 11 }}
                accessibilityRole="button"
                accessibilityLabel={keyVisible ? 'Hide private key' : 'Show private key'}
              >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textSecondary }}>{keyVisible ? 'Hide' : 'Show'}</Text>
              </Pressable>
            </View>
          }
        />
        {keyCheck?.valid && keyCheck.address ? (
          <Card tone="accent" style={{ marginTop: 12 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 11.5, color: colors.accent, letterSpacing: 0.6 }}>DERIVED ADDRESS</Text>
            <Text selectable style={{ fontFamily: fonts.medium, fontSize: 13.5, color: colors.text, marginTop: 6 }} testID="import-key-address">
              {keyCheck.address}
            </Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: 6, lineHeight: 17 }}>
              Check that this address matches the account you want to import before continuing.
            </Text>
          </Card>
        ) : null}
        <View style={{ height: 12 }} />
        <Input
          label="Account label (optional)"
          value={keyLabel}
          onChangeText={setKeyLabel}
          maxLength={32}
          placeholder="Imported Account 1"
          hint="Local nickname only. Up to 32 characters."
          testID="import-key-label"
        />
        <View style={{ marginTop: 12 }}>
          <Note tone="info" icon="lock">
            Imported keys are encrypted inside this device&apos;s vault with the same AES-256-GCM protection as a recovery phrase. They cannot be restored from a recovery phrase — keep an offline backup of each private key.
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
