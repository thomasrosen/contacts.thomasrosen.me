/** Stands in for `virtual:pwa-register/react`: where the message itself is looked at, a new version is ready. */
export const useRegisterSW = () => ({
  needRefresh: [new URLSearchParams(location.search).get('example') === 'UpdatePrompt'],
  updateServiceWorker: async () => {},
})
