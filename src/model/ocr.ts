import { askSeeing } from './seeing'

/*
 * Text in a picture, read on this device: PP-OCRv6 tiny (PaddleOCR, Apache 2.0, 6 MB), Latin
 * letters with umlauts, Greek and Chinese; PP-OCRv5 for Arabic (8 MB) and PG-OCR for Hebrew
 * (22 MB, Apache 2.0), each loaded only when something looks like it. In whatever direction it
 * runs. How: ocrRead.ts.
 */

/** Which model read it, and how; counts up when more is read than before. Older ones are read once more when somebody opens the picture or asks for all (`seeAll`). */
export const OCR_VERSION = 'ocr-3'

/**
 * One line of text; `at`: left, top, width and height of the room it takes up, in percent of the picture.
 * `tilt`, where it is slanted: by how many degrees clockwise (180: on its head, 90: down), how long it is (percent of the width) and how
 * high (percent of the height), around the same middle.
 */
export type Line = { text: string; at: [x: number, y: number, w: number, h: number]; tilt?: [degrees: number, w: number, h: number] }

/** All text in a picture, line by line as one would read it. `sure`: below the usual, more is read, and more of it wrong. */
export const readPicture = async (picture: Blob | ImageBitmap, sure?: number): Promise<Line[]> => (await askSeeing(picture, 'text', sure)).lines ?? []
