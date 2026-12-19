export const GUILD = '1549887981014360166';
export const PROJECT = 'itwmcneyryrnaoqnsvdk';
export const CATEGORY = '1549887982725505164';
const env = import.meta.env || {};
export const SUPABASE_URL = env.VITE_SUPABASE_URL || `https://${PROJECT}.supabase.co`;
export const PUBLIC_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
export function publicKey(key: string) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  try {
    return JSON.parse(atob(key.split('.')[1])).role === 'anon';
  } catch {
    return false;
  }
}
export const CONFIGURED =
  SUPABASE_URL === `https://${PROJECT}.supabase.co` && publicKey(PUBLIC_KEY);
export const asset = (path: string) => `${env.BASE_URL || '/'}media/${path}.png`;
export const FONT_URL = (name: string) => `${env.BASE_URL || '/'}fonts/${name}.ttf`;
