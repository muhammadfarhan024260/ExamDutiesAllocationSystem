import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { RosterSummary, StrategyComparison, StrategyComparisonResult } from '../../api/allocation';
import { makeAllocationApi } from '../../api/allocation';
import { useAuth } from '../../auth';
import { Button, EmptyState, PageHeader } from '../../components';
import { messageOf, useLoad } from '../../hooks';
import type { AllocationStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, radius, spacing, type } from '../../theme';
import { Card, Chip, ErrorBanner } from '../../ui';

type Props = NativeStackScreenProps<AllocationStackParams, 'GenerateCompare'>;

interface CompareScreenData {
  comparison: StrategyComparison;
  roster: RosterSummary;
}

function CoordinatorGenerateCompare({ route }: Props) {
  const { token } = useAuth();
  const api = useMemo(() => makeAllocationApi(token), [token]);
  const { rosterId } = route.params;
  const [expandedStrategies, setExpandedStrategies] = useState<Set<string>>(() => new Set());
  const [confirmation, setConfirmation] = useState<StrategyComparisonResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async (): Promise<CompareScreenData> => {
    const [comparison, roster] = await Promise.all([
      api.compareStrategies(rosterId),
      api.getRoster(rosterId),
    ]);
    return { comparison, roster };
  }, [api, rosterId]);
  const { data, error, loading, reload } = useLoad(loadData, [loadData]);
  const seatsById = useMemo(
    () => new Map((data?.roster.seats ?? []).map((seat) => [seat.sessionRoomId, seat])),
    [data],
  );

  const seatLabel = (sessionRoomId: number) => {
    const seat = seatsById.get(sessionRoomId);
    return seat
      ? `${seat.courseName}, ${seat.roomName}, ${seat.date} ${seat.start}-${seat.end}`
      : `Seat ${sessionRoomId}`;
  };

  function toggleDetails(strategyName: string) {
    setExpandedStrategies((current) => {
      const next = new Set(current);
      if (next.has(strategyName)) next.delete(strategyName);
      else next.add(strategyName);
      return next;
    });
  }

  async function applySelectedResult() {
    if (!confirmation || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const response = await api.applyAllocation(rosterId, confirmation.proposedDuties);
      setConfirmation(null);
      setSuccess(
        `Allocation saved. ${response.roster.vacancies} ${response.roster.vacancies === 1 ? 'vacancy remains' : 'vacancies remain'}.`,
      );
      await reload();
    } catch (e) {
      setSaveError(messageOf(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page loading={loading}>
      <PageHeader
        crumbs={['Coordinator', 'Duty allocation']}
        title="Generate and compare"
        lead={data ? data.roster.name : undefined}
      />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {saveError ? <ErrorBanner message={saveError} /> : null}
      {success ? (
        <Card style={{ borderColor: colors.navy, marginBottom: spacing.lg }}>
          <Text style={type.body}>{success}</Text>
        </Card>
      ) : null}
      {data?.comparison.results.map((result) => {
        const isRecommended = result.strategyName === data.comparison.recommended;
        const expanded = expandedStrategies.has(result.strategyName);
        const workload = [...result.workload].sort(
          (a, b) => b.totalHours - a.totalHours || a.name.localeCompare(b.name),
        );
        return (
          <Card
            key={result.strategyName}
            style={{
              marginBottom: spacing.lg,
              borderColor: isRecommended ? colors.navy : colors.line,
              borderWidth: isRecommended ? 1.5 : 1,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
              <Text style={[type.h3, { flex: 1 }]}>{result.strategyName}</Text>
              {isRecommended ? <Chip label="Recommended" /> : null}
            </View>
            {isRecommended ? (
              <Text style={[type.caption, { marginTop: spacing.sm }]}>{data.comparison.recommendedReason}</Text>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, marginTop: spacing.lg }}>
              <View style={{ flex: 1, minWidth: 88 }}>
                <Text style={type.caption}>Duties filled</Text>
                <Text style={[type.metric, { fontSize: 30, lineHeight: 34 }]}>{result.totalFilled}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 88 }}>
                <Text style={type.caption}>Vacancies</Text>
                {result.vacancyCount === 0 ? (
                  <Text style={[type.label, { marginTop: spacing.sm, color: colors.muted }]}>No vacancies</Text>
                ) : (
                  <Text style={[type.metric, { fontSize: 30, lineHeight: 34, color: colors.danger }]}>
                    {result.vacancyCount}
                  </Text>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 88 }}>
                <Text style={type.caption}>Workload spread</Text>
                <Text style={[type.metric, { fontSize: 30, lineHeight: 34 }]}>{result.workloadSpread.toFixed(2)} h</Text>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${expanded ? 'Hide' : 'Show'} ${result.strategyName} details`}
              accessibilityState={{ disabled: saving, expanded }}
              disabled={saving}
              onPress={() => toggleDetails(result.strategyName)}
              style={({ pressed }) => ({
                minHeight: 48,
                justifyContent: 'center',
                marginTop: spacing.sm,
                opacity: saving ? 0.45 : 1,
                backgroundColor: pressed ? colors.bg2 : 'transparent',
                borderRadius: radius.sm,
              })}
            >
              <Text style={[type.label, { color: colors.navy }]}>{expanded ? 'Hide details' : 'Details'}</Text>
            </Pressable>

            {expanded ? (
              <View>
                <Text style={[type.label, { marginTop: spacing.md, marginBottom: spacing.sm }]}>Vacancies</Text>
                {result.vacancyCount === 0 ? (
                  <Text style={type.caption}>No vacancies.</Text>
                ) : (
                  result.vacancies.map((vacancy) => (
                    <View
                      key={vacancy.sessionRoomId}
                      style={{
                        borderWidth: 1.5,
                        borderStyle: 'dashed',
                        borderColor: colors.danger,
                        borderRadius: radius.md,
                        padding: spacing.md,
                        marginBottom: spacing.sm,
                      }}
                    >
                      <Text style={[type.label, { color: colors.danger }]}>{seatLabel(vacancy.sessionRoomId)}</Text>
                      <Text style={[type.body, { color: colors.danger, marginTop: spacing.xs }]}>
                        {vacancy.missing} {vacancy.missing === 1 ? 'duty missing' : 'duties missing'}
                      </Text>
                      {vacancy.reasons.map((reason, index) => (
                        <Text key={`${vacancy.sessionRoomId}-${index}`} style={[type.caption, { color: colors.danger, marginTop: spacing.xs }]}>
                          {reason}
                        </Text>
                      ))}
                    </View>
                  ))
                )}
                <Text style={[type.label, { marginTop: spacing.md, marginBottom: spacing.sm }]}>Workload by person</Text>
                {workload.length === 0 ? (
                  <Text style={type.caption}>No workload to show.</Text>
                ) : (
                  workload.map((person, index) => (
                    <View
                      key={person.staffId}
                      style={{
                        paddingVertical: spacing.sm,
                        borderTopWidth: index === 0 ? 1 : 0,
                        borderBottomWidth: 1,
                        borderColor: colors.line,
                      }}
                    >
                      <Text style={type.label}>{person.name}</Text>
                      <Text style={[type.caption, { marginTop: spacing.xs }]}>
                        {person.dutyCount} {person.dutyCount === 1 ? 'duty' : 'duties'} · {person.totalHours.toFixed(2)} hours
                      </Text>
                    </View>
                  ))
                )}
              </View>
            ) : null}

            <View style={{ marginTop: spacing.md }}>
              <Button
                label="Use this result"
                disabled={saving}
                onPress={() => {
                  setSaveError('');
                  setSuccess('');
                  setConfirmation(result);
                }}
              />
            </View>
          </Card>
        );
      })}
      {data && data.comparison.results.length === 0 ? (
        <EmptyState title="No strategies to compare" hint="Try again after an allocation strategy is available." />
      ) : null}
      {confirmation ? (
        <Card style={{ marginBottom: spacing.lg, borderColor: colors.navy }}>
          <Text style={type.h3}>Confirm allocation</Text>
          <Text style={[type.body, { marginTop: spacing.sm }]}>
            Using {confirmation.strategyName} will replace all duties currently in this draft roster.
          </Text>
          {saving ? <Text style={[type.caption, { marginTop: spacing.sm }]}>Saving allocation...</Text> : null}
          <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
            <View style={{ flex: 1 }}>
              <Button
                label="Cancel"
                tone="caution"
                disabled={saving}
                onPress={() => setConfirmation(null)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Confirm" disabled={saving} onPress={applySelectedResult} />
            </View>
          </View>
        </Card>
      ) : null}
    </Page>
  );
}

export default function GenerateCompareScreen(props: Props) {
  const { user } = useAuth();
  if (!user || user.role !== 'coordinator') {
    return (
      <Page>
        <ErrorBanner message="This screen is only available to coordinators." />
      </Page>
    );
  }
  return <CoordinatorGenerateCompare {...props} />;
}
