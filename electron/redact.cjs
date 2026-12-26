'use strict';
function redact(value) {
  return value
    .replace(
      /-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\n]*PRIVATE KEY-----|$)/gi,
      '[認証情報]'
    )
    .replace(
      /\b(?:sk-[\w-]{15,}|gh[pousr]_[\w]{15,}|github_pat_[\w]+|xox[baprs]-[\w-]+|AKIA[A-Z0-9]{16})\b/g,
      '[認証情報]'
    )
    .replace(
      /((?:bearer\s+|(?:password|token|api[_-]?key|secret|パスワード)["']?\s*[:=：]\s*["']?))[^"'\s&,}]+/gi,
      '$1[認証情報]'
    )
    .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[認証情報]@');
}
module.exports={redact};
