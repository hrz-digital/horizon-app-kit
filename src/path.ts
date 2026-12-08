import { ApiError } from './errors.js'

/**
 * Builds an API path from a template, encoding every value as one segment:
 * `apiPath\`/business/instances/\${structure}/\${code}\``.
 */
export function apiPath(texts: TemplateStringsArray, ...values: string[]): string {
  return values.reduce((path, value, index) => path + segment(value) + texts[index + 1], texts[0]!)
}

function segment(value: string): string {
  // `.` and `..` change the path even when escaped. The API never decodes `%2F`, so a value
  // with a "/" would not be found, or would be taken for the value that spells "%2F" itself.
  if (value === '' || value === '.' || value === '..' || value.includes('/')) {
    throw new ApiError(0, 'invalid_path_segment', `This value cannot be addressed in an API path: ${JSON.stringify(value)}`)
  }
  // The API decodes a segment only when it is escaped exactly as its router would escape it.
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%(24|26|2B|2C|3A|3B|3D|40)/g, (escaped) => decodeURIComponent(escaped))
}
