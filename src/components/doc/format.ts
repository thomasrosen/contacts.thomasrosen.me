import { tr } from '@/i18n'
/** "1:02:03", "3:45" */
export { stampText as timeText } from '@/model/writtenText'

/** How long something takes: "45 Min.", "1 Std. 20 Min." */
export const spanText = (seconds: number) => {
  const minutes = Math.max(1, Math.round(seconds / 60)), h = Math.floor(minutes / 60), m = minutes % 60
  return [h && tr('guide.hours', { n: h }), m && tr('guide.minutes', { n: m })].filter(Boolean).join(' ')
}
