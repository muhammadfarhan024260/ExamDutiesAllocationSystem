import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useApi } from '../../auth';
import { Button, PageHeader, TextField } from '../../components';
import { todayLocal } from '../../format';
import { messageOf } from '../../hooks';
import type { StaffStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, spacing, type } from '../../theme';
import { DateStrip, Segmented, TimeWheel } from '../../ui';

type Mode = 'hours' | 'day' | 'days';

export default function GapFormScreen({ route, navigation }: NativeStackScreenProps<StaffStackParams, 'GapForm'>) {
  const api = useApi();
  const { staffId } = route.params;
  const [mode, setMode] = useState<Mode>('hours');
  const [date, setDate] = useState(todayLocal());
  const [endDate, setEndDate] = useState(todayLocal());
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('12:00');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const body =
        mode === 'hours'
          ? { date, start, end, note }
          : mode === 'day'
            ? { date, allDay: true, note }
            : { date, endDate, allDay: true, note };
      await api.gapAdd(staffId, body);
      navigation.goBack();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <PageHeader crumbs={['Staff', 'Unavailable']} title="Unavailable time" />
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { key: 'hours', label: 'Some hours' },
          { key: 'day', label: 'One day' },
          { key: 'days', label: 'Several days' },
        ]}
      />
      <View style={{ height: spacing.lg }} />
      <DateStrip label={mode === 'days' ? 'First day' : 'Day'} value={date} onChange={(d) => { setDate(d); if (endDate < d) setEndDate(d); }} />
      {mode === 'days' ? <DateStrip label="Last day" value={endDate} onChange={setEndDate} /> : null}
      {mode === 'hours' ? (
        <>
          <TimeWheel label="From" value={start} onChange={setStart} />
          <TimeWheel label="Until" value={end} onChange={setEnd} />
        </>
      ) : null}
      <TextField label="Note (optional)" value={note} onChangeText={setNote} />
      {error ? <Text style={[type.caption, { color: colors.danger, marginBottom: spacing.md }]}>{error}</Text> : null}
      <Button label="Save time" onPress={save} disabled={busy} />
    </Page>
  );
}
