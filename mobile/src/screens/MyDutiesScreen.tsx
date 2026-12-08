import { Text, View } from 'react-native';
import { useApi } from '../auth';
import { EmptyState, PageHeader } from '../components';
import { dutyWord } from '../format';
import { useLoad } from '../hooks';
import { Page } from '../page';
import { colors, fonts, radius, spacing, type } from '../theme';
import { Card, ErrorBanner, GroupHeader, ListRow } from '../ui';
import { gapLabel } from './staff/StaffDetailScreen';

// The staff member's own page. Published duties appear here once rosters exist (a later step).
export default function MyDutiesScreen() {
  const api = useApi();
  const { data, error, loading, reload } = useLoad(async () => {
    const staff = await api.myStaff();
    return { staff, gaps: await api.gaps(staff.id) };
  }, [api]);

  return (
    <Page root loading={loading}>
      <PageHeader crumbs={['Staff', 'My duties']} title="My duties" />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      <EmptyState title="No duties yet" hint="Your duties show here once the coordinator publishes a roster." />

      {data ? (
        <>
          <GroupHeader title="My limits" />
          <View style={{ height: spacing.sm }} />
          <Card>
            <Text style={type.caption}>Maximum duties</Text>
            <Text style={type.metric}>{dutyWord(data.staff.maxDuties)}</Text>
            <Text style={[type.caption, { marginTop: spacing.sm }]}>{data.staff.maxHours === null ? 'No limit on hours' : `Up to ${data.staff.maxHours} hours`}</Text>
          </Card>

          <GroupHeader title="Times I am unavailable" detail={String(data.gaps.length)} />
          <View style={{ height: spacing.sm }} />
          {data.gaps.length === 0 ? (
            <Text style={type.caption}>None. The coordinator sets these for you.</Text>
          ) : (
            <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' }}>
              {data.gaps.map((g, i) => {
                const { when, what } = gapLabel(g);
                return (
                  <ListRow key={g.id} last={i === data.gaps.length - 1}>
                    <View style={{ flex: 1 }}>
                      <Text style={[type.body, { fontFamily: fonts.sansSemiBold }]}>{when}</Text>
                      <Text style={type.caption}>{what}</Text>
                    </View>
                  </ListRow>
                );
              })}
            </View>
          )}
        </>
      ) : null}
    </Page>
  );
}
