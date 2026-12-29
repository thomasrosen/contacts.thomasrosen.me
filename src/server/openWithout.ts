/**
 * A server where nothing is set yet lets everybody in. That is for trying things out on one's own computer,
 * never for one on the internet: under a real name nobody gets in until there is an account.
 */
export const openWithout = (host: string) => /^(localhost|.+\.localhost|.+\.local|\d+\.\d+\.\d+\.\d+|\[[0-9a-f:.]+\])$/i.test(host)
