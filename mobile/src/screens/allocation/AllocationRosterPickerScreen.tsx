import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { makeAllocationApi } from '../../api/allocation';
import { useAuth } from '../../auth';
import { EmptyState, PageHeader } from '../../components';
import { useLoad } from '../../hooks';
import type { AllocationStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, radius, spacing, type } from '../../theme';
import { Chip, ErrorBanner, ListRow, Reveal } from '../../ui';

type Props = NativeStackScreenProps<AllocationStackParams, 'AllocationRosterPicker'>;

function CoordinatorRosterPicker({ navigation }: Props) {
  const { token } = useAuth();
  const api = useMemo(() => makeAllocationApi(token), [token]);
  const { data, error, loading, reload } = useLoad(() => api.listRosters(), [api]);

  return (
    <Page root loading={loading}>
      <PageHeader
        crumbs={['Coordinator', 'Duty allocation']}
        title="Duty allocation"
        lead="Choose a roster to view its allocation."
      />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {data && data.length === 0 ? (
        <EmptyState title="No rosters yet" hint="Create a roster before allocating duties." />
      ) : null}
      {data && data.length > 0 ? (
        <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' }}>
          {data.map((roster, index) => (
            <Reveal key={roster.id} index={index}>
              <ListRow
                last={index === data.length - 1}
                onPress={() => navigation.navigate('AllocationHome', { rosterId: roster.id })}
                label={`${roster.name}, ${roster.status}, ${roster.version === null ? 'no published version' : `version ${roster.version}`}`}
              >
                <View style={{ flex: 1 }}>
                  <Text style={type.label}>{roster.name}</Text>
                  <Text style={[type.caption, { marginTop: spacing.xs }]}>
                    {roster.version === null ? 'No published version' : `Version ${roster.version}`}
                  </Text>
                </View>
                <Chip label={roster.status === 'draft' ? 'Draft' : 'Published'} tone={roster.status === 'draft' ? 'outline' : 'solid'} />
              </ListRow>
            </Reveal>
          ))}
        </View>
      ) : null}
    </Page>
  );
}

export default function AllocationRosterPickerScreen(props: Props) {
  const { user } = useAuth();
  if (!user || user.role !== 'coordinator') {
    return (
      <Page root>
        <ErrorBanner message="This screen is only available to coordinators." />
      </Page>
    );
  }
  return <CoordinatorRosterPicker {...props} />;
}
