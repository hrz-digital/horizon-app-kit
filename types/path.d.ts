/**
 * Builds an API path from a template, encoding every value as one segment:
 * `apiPath\`/business/instances/\${structure}/\${code}\``.
 */
export declare function apiPath(texts: TemplateStringsArray, ...values: string[]): string;
