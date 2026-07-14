export function apiErrorMessage(data, status) {
  const message = typeof data?.message === 'string'
    ? data.message
    : typeof data?.message?.message === 'string'
      ? data.message.message
      : typeof data?.error?.message === 'string'
        ? data.error.message
        : '';
  const code = typeof data?.error === 'string'
    ? data.error
    : typeof data?.error?.code === 'string'
      ? data.error.code
      : typeof data?.code === 'string'
        ? data.code
        : '';
  if (message && code && !message.includes(code)) return `${message} (${code})`;
  return message || code || `Request failed (${status})`;
}
