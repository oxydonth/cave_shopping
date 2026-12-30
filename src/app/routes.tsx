import type { ReactNode } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { ErrorPage } from './ErrorPage.tsx';
import { More } from './More.tsx';
import { Shell } from './Shell.tsx';
import type { AppSlot } from './slot-types.ts';

/** All Providers around all routes, the first slot's outermost. */
function withProviders(slots: AppSlot[], children: ReactNode): ReactNode {
  return slots.reduceRight(
    (inner, { Provider }) => (Provider ? <Provider>{inner}</Provider> : inner),
    children,
  );
}

export function buildRoutes(slots: AppSlot[]): RouteObject[] {
  const own = slots
    .flatMap((slot) => slot.routes)
    .map((route) => (route.errorElement ? route : { ...route, errorElement: <ErrorPage /> }));
  const toWeek = <Navigate to="/week" replace />;
  return [
    {
      path: '/',
      element: withProviders(slots, <Shell />),
      errorElement: <ErrorPage />,
      children: [
        { index: true, element: toWeek },
        ...own,
        { path: 'more', element: <More />, errorElement: <ErrorPage /> },
        { path: '*', element: toWeek },
      ],
    },
  ];
}
