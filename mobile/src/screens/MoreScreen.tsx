import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth';
import { Button } from '../components';
import type { MoreStackParams } from '../nav-types';
import { colors, fonts, radius, spacing } from '../theme';

const ROLE_LABEL = { coordinator: 'Coordinator', staff: 'Invigilating staff' } as const;

export default function MoreScreen() {
  const { user, signOut } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<MoreStackParams, 'MoreHome'>>();
  if (!user) return null;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Account strip */}
      <SafeAreaView edges={['top']} style={{ backgroundColor: colors.navy }}>
        <View style={{ padding: spacing.xl }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 32, color: colors.onNavy, textTransform: 'uppercase' }}>
            {user.fullName}
          </Text>
          <View
            style={{
              alignSelf: 'flex-start',
              marginTop: spacing.sm,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.xs,
              borderRadius: radius.sm,
              backgroundColor: 'rgba(255, 255, 255, 0.16)',
            }}
          >
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13.5, color: colors.onNavy }}>{ROLE_LABEL[user.role]}</Text>
          </View>
        </View>
      </SafeAreaView>
      <View style={{ padding: spacing.xl }}>
        {user.role === 'coordinator' ? (
          <>
            <Button
              label="Duty allocation"
              onPress={() => navigation.navigate('DutyAllocation', { screen: 'AllocationRosterPicker' })}
            />
            <View style={{ height: spacing.lg }} />
          </>
        ) : null}
        <Button label="Sign out" tone="caution" onPress={signOut} />
      </View>
    </View>
  );
}
