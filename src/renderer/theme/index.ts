const system = matchMedia('(prefers-color-scheme: dark)')
export function applyTheme(value: string) {
  localStorage.setItem('vy-theme', value)
  document.documentElement.dataset.theme =
    value === 'system' ? (system.matches ? 'dark' : 'light') : value
}
export function currentTheme() {
  return localStorage.getItem('vy-theme') || 'system'
}
system.addEventListener('change', () => applyTheme(currentTheme()))
applyTheme(currentTheme())
