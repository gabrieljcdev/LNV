// ?profile=grid turns the growing-grid profile on (remembered); ?profile=old goes back. Off by default until gabriel says so (1 Dec 2026).
export const PROFILE_GRID = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get('profile')
    if (q === 'grid' || q === 'old') localStorage.setItem('lnv-profile', q)
    return localStorage.getItem('lnv-profile') === 'grid'
  } catch { return false }
})()

