import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type {
  RankedReplacement,
  ReplacementSuggestions,
  RosterSummary,
} from '../../api/allocation';
import { makeAllocationApi } from '../../api/allocation';
import { useAuth } from '../../auth';
import { Button, EmptyState, PageHeader } from '../../components';
import { messageOf, useLoad } from '../../hooks';
import type { AllocationStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, radius, spacing, type } from '../../theme';
import { Card, Chip, ErrorBanner, ListRow } from '../../ui';

type Props = NativeStackScreenProps<AllocationStackParams, 'Replacement'>;

interface DutySelection {
  sessionRoomId: number;
  leavingStaffId: number;
}

function notificationMessage(count: number): string {
  return count === 1 ? '1 staff member was notified.' : `${count} staff were notified.`;
}

function CoordinatorReplacement({ route }: Props) {
  const { token } = useAuth();
  const api = useMemo(() => makeAllocationApi(token), [token]);
  const { rosterId } = route.params;
  const { data, error, loading, reload } = useLoad(() => api.getRoster(rosterId), [api, rosterId]);
  const [selection, setSelection] = useState<DutySelection | null>(null);
  const [suggestions, setSuggestions] = useState<ReplacementSuggestions | null>(null);
  const [suggestionError, setSuggestionError] = useState('');
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionRetry, setSuggestionRetry] = useState(0);
  const [confirmation, setConfirmation] = useState<RankedReplacement | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [success, setSuccess] = useState('');

  const sessionRoomId = selection?.sessionRoomId ?? null;
  const leavingStaffId = selection?.leavingStaffId ?? null;

  useEffect(() => {
    if (sessionRoomId === null || leavingStaffId === null) {
      setSuggestions(null);
      setSuggestionError('');
      setSuggestionsLoading(false);
      return;
    }

    let active = true;
    setSuggestions(null);
    setSuggestionError('');
    setSuggestionsLoading(true);
    api.suggestReplacements(rosterId, { sessionRoomId, leavingStaffId })
      .then((result) => {
        if (active) setSuggestions(result);
      })
      .catch((e: unknown) => {
        if (active) setSuggestionError(messageOf(e));
      })
      .finally(() => {
        if (active) setSuggestionsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [api, leavingStaffId, rosterId, sessionRoomId, suggestionRetry]);

  const seatsById = useMemo(
    () => new Map((data?.seats ?? []).map((seat) => [seat.sessionRoomId, seat])),
    [data],
  );
  const assignedSeats = useMemo(
    () => (data?.seats ?? []).filter((seat) => seat.staff.length > 0),
    [data],
  );
  const selectedSeat = sessionRoomId === null ? undefined : seatsById.get(sessionRoomId);
  const leavingPerson = selectedSeat?.staff.find((person) => person.staffId === leavingStaffId);

  const seatLabel = useCallback((id: number) => {
    const seat = seatsById.get(id);
    return seat
      ? `${seat.courseName}, ${seat.roomName}, ${seat.date} ${seat.start}-${seat.end}`
      : `Seat ${id}`;
  }, [seatsById]);

  function chooseDuty(next: DutySelection) {
    setSelection(next);
    setConfirmation(null);
    setSaveError('');
    setSuccess('');
    setSuggestionRetry(0);
  }

  async function applyReplacement() {
    if (!selection || !confirmation || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const response = await api.replaceDuty(rosterId, {
        sessionRoomId: selection.sessionRoomId,
        fromStaffId: selection.leavingStaffId,
        toStaffId: confirmation.staffId,
      });
      setSelection(null);
      setConfirmation(null);
      setSuggestions(null);
      setSuccess(response.status === 'published'
        ? `Replacement saved as version ${response.version}. ${notificationMessage(response.notified)}`
        : 'Replacement saved to the draft roster.');
      await reload();
    } catch (e) {
      setSaveError(messageOf(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page loading={loading || suggestionsLoading || saving}>
      <PageHeader
        crumbs={['Coordinator', 'Duty allocation']}
        title="Find best replacement"
        lead={data?.name}
      />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {suggestionError ? (
        <ErrorBanner message={suggestionError} onRetry={() => setSuggestionRetry((attempt) => attempt + 1)} />
      ) : null}
      {saveError ? <ErrorBanner message={saveError} /> : null}
      {success ? (
        <Card style={{ marginBottom: spacing.lg, borderColor: colors.navy }}>
          <Text style={type.body}>{success}</Text>
        </Card>
      ) : null}

      {data?.status === 'published' ? (
        <Card style={{ marginBottom: spacing.lg }}>
          <Text style={type.caption}>Saving a replacement creates a new roster version and notifies affected staff.</Text>
        </Card>
      ) : null}
      <Text style={[type.caption, { marginBottom: spacing.lg }]}>
        The ranking is a suggestion. The server checks the replacement against the same rules again when you save.
      </Text>

      {data && assignedSeats.length === 0 ? (
        <EmptyState title="No duties assigned" hint="Assign duties before looking for a replacement." />
      ) : null}
      {assignedSeats.map((seat) => (
        <Card key={seat.sessionRoomId} style={{ marginBottom: spacing.md }}>
          <Text style={type.h3}>{seatLabel(seat.sessionRoomId)}</Text>
          <View style={{ marginTop: spacing.sm, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' }}>
            {seat.staff.map((person, index) => {
              const selected = sessionRoomId === seat.sessionRoomId && leavingStaffId === person.staffId;
              return (
                <ListRow
                  key={person.staffId}
                  last={index === seat.staff.length - 1}
                  onPress={saving ? undefined : () => chooseDuty({ sessionRoomId: seat.sessionRoomId, leavingStaffId: person.staffId })}
                  label={`Select ${person.name} to leave ${seatLabel(seat.sessionRoomId)}`}
                >
                  <Text style={[type.body, { flex: 1 }]}>{person.name}</Text>
                  {selected ? <Chip label="Selected" /> : null}
                </ListRow>
              );
            })}
          </View>
        </Card>
      ))}

      {selection && selectedSeat && leavingPerson ? (
        <View style={{ marginTop: spacing.lg }}>
          <Card style={{ marginBottom: spacing.md }}>
            <Text style={type.label}>Replacing</Text>
            <Text style={[type.body, { marginTop: spacing.xs }]}>{leavingPerson.name}</Text>
            <Text style={[type.caption, { marginTop: spacing.xs }]}>{seatLabel(selection.sessionRoomId)}</Text>
            <View style={{ marginTop: spacing.md }}>
              <Button
                label="Choose another duty"
                tone="caution"
                disabled={saving}
                onPress={() => {
                  setSelection(null);
                  setConfirmation(null);
                  setSaveError('');
                }}
              />
            </View>
          </Card>

          {suggestionsLoading ? <Text style={type.caption}>Finding eligible replacements...</Text> : null}
          {suggestions?.eligible.length === 0 && !suggestionsLoading ? (
            <ErrorBanner message={suggestions.message ?? 'No eligible replacement found.'} />
          ) : null}
          {suggestions?.eligible.length ? (
            <>
              <Text style={[type.h3, { marginBottom: spacing.sm }]}>Eligible candidates</Text>
              {suggestions.eligible.map((candidate) => (
                <Card key={candidate.staffId} style={{ marginBottom: spacing.md }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
                    <Text style={[type.h3, { flex: 1 }]}>{candidate.name}</Text>
                    {candidate.rank === 1 ? <Chip label="Best match" /> : null}
                  </View>
                  <Text style={[type.caption, { marginTop: spacing.sm }]}>Rank {candidate.rank}</Text>
                  <Text style={[type.body, { marginTop: spacing.md }]}>
                    Current: {candidate.currentDutyCount} {candidate.currentDutyCount === 1 ? 'duty' : 'duties'}, {candidate.currentHours.toFixed(2)} hours
                  </Text>
                  <Text style={type.body}>
                    If assigned: {candidate.projectedDutyCount} {candidate.projectedDutyCount === 1 ? 'duty' : 'duties'}, {candidate.projectedHours.toFixed(2)} hours
                  </Text>
                  <Text style={[type.caption, { marginTop: spacing.xs }]}>
                    Projected workload spread: {candidate.projectedWorkloadSpread.toFixed(2)} hours
                  </Text>
                  <View style={{ marginTop: spacing.md }}>
                    <Button
                      label="Apply replacement"
                      disabled={saving}
                      onPress={() => {
                        setSaveError('');
                        setConfirmation(candidate);
                      }}
                    />
                  </View>
                </Card>
              ))}
            </>
          ) : null}

          {suggestions?.rejected.length ? (
            <>
              <Text style={[type.h3, { color: colors.danger, marginTop: spacing.md, marginBottom: spacing.sm }]}>
                Not eligible
              </Text>
              {suggestions.rejected.map((candidate) => (
                <View
                  key={candidate.staffId}
                  style={{
                    borderWidth: 1.5,
                    borderStyle: 'dashed',
                    borderColor: colors.danger,
                    borderRadius: radius.md,
                    padding: spacing.md,
                    marginBottom: spacing.sm,
                  }}
                >
                  <Text style={[type.label, { color: colors.danger }]}>{candidate.name}</Text>
                  {candidate.reasons.map((reason, index) => (
                    <Text key={`${candidate.staffId}-${index}`} style={[type.caption, { color: colors.danger, marginTop: spacing.xs }]}>
                      {reason}
                    </Text>
                  ))}
                </View>
              ))}
            </>
          ) : null}

          {confirmation ? (
            <Card style={{ marginTop: spacing.md, borderColor: colors.navy }}>
              <Text style={type.h3}>Confirm replacement</Text>
              <Text style={[type.body, { marginTop: spacing.sm }]}>
                Replace {leavingPerson.name} with {confirmation.name} for {seatLabel(selection.sessionRoomId)}?
              </Text>
              {data?.status === 'published' ? (
                <Text style={[type.caption, { marginTop: spacing.sm }]}>
                  This creates a new version and notifies affected staff.
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
                <View style={{ flex: 1 }}>
                  <Button label="Cancel" tone="caution" disabled={saving} onPress={() => setConfirmation(null)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label="Confirm" disabled={saving} onPress={applyReplacement} />
                </View>
              </View>
            </Card>
          ) : null}
        </View>
      ) : null}
    </Page>
  );
}

export default function ReplacementScreen(props: Props) {
  const { user } = useAuth();
  if (!user || user.role !== 'coordinator') {
    return (
      <Page>
        <ErrorBanner message="This screen is only available to coordinators." />
      </Page>
    );
  }
  return <CoordinatorReplacement {...props} />;
}
