import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LoadingLine } from './ui';
import { colors, spacing } from './theme';

// A scrolling screen. `root` is for the first screen of a tab, which has no app bar of its own.
export function Page({ children, loading, root }: { children: ReactNode; loading?: boolean; root?: boolean }) {
  const body = (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <LoadingLine show={!!loading} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.xl, paddingBottom: 56 }}>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
  if (!root) return <View style={{ flex: 1, backgroundColor: colors.bg }}>{body}</View>;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      {body}
    </SafeAreaView>
  );
}
