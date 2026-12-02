import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import type { Gap } from '../../api';
import { useApi } from '../../auth';
import { Button, EmptyState, PageHeader } from '../../components';
import { dutyWord, shortDate, timeRange } from '../../format';
import { messageOf, useLoad } from '../../hooks';
import type { StaffStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, fonts, radius, spacing, type } from '../../theme';
import { Card, Chip, ErrorBanner, GroupHeader, ListRow, Reveal } from '../../ui';

export function gapLabel(g: Gap): { when: string; what: string } {
  if (g.allDay) {
    return { when: g.date === g.endDate ? shortDate(g.date) : `${shortDate(g.date)} to ${shortDate(g.endDate)}`, what: 'All day' };
  }
  return { when: shortDate(g.date), what: timeRange(g.start, g.end) };
}

export default function StaffDetailScreen({ route, navigation }: NativeStackScreenProps<StaffStackParams, 'StaffDetail'>) {
  const api = useApi();
  const { id } = route.params;
  const { data, error, loading, reload } = useLoad(async () => ({ staff: await api.staffGet(id), gaps: await api.gaps(id) }), [api, id]);
  const [problem, setProblem] = useState('');

  const staff = data?.staff;

  async function run(action: () => Promise<unknown>) {
    setProblem('');
    try {
      await action();
      await reload();
    } catch (e) {
      setProblem(messageOf(e));
    }
  }

  function confirmRemove(g: Gap) {
    const { when, what } = gapLabel(g);
    Alert.alert('Remove this time?', `${when}, ${what}`, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => run(() => api.gapRemove(id, g.id)) },
    ]);
  }

  function confirmSwitchOff() {
    Alert.alert('Switch off this account?', `${staff?.fullName} will not be able to sign in or be given duties.`, [
      { text: 'Keep it on', style: 'cancel' },
      { text: 'Switch off', style: 'destructive', onPress: () => run(() => api.staffUpdate(id, { active: false })) },
    ]);
  }

  const facts: [string, string][] = staff
    ? [
        ['Username', staff.username],
        ['Department', staff.department],
        ['Designation', staff.designation ?? 'Not set'],
        ['Maximum duties', dutyWord(staff.maxDuties)],
        ['Maximum hours', staff.maxHours === null ? 'No limit' : `${staff.maxHours} hours`],
      ]
    : [];

  return (
    <Page loading={loading}>
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {staff ? (
        <>
          <PageHeader crumbs={['Staff', staff.department]} title={staff.fullName} />
          {!staff.active ? (
            <View style={{ marginBottom: spacing.lg }}>
              <Chip label="Switched off" tone="outline" />
            </View>
          ) : null}
          <Card>
            {facts.map(([k, v], i) => (
              <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm + 2, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.line }}>
                <Text style={type.caption}>{k}</Text>
                <Text style={[type.body, { fontFamily: fonts.sansMedium, flexShrink: 1, textAlign: 'right' }]}>{v}</Text>
              </View>
            ))}
          </Card>
          <View style={{ height: spacing.lg }} />
          <Button label="Edit details" onPress={() => navigation.navigate('StaffForm', { id })} />

          <GroupHeader title="Unavailable times" detail={String(data!.gaps.length)} />
          {data!.gaps.length === 0 ? (
            <EmptyState title="Free for every exam" hint="Add a time when this person cannot invigilate." />
          ) : (
            <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' }}>
              {data!.gaps.map((g, i) => {
                const { when, what } = gapLabel(g);
                return (
                  <Reveal key={g.id} index={i}>
                    <ListRow last={i === data!.gaps.length - 1}>
                      <View style={{ flex: 1 }}>
                        <Text style={[type.body, { fontFamily: fonts.sansSemiBold }]}>{when}</Text>
                        <Text style={type.caption}>{g.note ? `${what}, ${g.note}` : what}</Text>
                      </View>
                      <Pressable onPress={() => confirmRemove(g)} accessibilityRole="button" accessibilityLabel={`Remove ${when}`} style={{ minHeight: 48, justifyContent: 'center', paddingLeft: spacing.md }}>
                        <Text style={{ fontFamily: fonts.sansSemiBold, color: colors.danger }}>Remove</Text>
                      </Pressable>
                    </ListRow>
                  </Reveal>
                );
              })}
            </View>
          )}
          <View style={{ height: spacing.lg }} />
          <Button label="Add unavailable time" onPress={() => navigation.navigate('GapForm', { staffId: id })} />

          {problem ? <Text style={[type.caption, { color: colors.danger, marginTop: spacing.lg }]}>{problem}</Text> : null}
          <View style={{ height: spacing.xxl }} />
          {staff.active ? (
            <Button label="Switch off account" tone="caution" onPress={confirmSwitchOff} />
          ) : (
            <Button label="Switch account back on" onPress={() => run(() => api.staffUpdate(id, { active: true }))} />
          )}
        </>
      ) : null}
    </Page>
  );
}
