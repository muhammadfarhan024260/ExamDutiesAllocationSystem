import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import type { Session } from '../../api';
import { useApi } from '../../auth';
import { Button, EmptyState, PageHeader } from '../../components';
import { longDate } from '../../format';
import { useLoad } from '../../hooks';
import type { SessionStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, fonts, radius, spacing, type } from '../../theme';
import { Card, ErrorBanner, GroupHeader, ListRow, Reveal } from '../../ui';

export default function SessionListScreen({ navigation }: NativeStackScreenProps<SessionStackParams, 'SessionList'>) {
  const api = useApi();
  const { data, error, loading, reload } = useLoad(async () => ({ sessions: await api.sessions(), rooms: await api.rooms() }), [api]);

  const days = useMemo(() => {
    const byDate = new Map<string, Session[]>();
    for (const s of data?.sessions ?? []) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
    return [...byDate.entries()];
  }, [data]);

  const count = data?.sessions.length ?? 0;
  let rowIndex = 0;

  return (
    <Page root loading={loading}>
      <PageHeader crumbs={['Coordinator', 'Sessions']} title="Sessions" lead={data ? `${count} ${count === 1 ? 'exam' : 'exams'} in the schedule.` : undefined} />
      <Button label="Add exam" onPress={() => navigation.navigate('SessionForm', {})} />
      <View style={{ height: spacing.md }} />
      <Card onPress={() => navigation.navigate('RoomList')} style={{ padding: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, minHeight: 56 }}>
          <Text style={[type.body, { fontFamily: fonts.sansSemiBold }]}>Rooms</Text>
          <Text style={type.caption}>{data ? `${data.rooms.length} added` : ''}</Text>
        </View>
      </Card>

      <View style={{ height: spacing.sm }} />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {data && count === 0 ? <EmptyState title="No exams yet" hint="Add an exam, or import the timetable." /> : null}
      {days.map(([date, list]) => (
        <View key={date}>
          <GroupHeader title={longDate(date)} detail={`${list.length} ${list.length === 1 ? 'exam' : 'exams'}`} />
          <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' }}>
            {list.map((s, i) => (
              <Reveal key={s.id} index={rowIndex++}>
                <ListRow last={i === list.length - 1} onPress={() => navigation.navigate('SessionForm', { id: s.id })} label={`${s.courseName}, ${s.start} to ${s.end}`}>
                  <View style={{ width: 62 }}>
                    <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 16, color: colors.navy, fontVariant: ['tabular-nums'] }}>{s.start}</Text>
                    <Text style={[type.caption, { fontVariant: ['tabular-nums'] }]}>{s.end}</Text>
                  </View>
                  <View style={{ flex: 1, paddingRight: spacing.sm }}>
                    <Text style={[type.body, { fontFamily: fonts.sansSemiBold }]}>{s.courseName}</Text>
                    <Text style={type.caption}>{s.rooms.map((r) => `${r.roomName} (${r.invigilators})`).join(', ')}</Text>
                    <Text style={[type.caption, { color: colors.navy, fontFamily: fonts.sansMedium }]}>{`${s.invigilatorsRequired} invigilators needed`}</Text>
                  </View>
                </ListRow>
              </Reveal>
            ))}
          </View>
        </View>
      ))}
    </Page>
  );
}
