// What `virtual:pwa-register/react` means in unit tests: no service worker.
export function useRegisterSW(): {
  needRefresh: [boolean, (value: boolean) => void];
  updateServiceWorker: (reload?: boolean) => Promise<void>;
} {
  return { needRefresh: [false, () => {}], updateServiceWorker: async () => {} };
}
