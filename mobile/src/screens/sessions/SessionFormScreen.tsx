import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useApi } from '../../auth';
import { Button, EmptyState, PageHeader, TextField } from '../../components';
import { todayLocal } from '../../format';
import { messageOf, useLoad } from '../../hooks';
import type { SessionStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, fonts, spacing, type } from '../../theme';
import { Card, DateStrip, GroupHeader, Segmented, Stepper, TimeWheel } from '../../ui';

interface Line {
  roomId: number;
  invigilators: number;
}

export default function SessionFormScreen({ route, navigation }: NativeStackScreenProps<SessionStackParams, 'SessionForm'>) {
  const api = useApi();
  const id = route.params?.id;
  const editing = id !== undefined;
  const { data, loading } = useLoad(async () => ({ rooms: await api.rooms(), session: editing ? await api.sessionGet(id) : null }), [api, id]);

  const [courseName, setCourseName] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('12:00');
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = data?.session;
    if (!s) return;
    setCourseName(s.courseName);
    setCourseCode(s.courseCode ?? '');
    setDate(s.date);
    setStart(s.start);
    setEnd(s.end);
    setLines(s.rooms.map((r) => ({ roomId: r.roomId, invigilators: r.invigilators })));
  }, [data?.session]);

  const rooms = data?.rooms ?? [];
  const nameOf = (roomId: number) => rooms.find((r) => r.id === roomId)?.name ?? 'Room';
  const free = rooms.filter((r) => !lines.some((l) => l.roomId === r.id));

  async function save() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const body = { courseName, courseCode: courseCode.trim() || (editing ? null : undefined), date, start, end, rooms: lines };
      if (editing) await api.sessionUpdate(id, body);
      else await api.sessionCreate(body);
      navigation.goBack();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function confirmDelete() {
    Alert.alert('Delete this exam?', courseName, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.sessionRemove(id!);
            navigation.goBack();
          } catch (e) {
            setError(messageOf(e));
          }
        },
      },
    ]);
  }

  return (
    <Page loading={loading}>
      <PageHeader crumbs={['Sessions', editing ? 'Edit' : 'New']} title={editing ? 'Edit exam' : 'Add exam'} />
      <TextField label="Course" value={courseName} onChangeText={setCourseName} />
      <TextField label="Course code (optional)" value={courseCode} onChangeText={setCourseCode} autoCapitalize="characters" />
      <DateStrip label="Exam day" value={date} onChange={setDate} />
      <TimeWheel label="Starts" value={start} onChange={setStart} />
      <TimeWheel label="Ends" value={end} onChange={setEnd} />

      <GroupHeader title="Rooms and invigilators" detail={String(lines.length)} />
      <View style={{ height: spacing.sm }} />
      {lines.map((l) => (
        <Card key={l.roomId} style={{ marginBottom: spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { fontFamily: fonts.sansSemiBold }]}>{nameOf(l.roomId)}</Text>
              <Pressable onPress={() => setLines(lines.filter((x) => x.roomId !== l.roomId))} accessibilityRole="button" accessibilityLabel={`Remove ${nameOf(l.roomId)}`} style={{ minHeight: 40, justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.sansSemiBold, color: colors.danger }}>Remove</Text>
              </Pressable>
            </View>
            <Stepper label="invigilators" value={l.invigilators} min={1} max={20} onChange={(n) => setLines(lines.map((x) => (x.roomId === l.roomId ? { ...x, invigilators: n } : x)))} />
          </View>
        </Card>
      ))}
      {rooms.length === 0 && data ? <EmptyState title="No rooms yet" hint="Add rooms from the Rooms row on the Sessions tab." /> : null}
      {free.length > 0 ? (
        <View style={{ marginTop: spacing.sm, marginBottom: spacing.lg }}>
          <Text style={[type.label, { marginBottom: spacing.sm }]}>Add a room</Text>
          <Segmented value={'' as string} onChange={(key) => setLines([...lines, { roomId: Number(key), invigilators: 1 }])} options={free.map((r) => ({ key: String(r.id), label: r.name }))} />
        </View>
      ) : null}

      {error ? <Text style={[type.caption, { color: colors.danger, marginBottom: spacing.md }]}>{error}</Text> : null}
      <Button label={editing ? 'Save changes' : 'Add exam'} onPress={save} disabled={busy} />
      {editing ? (
        <View style={{ marginTop: spacing.xxl }}>
          <Button label="Delete exam" tone="caution" onPress={confirmDelete} />
        </View>
      ) : null}
    </Page>
  );
}
