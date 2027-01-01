// The fake port for tests and the `e2e` build. A build check keeps this folder out
// of the release. Screens never import from here; their tests do.
import { useState, type ReactNode } from 'react';
import { todayBerlin } from '../../app/today.ts';
import { PortProvider } from '../port.ts';
import { createFakePort } from './port.ts';
import { isScenario } from './scenarios.ts';

export { createFakePort, FAKE_TODAY, type FakePort } from './port.ts';
export { SCENARIO_NAMES, type Scenario } from './scenarios.ts';

/** `?scenario=offline&today=2027-01-06` before the `#` picks the state, `&shops=none` switches all shops off. */
export function FakeProvider({ children }: { children: ReactNode }) {
  const [value] = useState(() => {
    const query = new URLSearchParams(location.search);
    const name = query.get('scenario') ?? '';
    const today = query.get('today') ?? todayBerlin();
    const shops = query.get('shops') === 'none' ? ('none' as const) : undefined;
    const port = createFakePort(isScenario(name) ? name : 'week', { today, ...(shops && { shops }) });
    // So that a browser test can change what a server would, such as the connection.
    Object.assign(window, { fakePort: port });
    return { port, today };
  });
  return (
    <PortProvider {...value}>
      {/* tools/build/build.dist.test.ts marks the e2e build here. */}
      <>{children}</>
    </PortProvider>
  );
}
