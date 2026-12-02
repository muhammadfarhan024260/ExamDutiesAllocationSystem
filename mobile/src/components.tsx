import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, control, radius, spacing, type } from './theme';

// Forward action is solid navy. A caution action is a red outline that turns solid red when pressed.
export function Button({
  label,
  onPress,
  tone = 'forward',
  disabled,
}: {
  label: string;
  onPress: () => void;
  tone?: 'forward' | 'caution';
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        tone === 'forward'
          ? { backgroundColor: pressed ? colors.navy2 : colors.navy, borderColor: pressed ? colors.navy2 : colors.navy }
          : { backgroundColor: pressed ? colors.danger : 'transparent', borderColor: colors.danger },
        disabled && { opacity: 0.45 },
      ]}
    >
      {({ pressed }) => (
        <Text
          style={[
            styles.buttonText,
            { color: tone === 'forward' ? colors.onNavy : pressed ? colors.onNavy : colors.danger },
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function TextField({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: spacing.lg }}>
      <Text style={[type.label, { marginBottom: spacing.xs + 2 }]}>{label}</Text>
      <View style={focused ? styles.ring : styles.ringOff}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.placeholder}
          {...props}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={[styles.input, focused && { borderColor: colors.navy }]}
        />
      </View>
      {error ? <Text style={[type.caption, { color: colors.danger, marginTop: spacing.xs }]}>{error}</Text> : null}
    </View>
  );
}

// Page header: breadcrumb, one page title, one short lead line.
export function PageHeader({ crumbs, title, lead }: { crumbs: string[]; title: string; lead?: string }) {
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <Text style={type.caption}>{crumbs.join(' · ')}</Text>
      <Text accessibilityRole="header" style={[type.title, { marginTop: spacing.xs }]}>
        {title}
      </Text>
      {lead ? <Text style={[type.caption, { marginTop: spacing.sm, fontSize: 15 }]}>{lead}</Text> : null}
    </View>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1, padding: spacing.xl }}>{children}</View>
    </SafeAreaView>
  );
}

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <View style={styles.empty}>
      <Text style={[type.h3, { textAlign: 'center' }]}>{title}</Text>
      <Text style={[type.caption, { textAlign: 'center', marginTop: spacing.xs }]}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: control.minHeight,
    borderRadius: radius.md,
    borderWidth: control.borderWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  buttonText: { fontFamily: 'Geist_600SemiBold', fontSize: 16 },
  input: {
    minHeight: control.minHeight,
    backgroundColor: colors.surface,
    borderWidth: control.borderWidth,
    borderColor: colors.inputBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md + 2,
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    color: colors.ink,
  },
  ring: { borderRadius: radius.md + 3, borderWidth: 3, borderColor: colors.ring, margin: -3 },
  ringOff: { borderRadius: radius.md + 3, borderWidth: 3, borderColor: 'transparent', margin: -3 },
  empty: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#A4A9C9',
    borderRadius: radius.lg,
    padding: spacing.xxl,
    alignItems: 'center',
  },
});
