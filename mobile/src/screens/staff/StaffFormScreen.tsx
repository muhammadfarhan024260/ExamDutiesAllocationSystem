import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { useApi } from '../../auth';
import { Button, PageHeader, TextField } from '../../components';
import { messageOf, useLoad } from '../../hooks';
import type { StaffStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, spacing, type } from '../../theme';

export default function StaffFormScreen({ route, navigation }: NativeStackScreenProps<StaffStackParams, 'StaffForm'>) {
  const api = useApi();
  const id = route.params?.id;
  const editing = id !== undefined;
  const { data: existing, loading } = useLoad(async () => (editing ? api.staffGet(id) : null), [api, id]);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [department, setDepartment] = useState('');
  const [designation, setDesignation] = useState('');
  const [maxDuties, setMaxDuties] = useState('');
  const [maxHours, setMaxHours] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!existing) return;
    setFullName(existing.fullName);
    setDepartment(existing.department);
    setDesignation(existing.designation ?? '');
    setMaxDuties(String(existing.maxDuties));
    setMaxHours(existing.maxHours === null ? '' : String(existing.maxHours));
  }, [existing]);

  async function save() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const common = {
        fullName,
        department,
        designation: designation.trim() || (editing ? null : undefined),
        maxDuties: maxDuties.trim() === '' ? undefined : Number(maxDuties),
        maxHours: maxHours.trim() === '' ? null : Number(maxHours),
      };
      if (editing) await api.staffUpdate(id, { ...common, ...(password ? { password } : {}) });
      else await api.staffCreate({ ...common, username, password });
      navigation.goBack();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page loading={loading}>
      <PageHeader crumbs={['Staff', editing ? 'Edit' : 'New']} title={editing ? 'Edit staff' : 'Add staff'} />
      <TextField label="Full name" value={fullName} onChangeText={setFullName} />
      {editing ? null : <TextField label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} />}
      <TextField
        label={editing ? 'New password (leave empty to keep)' : 'Password'}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        placeholder={editing ? undefined : 'At least 8 characters'}
      />
      <TextField label="Department" value={department} onChangeText={setDepartment} />
      <TextField label="Designation (optional)" value={designation} onChangeText={setDesignation} />
      <TextField label="Maximum duties" value={maxDuties} onChangeText={setMaxDuties} keyboardType="number-pad" />
      <TextField label="Maximum hours (optional)" value={maxHours} onChangeText={setMaxHours} keyboardType="decimal-pad" />
      {error ? <Text style={[type.caption, { color: colors.danger, marginBottom: spacing.md }]}>{error}</Text> : null}
      <Button label={editing ? 'Save changes' : 'Add staff'} onPress={save} disabled={busy} />
    </Page>
  );
}
