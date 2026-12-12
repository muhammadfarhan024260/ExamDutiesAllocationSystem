import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import type { Staff } from '../../api';
import type {
  RosterSummary,
  TemporaryUnavailability,
  WhatIfResult,
} from '../../api/allocation';
import { makeAllocationApi } from '../../api/allocation';
import { useApi, useAuth } from '../../auth';
import { Button, EmptyState, PageHeader, TextField } from '../../components';
import { todayLocal } from '../../format';
import { messageOf, useLoad } from '../../hooks';
import type { AllocationStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, radius, spacing, type } from '../../theme';
import { Card, Chip, DateStrip, ErrorBanner, ListRow, Segmented, TimeWheel } from '../../ui';

type Props = NativeStackScreenProps<AllocationStackParams, 'WhatIf'>;
type StrategyName = 'Fair Distribution' | 'Least Duties First';

interface UnavailabilityDraft {
  key: number;
  staffId: number | null;
  startsOn: string;
  startsAt: string;
  endsOn: string;
  endsAt: string;
}

interface WhatIfSetup {
  roster: RosterSummary;
  staff: Staff[];
}

const CAMPUS_OFFSET = '+05:00';
const STRATEGIES: { key: StrategyName; label: string }[] = [
  { key: 'Fair Distribution', label: 'Fair Distribution' },
  { key: 'Least Duties First', label: 'Least Duties First' },
];

function newDraft(key: number, date = todayLocal()): UnavailabilityDraft {
  return {
    key,
    staffId: null,
    startsOn: date,
    startsAt: '09:00',
    endsOn: date,
    endsAt: '12:00',
  };
}

function campusTimestamp(date: string, time: string): string {
  return `${date}T${time}:00${CAMPUS_OFFSET}`;
}

function validInterval(entry: UnavailabilityDraft): boolean {
  const start = Date.parse(campusTimestamp(entry.startsOn, entry.startsAt));
  const end = Date.parse(campusTimestamp(entry.endsOn, entry.endsAt));
  return Number.isFinite(start) && Number.isFinite(end) && start < end;
}

function vacancyText(count: number): string {
  return count === 0
    ? 'No vacancies remain'
    : `${count} ${count === 1 ? 'vacancy remains' : 'vacancies remain'}`;
}

function SummaryCard({ title, summary }: { title: string; summary: WhatIfResult['baseline'] }) {
  return (
    <Card style={{ flex: 1, minWidth: 240, marginBottom: spacing.md }}>
      <Text style={type.h3}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, marginTop: spacing.md }}>
        <View style={{ flex: 1, minWidth: 80 }}>
          <Text style={type.caption}>Duties filled</Text>
          <Text style={[type.metric, { fontSize: 28, lineHeight: 32 }]}>{summary.totalFilled}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 80 }}>
          <Text style={type.caption}>Vacancies</Text>
          {summary.vacancyCount === 0 ? (
            <Text style={[type.label, { marginTop: spacing.sm, color: colors.muted }]}>No vacancies</Text>
          ) : (
            <Text style={[type.metric, { fontSize: 28, lineHeight: 32, color: colors.danger }]}>
              {summary.vacancyCount}
            </Text>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 80 }}>
          <Text style={type.caption}>Workload spread</Text>
          <Text style={[type.metric, { fontSize: 28, lineHeight: 32 }]}>{summary.workloadSpread.toFixed(2)} h</Text>
        </View>
      </View>
    </Card>
  );
}

function CoordinatorWhatIf({ route }: Props) {
  const { token } = useAuth();
  const allocationApi = useMemo(() => makeAllocationApi(token), [token]);
  const staffApi = useApi();
  const { rosterId } = route.params;
  const nextKey = useRef(2);
  const [entries, setEntries] = useState<UnavailabilityDraft[]>(() => [newDraft(1)]);
  const [strategy, setStrategy] = useState<StrategyName>('Fair Distribution');
  const [staffPickerKey, setStaffPickerKey] = useState<number | null>(null);
  const [staffSearch, setStaffSearch] = useState<Record<number, string>>({});
  const [simulation, setSimulation] = useState<WhatIfResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [simulationError, setSimulationError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [success, setSuccess] = useState('');

  const loadSetup = useCallback(async (): Promise<WhatIfSetup> => {
    const [roster, staff] = await Promise.all([
      allocationApi.getRoster(rosterId),
      staffApi.staffList(),
    ]);
    return { roster, staff };
  }, [allocationApi, rosterId, staffApi]);
  const { data, error, loading, reload } = useLoad(loadSetup, [loadSetup]);
  const activeStaff = useMemo(
    () => (data?.staff ?? []).filter((person) => person.active).sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [data],
  );
  const seatsById = useMemo(
    () => new Map((data?.roster.seats ?? []).map((seat) => [seat.sessionRoomId, seat])),
    [data],
  );
  const entriesValid = entries.length > 0 && entries.every(
    (entry) => entry.staffId !== null && activeStaff.some((person) => person.id === entry.staffId) && validInterval(entry),
  );

  function seatLabel(sessionRoomId: number): string {
    const seat = seatsById.get(sessionRoomId);
    return seat
      ? `${seat.courseName}, ${seat.roomName}, ${seat.date} ${seat.start}-${seat.end}`
      : `Seat ${sessionRoomId}`;
  }

  function updateEntry(key: number, patch: Partial<UnavailabilityDraft>) {
    setEntries((current) => current.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)));
  }

  function addEntry() {
    setEntries((current) => [...current, newDraft(nextKey.current++, todayLocal())]);
  }

  function removeEntry(key: number) {
    setEntries((current) => current.filter((entry) => entry.key !== key));
    if (staffPickerKey === key) setStaffPickerKey(null);
  }

  function cancelPreview() {
    setSimulation(null);
    setConfirming(false);
    setSimulationError('');
    setSaveError('');
  }

  async function runSimulation() {
    if (running || saving || !entriesValid) return;
    setSimulationError('');
    setSaveError('');
    setSuccess('');
    setRunning(true);
    const temporaryUnavailability: TemporaryUnavailability[] = [];
    for (const entry of entries) {
      if (entry.staffId === null) {
        setRunning(false);
        return;
      }
      temporaryUnavailability.push({
        staffId: entry.staffId,
        startsAt: campusTimestamp(entry.startsOn, entry.startsAt),
        endsAt: campusTimestamp(entry.endsOn, entry.endsAt),
      });
    }

    try {
      const result = await allocationApi.runWhatIf(rosterId, { strategy, temporaryUnavailability });
      setSimulation(result);
      setConfirming(false);
    } catch (e) {
      setSimulationError(messageOf(e));
    } finally {
      setRunning(false);
    }
  }

  async function acceptSimulation() {
    if (!simulation || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const response = await allocationApi.applyAllocation(rosterId, simulation.proposedDuties);
      const acceptedMessage = `Result accepted. ${vacancyText(response.roster.vacancies)}. Temporary unavailability was not saved.`;
      setSimulation(null);
      setConfirming(false);
      setEntries([newDraft(nextKey.current++, todayLocal())]);
      setStaffPickerKey(null);
      setStaffSearch({});
      setStrategy('Fair Distribution');
      setSuccess(acceptedMessage);
      await reload();
    } catch (e) {
      setSaveError(messageOf(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page loading={loading || running || saving}>
      <PageHeader
        crumbs={['Coordinator', 'Duty allocation']}
        title="What-if simulation"
        lead={data ? data.roster.name : undefined}
      />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {simulationError ? <ErrorBanner message={simulationError} /> : null}
      {saveError ? <ErrorBanner message={saveError} /> : null}
      {success ? (
        <Card style={{ marginBottom: spacing.lg, borderColor: colors.navy }}>
          <Text style={type.body}>{success}</Text>
        </Card>
      ) : null}

      {data && !simulation ? (
        <>
          <Text style={[type.label, { marginBottom: spacing.sm }]}>Strategy</Text>
          <Segmented options={STRATEGIES} value={strategy} onChange={setStrategy} />
          <Text style={[type.caption, { marginTop: spacing.lg }]}>
            Temporary unavailability applies only to this simulation. It is never stored.
          </Text>

          <View pointerEvents={running ? 'none' : 'auto'} style={{ opacity: running ? 0.45 : 1 }}>
            {entries.map((entry, index) => {
              const selectedStaff = activeStaff.find((person) => person.id === entry.staffId);
              const query = staffSearch[entry.key] ?? '';
              const matches = activeStaff.filter((person) =>
                `${person.fullName} ${person.department} ${person.username}`.toLowerCase().includes(query.trim().toLowerCase()),
              );
              const intervalValid = validInterval(entry);

              return (
                <Card key={entry.key} style={{ marginTop: spacing.lg }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
                    <Text style={type.h3}>Unavailable time {index + 1}</Text>
                    <Button label="Remove" tone="caution" onPress={() => removeEntry(entry.key)} />
                  </View>

                  {selectedStaff ? (
                    <View style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>
                      <Chip label={`${selectedStaff.fullName}, ${selectedStaff.department}`} tone="tint" />
                    </View>
                  ) : (
                    <Text style={[type.caption, { color: colors.danger, marginTop: spacing.md }]}>
                      Choose a staff member.
                    </Text>
                  )}
                  <Button
                    label={staffPickerKey === entry.key ? 'Close staff list' : selectedStaff ? 'Change staff' : 'Choose staff'}
                    onPress={() => {
                      setStaffPickerKey((current) => (current === entry.key ? null : entry.key));
                      setStaffSearch((current) => ({ ...current, [entry.key]: '' }));
                    }}
                  />
                  {staffPickerKey === entry.key ? (
                    <View style={{ marginTop: spacing.md }}>
                      <TextField
                        label="Search staff"
                        value={query}
                        onChangeText={(value) => setStaffSearch((current) => ({ ...current, [entry.key]: value }))}
                        placeholder="Name, department or username"
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                      {query.trim() ? (
                        matches.length > 0 ? (
                          <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' }}>
                            {matches.map((person, personIndex) => (
                              <ListRow
                                key={person.id}
                                last={personIndex === matches.length - 1}
                                onPress={() => {
                                  updateEntry(entry.key, { staffId: person.id });
                                  setStaffPickerKey(null);
                                  setStaffSearch((current) => ({ ...current, [entry.key]: '' }));
                                }}
                                label={`Choose ${person.fullName}, ${person.department}`}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text style={type.body}>{person.fullName}</Text>
                                  <Text style={type.caption}>{person.department}</Text>
                                </View>
                                {entry.staffId === person.id ? <Chip label="Selected" /> : null}
                              </ListRow>
                            ))}
                          </View>
                        ) : (
                          <EmptyState title="No staff found" hint="Try another name or department." />
                        )
                      ) : (
                        <Text style={type.caption}>Enter a name or department to find staff.</Text>
                      )}
                    </View>
                  ) : null}
                  {activeStaff.length === 0 ? (
                    <EmptyState title="No active staff" hint="Only active staff can be selected for this simulation." />
                  ) : null}

                  <DateStrip
                    label="Starts on"
                    value={entry.startsOn}
                    onChange={(date) => updateEntry(entry.key, {
                      startsOn: date,
                      ...(entry.endsOn < date ? { endsOn: date } : {}),
                    })}
                  />
                  <TimeWheel label="From" value={entry.startsAt} onChange={(time) => updateEntry(entry.key, { startsAt: time })} />
                  <DateStrip label="Ends on" value={entry.endsOn} onChange={(date) => updateEntry(entry.key, { endsOn: date })} />
                  <TimeWheel label="Until" value={entry.endsAt} onChange={(time) => updateEntry(entry.key, { endsAt: time })} />
                  {!intervalValid ? (
                    <Text style={[type.caption, { color: colors.danger, marginBottom: spacing.md }]}>
                      The end must be after the start.
                    </Text>
                  ) : null}
                </Card>
              );
            })}

            <View style={{ marginTop: spacing.lg, marginBottom: spacing.xl }}>
              <Button label="Add unavailable time" onPress={addEntry} />
            </View>
            <Button
              label={running ? 'Running simulation' : 'Run simulation'}
              onPress={runSimulation}
              disabled={!entriesValid || running || saving}
            />
          </View>
        </>
      ) : null}

      {data && simulation ? (
        <>
          <Text style={[type.caption, { marginBottom: spacing.md }]}>
            Nothing has been saved yet. Temporary unavailability is never stored.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
            <SummaryCard title="Baseline" summary={simulation.baseline} />
            <SummaryCard title="Scenario" summary={simulation.scenario} />
          </View>

          <Text style={[type.h3, { marginTop: spacing.lg, marginBottom: spacing.sm }]}>Existing duties removed</Text>
          {simulation.removedDuties.length === 0 ? (
            <Text style={type.caption}>No existing duties would be removed.</Text>
          ) : (
            simulation.removedDuties.map((duty, index) => {
              const person = data.staff.find((member) => member.id === duty.staffId);
              return (
                <View
                  key={`${duty.staffId}-${duty.sessionRoomId}-${index}`}
                  style={{
                    borderWidth: 1.5,
                    borderStyle: 'dashed',
                    borderColor: colors.danger,
                    borderRadius: radius.md,
                    padding: spacing.md,
                    marginBottom: spacing.sm,
                  }}
                >
                  <Text style={[type.label, { color: colors.danger }]}>
                    {person?.fullName ?? `Staff ${duty.staffId}`} · {seatLabel(duty.sessionRoomId)}
                  </Text>
                  <Text style={[type.caption, { color: colors.danger, marginTop: spacing.xs }]}>{duty.reason}</Text>
                </View>
              );
            })
          )}

          <Text style={[type.h3, { marginTop: spacing.lg, marginBottom: spacing.sm }]}>Vacancies added</Text>
          {simulation.differences.vacanciesAdded.length === 0 ? (
            <Text style={type.caption}>No vacancies added.</Text>
          ) : (
            simulation.differences.vacanciesAdded.map((vacancy) => (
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
                <Text style={[type.caption, { color: colors.danger, marginTop: spacing.xs }]}>
                  {vacancy.missing} {vacancy.missing === 1 ? 'vacancy added' : 'vacancies added'}
                </Text>
              </View>
            ))
          )}

          <Text style={[type.h3, { marginTop: spacing.lg, marginBottom: spacing.sm }]}>Vacancies resolved</Text>
          {simulation.differences.vacanciesResolved.length === 0 ? (
            <Text style={type.caption}>No vacancies resolved.</Text>
          ) : (
            simulation.differences.vacanciesResolved.map((vacancy) => (
              <View
                key={vacancy.sessionRoomId}
                style={{
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: radius.md,
                  padding: spacing.md,
                  marginBottom: spacing.sm,
                }}
              >
                <Text style={type.label}>{seatLabel(vacancy.sessionRoomId)}</Text>
                <Text style={[type.caption, { marginTop: spacing.xs }]}>
                  {vacancy.missing} {vacancy.missing === 1 ? 'vacancy resolved' : 'vacancies resolved'}
                </Text>
              </View>
            ))
          )}

          <Text style={[type.h3, { marginTop: spacing.lg, marginBottom: spacing.sm }]}>Per-person changes</Text>
          {simulation.differences.perPersonChanges.length === 0 ? (
            <Text style={type.caption}>No workload changes.</Text>
          ) : (
            simulation.differences.perPersonChanges.map((person) => (
              <Card key={person.staffId} style={{ marginBottom: spacing.sm }}>
                <Text style={type.label}>{person.name}</Text>
                <Text style={[type.caption, { marginTop: spacing.xs }]}>
                  {person.dutyCountChange > 0 ? '+' : ''}{person.dutyCountChange} duties · {person.hoursChange > 0 ? '+' : ''}{person.hoursChange.toFixed(2)} hours
                </Text>
              </Card>
            ))
          )}

          {confirming ? (
            <Card style={{ marginTop: spacing.lg, borderColor: colors.navy }}>
              <Text style={type.h3}>Accept this result?</Text>
              <Text style={[type.body, { marginTop: spacing.sm }]}>
                This replaces all duties currently in the draft roster.
              </Text>
              <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
                <View style={{ flex: 1 }}>
                  <Button label="Cancel" tone="caution" disabled={saving} onPress={() => setConfirming(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label="Confirm" disabled={saving} onPress={acceptSimulation} />
                </View>
              </View>
            </Card>
          ) : (
            <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl }}>
              <View style={{ flex: 1 }}>
                <Button label="Accept result" disabled={saving} onPress={() => setConfirming(true)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Cancel" tone="caution" disabled={saving} onPress={cancelPreview} />
              </View>
            </View>
          )}
        </>
      ) : null}
    </Page>
  );
}

export default function WhatIfScreen(props: Props) {
  const { user } = useAuth();
  if (!user || user.role !== 'coordinator') {
    return (
      <Page>
        <ErrorBanner message="This screen is only available to coordinators." />
      </Page>
    );
  }
  return <CoordinatorWhatIf {...props} />;
}
