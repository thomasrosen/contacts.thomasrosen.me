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
  /** when its password was set: another number, another password. Since 1.44.0 */
  changed?: number
}
export type Accounts = {
  /** whose session asks */
  own?: string
  /**
   * Whoever asks has no account yet and has to make one before anything else. first: the very first one,
   * with which the server is set up. claim: the shared password there was before is gone, and this device
   * is still in with it. Since 1.44.0.
   */
  todo?: 'first' | 'claim'
  /** with `todo: 'first'`: e-mail address and password were said when the server was set up; only who it is is missing */
  given?: true
  /** the accounts are those of this other server */
  from?: string
  /** may invite and take away */
  admin: boolean
  /** nobody has one yet: whoever asks may make the first one */
  first: boolean
  accounts: Account[]
}
/** What a link tells before it is used. */
export type Invited = { name: string; mail?: string }
export const MIN_PASSWORD = 10
