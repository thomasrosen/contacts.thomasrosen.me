/** A new session at that server (token.mjs). Throws if the password is wrong or the server can't be reached. */
export function tokenFor(url: string, password: string, name?: string, mail?: string): Promise<string>
