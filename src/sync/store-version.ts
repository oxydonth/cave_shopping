// The version of the phones' local store. No imports: tools/build/release.mjs
// reads this file. WP5 takes it over and sets SERVES_API to true only in the
// pull request that completes the API.
export const STORE_VERSION: number = 0;
export const SERVES_API: boolean = false;
