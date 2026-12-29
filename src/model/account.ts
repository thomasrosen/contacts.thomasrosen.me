/* What the server says of the accounts (src/server/accounts.ts). */

export type Account = {
  person: string
  name: string
  mail?: string
  admin?: true
  /** has a password */
  ready?: true
  /** until when a link for it is good */
  invited?: number
}
export type Accounts = {
  /** whose session asks; without one it is in with the shared password */
  own?: string
  /** may invite and take away */
  admin: boolean
  /** nobody has one yet: whoever asks may make the first one */
  first: boolean
  accounts: Account[]
}
/** What a link tells before it is used. */
export type Invited = { name: string; mail?: string }
export const MIN_PASSWORD = 10
