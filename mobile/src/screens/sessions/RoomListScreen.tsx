import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import { useApi } from '../../auth';
import { Button, EmptyState, PageHeader } from '../../components';
import { useLoad } from '../../hooks';
import type { SessionStackParams } from '../../nav-types';
import { Page } from '../../page';
import { colors, fonts, radius, spacing, type } from '../../theme';
import { ErrorBanner, ListRow, Reveal } from '../../ui';

export default function RoomListScreen({ navigation }: NativeStackScreenProps<SessionStackParams, 'RoomList'>) {
  const api = useApi();
  const { data, error, loading, reload } = useLoad(() => api.rooms(), [api]);

  return (
    <Page loading={loading}>
      <PageHeader crumbs={['Sessions', 'Rooms']} title="Rooms" />
      <Button label="Add room" onPress={() => navigation.navigate('RoomForm', {})} />
      <View style={{ height: spacing.lg }} />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {data && data.length === 0 ? <EmptyState title="No rooms yet" hint="Add the rooms your exams use." /> : null}
      {data && data.length > 0 ? (
        <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' }}>
          {data.map((r, i) => (
            <Reveal key={r.id} index={i}>
              <ListRow last={i === data.length - 1} onPress={() => navigation.navigate('RoomForm', { id: r.id })} label={r.name}>
                <Text style={[type.body, { flex: 1, fontFamily: fonts.sansSemiBold }]}>{r.name}</Text>
                <Text style={type.caption}>{r.capacity ? `${r.capacity} seats` : 'Seats not set'}</Text>
              </ListRow>
            </Reveal>
          ))}
        </View>
      ) : null}
    </Page>
  );
}
