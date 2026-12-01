// The growing-grid profile; ?profile=grid turns it back on, ?profile=old goes back to the old one. The default from 1 Dec 2026 (gabriel: deploy it live); ?profile=old goes back (remembered).
export const PROFILE_GRID = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get('profile')
    if (q === 'grid' || q === 'old') localStorage.setItem('lnv-profile', q)
    return localStorage.getItem('lnv-profile') !== 'old'
  } catch { return false }
})()

