// Standalone and exported SVGs have no access to the host's CSS variables.
// Match DSH's code-card surface and blue accents in both built-in palettes.
export function artwork(dark) {
  const background = dark ? '#1b1b1c' : '#f9fafb'
  const ink = dark ? '#ebeef2' : '#202631'
  const line = dark ? '#adb2b8' : '#61666b'
  const surface = dark ? '#232324' : '#ffffff'
  const divider = dark ? '#565a62' : '#c5cdd8'
  const colors = dark
    ? ['#7aaaff', '#5ac8b0', '#ecb46b', '#b299ef', '#e88f9d', '#63bedc',
      '#98c877', '#db92c0', '#95a4ec', '#e99c7b', '#a7b6c9', '#c1be74']
    : ['#537fcf', '#348e80', '#b37a31', '#8971c2', '#be6379', '#438ca9',
      '#658d46', '#af6798', '#6877bd', '#be714f', '#717f95', '#918534']
  const fills = dark
    ? ['#283142', '#213632', '#392f23', '#322b41', '#3d282f', '#20343c',
      '#2b3526', '#3b2936', '#292e43', '#3d2d27', '#2e333a', '#353325']
    : ['#edf3fe', '#e9f6f2', '#fef5e7', '#f3effc', '#fceef2', '#eaf5fa',
      '#eff6e9', '#f9eff6', '#eff1fc', '#fcf0ea', '#edf0f4', '#f7f5e6']
  return {
    background, strokeWidth: 1.25, radius: 8, fontWeight: 500, dropShadow: 'none',
    textColor: ink, titleColor: ink, nodeTextColor: ink, primaryTextColor: ink,
    secondaryTextColor: ink, tertiaryTextColor: ink, lineColor: line, defaultLinkColor: line,
    mainBkg: fills[0], primaryColor: fills[0], primaryBorderColor: colors[0], nodeBorder: colors[0],
    secondaryColor: fills[1], secondaryBorderColor: colors[1], tertiaryColor: surface,
    tertiaryBorderColor: divider, clusterBkg: surface, clusterBorder: divider,
    noteBkgColor: fills[2], noteTextColor: ink, noteBorderColor: colors[2],
    borderColorArray: colors, bkgColorArray: fills, plotColorArray: colors,
    // Mermaid reads slots 12–19 as fill tints, separate from the series strokes.
    seriesColorArray: [...colors, ...fills.slice(0, 8)],
  }
}
