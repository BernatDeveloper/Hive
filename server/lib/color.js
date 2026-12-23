const HEX_COLOR = /^#[0-9a-f]{6}$/i

export const isHexColor = v => typeof v === 'string' && HEX_COLOR.test(v)
