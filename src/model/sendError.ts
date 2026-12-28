type Kind = 'offline' | 'timeout' | 'unreadable' | /** the file is only in an archive, which can't be reached */ 'away'
/** `status`: what the server answered; `kind`: it never did, or there is nothing to send. */
export type SendError = Error & { status?: number; kind?: Kind }
export const refused = (status: number): SendError => Object.assign(new Error(String(status)), { status })
export const failed = (kind: Kind): SendError => Object.assign(new Error(kind), { kind })
