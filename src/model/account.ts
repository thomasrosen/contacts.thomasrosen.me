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
   * Whoever asks has to make the very first account, with which the server is set up, before anything else.
   * Since 1.44.0.
   */
  todo?: 'first'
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
/** Somebody with an account, and when they used the app last; without `at` they are signed in nowhere. Since 1.48.0 */
export type LastSeen = { person: string; at?: number }
/** What a link tells before it is used. */
export type Invited = { name: string; mail?: string }
export const MIN_PASSWORD = 10
