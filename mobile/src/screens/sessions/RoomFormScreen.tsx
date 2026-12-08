import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useApi } from '../../auth';
import { Button, PageHeader, TextField } from '../../components';
import { messageOf, useLoad } from '../../hooks';
import type { SessionStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, spacing, type } from '../../theme';

export default function RoomFormScreen({ route, navigation }: NativeStackScreenProps<SessionStackParams, 'RoomForm'>) {
  const api = useApi();
  const id = route.params?.id;
  const editing = id !== undefined;
  const { data: rooms, loading } = useLoad(async () => (editing ? api.rooms() : []), [api, id]);
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const room = rooms?.find((r) => r.id === id);
    if (!room) return;
    setName(room.name);
    setCapacity(room.capacity === null ? '' : String(room.capacity));
  }, [rooms, id]);

  async function save() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const body = { name, capacity: capacity.trim() === '' ? null : Number(capacity) };
      if (editing) await api.roomUpdate(id, body);
      else await api.roomCreate(body);
      navigation.goBack();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function confirmDelete() {
    Alert.alert('Delete this room?', name, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.roomRemove(id!);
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
      <PageHeader crumbs={['Rooms', editing ? 'Edit' : 'New']} title={editing ? 'Edit room' : 'Add room'} />
      <TextField label="Room name" value={name} onChangeText={setName} />
      <TextField label="Seats (optional)" value={capacity} onChangeText={setCapacity} keyboardType="number-pad" />
      {error ? <Text style={[type.caption, { color: colors.danger, marginBottom: spacing.md }]}>{error}</Text> : null}
      <Button label={editing ? 'Save changes' : 'Add room'} onPress={save} disabled={busy} />
      {editing ? (
        <View style={{ marginTop: spacing.xxl }}>
          <Button label="Delete room" tone="caution" onPress={confirmDelete} />
        </View>
      ) : null}
    </Page>
  );
}
