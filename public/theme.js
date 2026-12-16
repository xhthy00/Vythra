const preference = localStorage.getItem('vy-theme') || 'system'
document.documentElement.dataset.theme =
  preference === 'system'
    ? matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light'
    : preference
