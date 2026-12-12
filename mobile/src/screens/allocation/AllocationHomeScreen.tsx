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
import { Card, Chip, ErrorBanner } from '../../ui';

type Props = NativeStackScreenProps<AllocationStackParams, 'AllocationHome'>;

function CoordinatorAllocationHome({ navigation, route }: Props) {
  const { token } = useAuth();
  const api = useMemo(() => makeAllocationApi(token), [token]);
  const { rosterId } = route.params;
  const { data, error, loading, reload } = useLoad(() => api.getRoster(rosterId), [api, rosterId]);

  return (
    <Page loading={loading}>
      <PageHeader
        crumbs={['Coordinator', 'Duty allocation']}
        title="Roster overview"
        lead={data ? `${data.status === 'draft' ? 'Draft' : 'Published'} roster` : undefined}
      />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
              <Text style={[type.h2, { flex: 1 }]}>{data.name}</Text>
              <Chip label={data.status === 'draft' ? 'Draft' : 'Published'} tone={data.status === 'draft' ? 'outline' : 'solid'} />
            </View>
            <Text style={[type.caption, { marginTop: spacing.md }]}>
              {data.version === null ? 'No published version' : `Version ${data.version}`}
            </Text>
            <View style={{ flexDirection: 'row', gap: spacing.xl, marginTop: spacing.lg }}>
              <View>
                <Text style={type.caption}>Seats</Text>
                <Text style={[type.metric, { fontSize: 32, lineHeight: 36 }]}>{data.seats.length}</Text>
              </View>
              <View>
                <Text style={type.caption}>Vacancies</Text>
                <Text style={[type.metric, { fontSize: 32, lineHeight: 36 }]}>{data.vacancies}</Text>
              </View>
            </View>
            {data.vacancies > 0 ? (
              <View
                style={{
                  marginTop: spacing.lg,
                  padding: spacing.md,
                  borderWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: colors.danger,
                  borderRadius: radius.md,
                }}
              >
                <Text style={[type.label, { color: colors.danger }]}>Vacant</Text>
                <Text style={[type.caption, { color: colors.danger, marginTop: spacing.xs }]}>
                  {data.vacancies} {data.vacancies === 1 ? 'duty needs' : 'duties need'} an invigilator.
                </Text>
              </View>
            ) : null}
          </Card>
          {data.status === 'published' ? (
            <Card style={{ marginTop: spacing.lg }}>
              <Text style={type.caption}>Generate and compare, and What-if simulation, are for draft rosters only.</Text>
            </Card>
          ) : null}
          <Text style={[type.h3, { marginTop: spacing.xl, marginBottom: spacing.md }]}>Allocation tools</Text>
          {data.status === 'draft' ? (
            <Card
              onPress={() => navigation.navigate('GenerateCompare', { rosterId: data.id })}
              style={{ marginBottom: spacing.md }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
                <Text style={[type.label, { flex: 1 }]}>Generate and compare</Text>
                <Chip label="Open" tone="outline" />
              </View>
            </Card>
          ) : (
            <DisabledActionCard title="Generate and compare" draftOnly />
          )}
          {data.status === 'draft' ? (
            <Card
              onPress={() => navigation.navigate('WhatIf', { rosterId: data.id })}
              style={{ marginBottom: spacing.md }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
                <Text style={[type.label, { flex: 1 }]}>What-if simulation</Text>
                <Chip label="Open" tone="outline" />
              </View>
            </Card>
          ) : (
            <DisabledActionCard title="What-if simulation" draftOnly />
          )}
          <Card
            onPress={() => navigation.navigate('Replacement', { rosterId: data.id })}
            style={{ marginBottom: spacing.md }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
              <Text style={[type.label, { flex: 1 }]}>Find best replacement</Text>
              <Chip label="Open" tone="outline" />
            </View>
          </Card>
        </>
      ) : null}
      {!data && !error && !loading ? <EmptyState title="Roster unavailable" hint="Try opening the roster again." /> : null}
    </Page>
  );
}

function DisabledActionCard({ title, draftOnly = false }: { title: string; draftOnly?: boolean }) {
  return (
    <Card style={{ marginBottom: spacing.md, opacity: 0.45 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
        <Text style={[type.label, { flex: 1 }]}>{title}</Text>
      </View>
      {draftOnly ? <Text style={[type.caption, { marginTop: spacing.sm }]}>Draft rosters only</Text> : null}
    </Card>
  );
}

export default function AllocationHomeScreen(props: Props) {
  const { user } = useAuth();
  if (!user || user.role !== 'coordinator') {
    return (
      <Page>
        <ErrorBanner message="This screen is only available to coordinators." />
      </Page>
    );
  }
  return <CoordinatorAllocationHome {...props} />;
}
