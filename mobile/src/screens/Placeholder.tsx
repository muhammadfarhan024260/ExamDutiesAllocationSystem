import { EmptyState, PageHeader, Screen } from '../components';

// Stand in for screens built in later steps. Each one says plainly that nothing is here yet.
export function placeholder(title: string, role: string, hint: string) {
  return function PlaceholderScreen() {
    return (
      <Screen>
        <PageHeader crumbs={[role, title]} title={title} />
        <EmptyState title="Nothing here yet" hint={hint} />
      </Screen>
    );
  };
}
