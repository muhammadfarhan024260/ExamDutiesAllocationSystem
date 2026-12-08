import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { Staff } from '../../api';
import { useApi } from '../../auth';
import { Button, EmptyState, PageHeader, TextField } from '../../components';
import { dutyWord } from '../../format';
import { useLoad } from '../../hooks';
import type { StaffStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, fonts, radius, spacing, type } from '../../theme';
import { Chip, ErrorBanner, GroupHeader, ListRow, Reveal } from '../../ui';

export default function StaffListScreen({ navigation }: NativeStackScreenProps<StaffStackParams, 'StaffList'>) {
  const api = useApi();
  const { data, error, loading, reload } = useLoad(() => api.staffList(), [api]);
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const shown = (data ?? []).filter((s) => !q || `${s.fullName} ${s.department} ${s.username}`.toLowerCase().includes(q));
    const byDept = new Map<string, Staff[]>();
    for (const s of shown) byDept.set(s.department, [...(byDept.get(s.department) ?? []), s]);
    return [...byDept.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [data, query]);

  const total = data?.length ?? 0;
  const active = data?.filter((s) => s.active).length ?? 0;
  let rowIndex = 0;

  return (
    <Page root loading={loading}>
      <PageHeader crumbs={['Coordinator', 'Staff']} title="Staff" lead={data ? `${active} ${active === 1 ? 'person' : 'people'} can be given duties.` : undefined} />
      <Button label="Add staff" onPress={() => navigation.navigate('StaffForm', {})} />
      <View style={{ height: spacing.lg }} />
      {total > 5 ? <TextField label="Search" value={query} onChangeText={setQuery} placeholder="Name or department" autoCapitalize="none" autoCorrect={false} /> : null}
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {data && total === 0 ? <EmptyState title="No staff yet" hint="Add the first person to start." /> : null}
      {data && total > 0 && groups.length === 0 ? <EmptyState title="No match" hint="Try a different name or department." /> : null}
      {groups.map(([dept, people]) => (
        <View key={dept}>
          <GroupHeader title={dept} detail={String(people.length)} />
          <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' }}>
            {people.map((s, i) => (
              <Reveal key={s.id} index={rowIndex++}>
                <ListRow last={i === people.length - 1} onPress={() => navigation.navigate('StaffDetail', { id: s.id })} label={`${s.fullName}, ${s.department}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={[type.body, { fontFamily: fonts.sansSemiBold }]}>{s.fullName}</Text>
                    <Text style={type.caption}>{`${s.designation ?? s.username} · up to ${dutyWord(s.maxDuties)}`}</Text>
                  </View>
                  {!s.active ? <Chip label="Switched off" tone="outline" /> : null}
                </ListRow>
              </Reveal>
            ))}
          </View>
        </View>
      ))}
    </Page>
  );
}
