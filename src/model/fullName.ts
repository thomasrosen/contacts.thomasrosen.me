/** "Max Mustermann" → first and last name; a single word becomes the first name. */
export const splitFullName = (name: string) => {
  const [given, ...rest] = name.trim().split(/\s+/)
  return [{ key: 'givenName', value: given }, ...(rest.length ? [{ key: 'familyName', value: rest.join(' ') }] : [])]
}
