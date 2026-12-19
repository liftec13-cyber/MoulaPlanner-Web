export const DEFAULT_PUBLICATION_MESSAGE = '@Officiers @Membres Compos raid';
export const PUBLICATION_MESSAGE_LIMIT = 2000;
export function normalizePublicationMessage(value: string) {
  if (typeof value !== 'string') throw Error('Invalid Discord message.');
  const text = value.replace(/\r\n?/g, '\n');
  if (
    text.length > PUBLICATION_MESSAGE_LIMIT ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text) ||
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text)
  )
    throw Error('The Discord message must contain valid text of up to 2,000 characters.');
  return text;
}
