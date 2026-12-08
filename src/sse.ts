/** A parsed Server-Sent Event. */
export interface SseEvent {
  event: string
  data: string
}

/**
 * Incremental SSE parser supporting fragmented lines, CRLF/CR/LF endings, UTF-8 BOM,
 * comments, multi-line `data:` fields, and multiple events per chunk. Unsupported
 * fields are ignored.
 */
export function createSseParser(onEvent: (event: SseEvent) => void) {
  const decoder = new TextDecoder()
  let buffer = ''
  let firstChunk = true
  let trailingCr = false
  let eventType = ''
  let dataLines: string[] = []

  function dispatch() {
    if (dataLines.length > 0) {
      onEvent({ event: eventType || 'message', data: dataLines.join('\n') })
    }
    eventType = ''
    dataLines = []
  }

  function processLine(line: string) {
    if (line === '') {
      dispatch()
      return
    }
    if (line.startsWith(':')) return
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') eventType = value
    else if (field === 'data') dataLines.push(value)
  }

  function drain() {
    let start = 0
    for (let i = 0; i < buffer.length; i++) {
      const char = buffer[i]
      if (char === '\n') {
        processLine(buffer.slice(start, i))
        start = i + 1
      } else if (char === '\r') {
        processLine(buffer.slice(start, i))
        if (i + 1 < buffer.length) {
          if (buffer[i + 1] === '\n') i += 1
          start = i + 1
        } else {
          trailingCr = true
          start = i + 1
        }
      }
    }
    buffer = buffer.slice(start)
  }

  function append(text: string) {
    if (firstChunk) {
      firstChunk = false
      if (text.startsWith('\uFEFF')) text = text.slice(1)
    }
    if (trailingCr) {
      trailingCr = false
      if (text.startsWith('\n')) text = text.slice(1)
    }
    if (!text) return
    buffer += text
    drain()
  }

  return {
    push(chunk: Uint8Array) {
      append(decoder.decode(chunk, { stream: true }))
    },
    end() {
      append(decoder.decode())
    },
  }
}
