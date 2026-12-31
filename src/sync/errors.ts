// What the screens are told where the phone's storage lets them down.

/** Signing out or erasing did not work: entries are still on the phone. */
export class NotErased extends Error {
  constructor(cause: unknown) {
    super('Not erased', { cause });
    this.name = 'NotErased';
  }
}

/** The browser gives the app no storage, so that it cannot start. */
export class NoStorage extends Error {
  constructor(cause: unknown) {
    super('No storage', { cause });
    this.name = 'NoStorage';
  }
}
