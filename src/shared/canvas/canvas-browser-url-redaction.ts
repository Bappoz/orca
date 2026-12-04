import { redactKagiSessionToken } from '../browser/navigation/browser-url'

const sensitiveParameter = /token|key|code|secret|signature|password|session/i

function redactParameters(query: string): string {
  return query
    .split('&')
    .filter((entry) => {
      const name = new URLSearchParams(entry).keys().next().value
      return !name || !sensitiveParameter.test(name)
    })
    .join('&')
}

export function redactCanvasBrowserUrl(raw: string): string {
  const cleaned = redactKagiSessionToken(raw)
  const url = URL.parse(cleaned)
  if (!url) {
    return cleaned
  }
  const query = redactParameters(url.search.slice(1))
  const fragment = url.hash.slice(1)
  const separator = fragment.indexOf('?')
  const hash =
    separator === -1
      ? fragment.includes('=')
        ? redactParameters(fragment)
        : fragment
      : [fragment.slice(0, separator), redactParameters(fragment.slice(separator + 1))]
          .filter(Boolean)
          .join('?')
  if (!url.username && !url.password && url.search.slice(1) === query && fragment === hash) {
    return cleaned
  }
  url.username = ''
  url.password = ''
  url.search = query
  url.hash = hash
  return url.href
}

/** Titles and annotation metadata can contain absolute URLs copied verbatim from the page. */
export function redactCanvasBrowserText(text: string): string {
  return redactKagiSessionToken(text).replace(
    /\b[a-z][a-z\d+.-]*:\/\/[^\s<>"'`]+/gi,
    redactCanvasBrowserUrl
  )
}
