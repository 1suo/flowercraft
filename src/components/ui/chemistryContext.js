import { stableHashString } from '../../flower/determinism.js';

export const chemistryContextSource = (context) => (
  Array.isArray(context?.contextSource)
    ? context.contextSource
    : Array.isArray(context?.source) ? context.source : []
);

export const chemistryContextSourceFingerprint = (context) => {
  try { return stableHashString(JSON.stringify(chemistryContextSource(context))); }
  catch { return 'invalid'; }
};

export const chemistryContextShortId = (context) => {
  const value = String(context?.id || '');
  if (!value) return 'local';
  if (/^[0-9a-f]{8,}$/i.test(value)) return value.slice(0, 8);
  return value.replace(/^ctx[_:-]?/i, '').slice(0, 8) || value.slice(0, 8);
};

export const chemistryContextName = (context) => {
  const name = String(context?.name || '').replace(/\bcontext\b/gi, '').replace(/\s+/g, ' ').trim();
  return name || chemistryContextShortId(context);
};
