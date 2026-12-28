import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconName } from './Icon';
import { fonts, fontSize, radius } from '../theme';
import { useTheme } from '../state/ThemeProvider';

/* ────────────────────────────── Layout ────────────────────────────── */

interface ScreenProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  scroll?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  keyboardShouldPersistTaps?: 'handled' | 'always' | 'never';
  testID?: string;
}

export function Screen({
  children,
  style,
  padded = true,
  scroll = false,
  contentContainerStyle,
  keyboardShouldPersistTaps = 'handled',
  testID,
}: ScreenProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const base: ViewStyle = {
    flex: 1,
    backgroundColor: colors.bg,
    paddingTop: insets.top,
  };
  if (scroll) {
    return (
      <View style={[base, style]} testID={testID}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[
            { paddingHorizontal: padded ? 20 : 0, paddingBottom: insets.bottom + 32 },
            contentContainerStyle,
          ]}
          keyboardShouldPersistTaps={keyboardShouldPersistTaps}
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </View>
    );
  }
  return (
    <View style={[base, padded && { paddingHorizontal: 20 }, style]} testID={testID}>
      {children}
    </View>
  );
}

interface HeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}

export function Header({ title, subtitle, onBack, right }: HeaderProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [
            styles.headerBack,
            { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Icon name="chevronLeft" size={20} color={colors.text} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 21, color: colors.text }} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </View>
  );
}

/* ────────────────────────────── Surfaces ────────────────────────────── */

interface CardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padded?: boolean;
  tone?: 'default' | 'accent' | 'danger' | 'flat';
  testID?: string;
}

export function Card({ children, style, onPress, padded = true, tone = 'default', testID }: CardProps) {
  const { colors } = useTheme();
  const bg =
    tone === 'accent'
      ? colors.accentSoft
      : tone === 'danger'
        ? colors.dangerSoft
        : tone === 'flat'
          ? 'transparent'
          : colors.surface;
  const border =
    tone === 'accent'
      ? colors.accentBorder
      : tone === 'danger'
        ? colors.danger
        : tone === 'flat'
          ? 'transparent'
          : colors.border;
  const base: ViewStyle = {
    backgroundColor: bg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: border,
    padding: padded ? 16 : 0,
  };
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        testID={testID}
        style={({ pressed }) => [base, style, pressed && { opacity: 0.82 }]}
      >
        {children}
      </Pressable>
    );
  }
  return (
    <View style={[base, style]} testID={testID}>
      {children}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }, style]} />;
}

/* ────────────────────────────── Buttons ────────────────────────────── */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  fullWidth?: boolean;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon,
  iconRight,
  loading = false,
  disabled = false,
  style,
  testID,
  fullWidth = true,
}: ButtonProps) {
  const { colors } = useTheme();
  const height = size === 'lg' ? 54 : size === 'md' ? 46 : 38;
  const textSize = size === 'lg' ? 16 : size === 'md' ? 14.5 : 13;

  let bg: string = colors.accent;
  let fg: string = colors.accentText;
  let borderColor = 'transparent';
  if (variant === 'secondary') {
    bg = colors.surfaceAlt;
    fg = colors.text;
    borderColor = colors.border;
  } else if (variant === 'ghost') {
    bg = 'transparent';
    fg = colors.accent;
  } else if (variant === 'outline') {
    bg = 'transparent';
    fg = colors.text;
    borderColor = colors.borderStrong;
  } else if (variant === 'danger') {
    bg = colors.dangerSoft;
    fg = colors.danger;
    borderColor = colors.danger;
  }

  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        {
          height,
          borderRadius: radius.lg,
          backgroundColor: bg,
          borderWidth: 1,
          borderColor,
          paddingHorizontal: 18,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          opacity: isDisabled ? 0.45 : pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={18} color={fg} strokeWidth={2} /> : null}
          <Text
            style={{
              fontFamily: fonts.semibold,
              fontSize: textSize,
              color: fg,
              marginLeft: icon ? 8 : 0,
              letterSpacing: 0.2,
            }}
          >
            {title}
          </Text>
          {iconRight ? (
            <View style={{ marginLeft: 6 }}>
              <Icon name={iconRight} size={18} color={fg} strokeWidth={2} />
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

interface IconButtonProps {
  icon: IconName;
  onPress: () => void;
  size?: number;
  iconSize?: number;
  tone?: 'surface' | 'accent' | 'ghost';
  color?: string;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
}

export function IconButton({
  icon,
  onPress,
  size = 40,
  iconSize = 19,
  tone = 'surface',
  color,
  accessibilityLabel,
  disabled,
  testID,
}: IconButtonProps) {
  const { colors } = useTheme();
  const bg = tone === 'accent' ? colors.accent : tone === 'ghost' ? 'transparent' : colors.surface;
  const fg = color ?? (tone === 'accent' ? colors.accentText : colors.text);
  const border = tone === 'surface' ? colors.border : 'transparent';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg,
        borderWidth: 1,
        borderColor: border,
        opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <Icon name={icon} size={iconSize} color={fg} />
    </Pressable>
  );
}

/* ────────────────────────────── Text bits ────────────────────────────── */

type PillTone = 'neutral' | 'gold' | 'success' | 'danger' | 'warning' | 'info' | 'testnet';

export function Pill({
  label,
  tone = 'neutral',
  icon,
  style,
}: {
  label: string;
  tone?: PillTone;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const map: Record<PillTone, { fg: string; bg: string }> = {
    neutral: { fg: colors.textSecondary, bg: colors.surfaceAlt },
    gold: { fg: colors.accent, bg: colors.accentSoft },
    success: { fg: colors.success, bg: colors.successSoft },
    danger: { fg: colors.danger, bg: colors.dangerSoft },
    warning: { fg: colors.warning, bg: colors.warningSoft },
    info: { fg: colors.info, bg: colors.infoSoft },
    testnet: { fg: colors.testnet, bg: colors.testnetSoft },
  };
  const { fg, bg } = map[tone];
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: bg,
          paddingHorizontal: 9,
          paddingVertical: 4,
          borderRadius: radius.pill,
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      {icon ? (
        <View style={{ marginRight: 4 }}>
          <Icon name={icon} size={11} color={fg} strokeWidth={2.2} />
        </View>
      ) : null}
      <Text style={{ fontFamily: fonts.semibold, fontSize: 10.5, color: fg, letterSpacing: 0.4 }}>
        {label}
      </Text>
    </View>
  );
}

export function SectionTitle({
  title,
  right,
  style,
}: {
  title: string;
  right?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, marginTop: 22 },
        style,
      ]}
    >
      <Text
        style={{
          fontFamily: fonts.semibold,
          fontSize: 11.5,
          letterSpacing: 1.3,
          color: colors.textMuted,
          textTransform: 'uppercase',
        }}
      >
        {title}
      </Text>
      {right}
    </View>
  );
}

export function Note({
  children,
  tone = 'info',
  icon = 'info',
  style,
}: {
  children: React.ReactNode;
  tone?: 'info' | 'warning' | 'danger' | 'success' | 'neutral';
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const map = {
    info: { fg: colors.info, bg: colors.infoSoft },
    warning: { fg: colors.warning, bg: colors.warningSoft },
    danger: { fg: colors.danger, bg: colors.dangerSoft },
    success: { fg: colors.success, bg: colors.successSoft },
    neutral: { fg: colors.textSecondary, bg: colors.surfaceAlt },
  } as const;
  const { fg, bg } = map[tone];
  return (
    <View style={[{ flexDirection: 'row', backgroundColor: bg, borderRadius: radius.lg, padding: 12 }, style]}>
      <View style={{ marginTop: 1 }}>
        <Icon name={icon} size={16} color={fg} />
      </View>
      <View style={{ flex: 1, marginLeft: 9 }}>
        {typeof children === 'string' ? (
          <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18.5, color: fg }}>{children}</Text>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

export function KeyValueRow({
  label,
  value,
  valueColor,
  mono,
  bold,
  style,
}: {
  label: string;
  value: string;
  valueColor?: string;
  mono?: boolean;
  bold?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <View style={[{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 7, gap: 16 }, style]}>
      <Text style={{ fontFamily: fonts.regular, fontSize: 13.5, color: colors.textMuted, flexShrink: 0 }}>{label}</Text>
      <Text
        selectable
        style={{
          fontFamily: mono ? fonts.medium : bold ? fonts.semibold : fonts.medium,
          fontSize: 13.5,
          color: valueColor ?? colors.text,
          flex: 1,
          textAlign: 'right',
        }}
      >
        {value}
      </Text>
    </View>
  );
}

/* ────────────────────────────── Inputs ────────────────────────────── */

interface InputProps extends TextInputProps {
  label?: string;
  error?: string | null;
  right?: React.ReactNode;
  hint?: string;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
}

export function Input({
  label,
  error,
  right,
  hint,
  containerStyle,
  inputStyle,
  multiline,
  style,
  ...rest
}: InputProps) {
  const { colors } = useTheme();
  return (
    <View style={containerStyle}>
      {label ? (
        <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSecondary, marginBottom: 7, marginLeft: 2 }}>
          {label}
        </Text>
      ) : null}
      <View
        style={{
          backgroundColor: colors.inputBg,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: error ? colors.danger : colors.border,
          minHeight: multiline ? 110 : 52,
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          paddingRight: right ? 8 : 0,
        }}
      >
        <TextInput
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          multiline={multiline}
          {...rest}
          style={[
            {
              flex: 1,
              color: colors.text,
              fontFamily: fonts.regular,
              fontSize: 15,
              paddingHorizontal: 14,
              paddingVertical: 14,
              minHeight: multiline ? 110 : 52,
              textAlignVertical: multiline ? 'top' : 'center',
            },
            multiline && { paddingTop: 14 },
            inputStyle,
            style,
          ]}
        />
        {right ? <View style={{ alignSelf: multiline ? 'flex-start' : 'center', marginTop: multiline ? 6 : 0 }}>{right}</View> : null}
      </View>
      {error ? (
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.danger, marginTop: 6, marginLeft: 2 }}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 6, marginLeft: 2 }}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function ToggleRow({
  title,
  subtitle,
  value,
  onValueChange,
  tone,
  testID,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  tone?: string;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={{ fontFamily: fonts.medium, fontSize: 14.5, color: tone ?? colors.text }}>{title}</Text>
        {subtitle ? (
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3, lineHeight: 17 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Switch
        testID={testID}
        accessibilityLabel={title}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.surfaceHigh, true: colors.accent }}
        thumbColor={colors.dark ? '#FFFFFF' : '#FFFFFF'}
      />
    </View>
  );
}

export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  tone,
  testID,
  last,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  tone?: string;
  testID?: string;
  last?: boolean;
}) {
  const { colors } = useTheme();
  const content = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
      }}
    >
      {icon ? (
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 12,
            backgroundColor: colors.surfaceAlt,
            alignItems: 'center',
            justifyContent: 'center',
            marginRight: 12,
          }}
        >
          <Icon name={icon} size={18} color={tone ?? colors.accent} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.medium, fontSize: 14.5, color: tone ?? colors.text }}>{title}</Text>
        {subtitle ? (
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? (
        <View style={{ marginLeft: 10 }}>{right}</View>
      ) : onPress ? (
        <Icon name="chevronRight" size={18} color={colors.textMuted} />
      ) : null}
    </View>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} testID={testID} style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}>
        {content}
      </Pressable>
    );
  }
  return <View testID={testID}>{content}</View>;
}

/* ────────────────────────────── Feedback states ────────────────────────────── */

export function Spinner({ size = 'small', color }: { size?: 'small' | 'large'; color?: string }) {
  const { colors } = useTheme();
  return <ActivityIndicator size={size} color={color ?? colors.accent} />;
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 44 }}>
      <ActivityIndicator size="large" color={colors.accent} />
      <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, marginTop: 14 }}>{label}</Text>
    </View>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Try again',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 30, paddingHorizontal: 12 }}>
      <View
        style={{
          width: 52,
          height: 52,
          borderRadius: 26,
          backgroundColor: colors.dangerSoft,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 14,
        }}
      >
        <Icon name="warning" size={24} color={colors.danger} />
      </View>
      <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.text, textAlign: 'center' }}>{title}</Text>
      <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 19 }}>
        {message}
      </Text>
      {onRetry ? (
        <Button title={retryLabel} onPress={onRetry} variant="secondary" size="md" icon="refresh" style={{ marginTop: 18, alignSelf: 'center' }} fullWidth={false} />
      ) : null}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: IconName;
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 36, paddingHorizontal: 16 }}>
      <View
        style={{
          width: 62,
          height: 62,
          borderRadius: 22,
          backgroundColor: colors.surfaceAlt,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 16,
        }}
      >
        <Icon name={icon} size={28} color={colors.textMuted} />
      </View>
      <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.text, textAlign: 'center' }}>{title}</Text>
      <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 19, maxWidth: 300 }}>
        {message}
      </Text>
      {action ? <View style={{ marginTop: 18 }}>{action}</View> : null}
    </View>
  );
}

/* ────────────────────────────── Bottom sheet ────────────────────────────── */

interface SheetModalProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testID?: string;
}

export function SheetModal({ visible, onClose, title, children, footer, testID }: SheetModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} onPress={onClose} accessibilityLabel="Close sheet" />
          <View
            testID={testID}
            style={{
              backgroundColor: colors.bgElevated,
              borderTopLeftRadius: radius.xxl,
              borderTopRightRadius: radius.xxl,
              borderWidth: 1,
              borderColor: colors.border,
              borderBottomWidth: 0,
              maxHeight: '90%',
              paddingBottom: insets.bottom + 14,
            }}
          >
            <View style={{ alignItems: 'center', paddingTop: 10 }}>
              <View style={{ width: 38, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong }} />
            </View>
            {title ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 6 }}>
                <Text style={{ flex: 1, fontFamily: fonts.display, fontSize: 19, color: colors.text }}>{title}</Text>
                <IconButton icon="close" onPress={onClose} size={34} iconSize={16} tone="ghost" accessibilityLabel="Close" />
              </View>
            ) : null}
            <ScrollView
              style={{ flexGrow: 0 }}
              contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 6 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
            {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 10 }}>{footer}</View> : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 10,
    paddingBottom: 14,
    minHeight: 58,
  },
  headerBack: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

export const textStyles = StyleSheet.create({
  display: { fontFamily: fonts.display, color: '#FFFFFF' },
  body: { fontFamily: fonts.regular, fontSize: fontSize.md },
  caption: { fontFamily: fonts.regular, fontSize: 12 },
}) as { display: TextStyle; body: TextStyle; caption: TextStyle };
